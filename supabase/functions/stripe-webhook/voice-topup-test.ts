// Separate sandbox endpoint, signature and restricted test key. Does not
// enter production webhook ledger, plan sync, provisioner or conversions.
import Stripe from 'npm:stripe@16.12.0';
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { TOPUP_TEST_TYPE, topupTestConfig, paidTopupTestBooking, revokedTopupTestBooking, stripeId, type Booking } from '../_shared/voice-topup-test.ts';

export async function handleVoiceTopupTestWebhook(req: Request): Promise<Response> {
  if (req.method !== 'POST') return new Response('POST only', { status: 405 });
  const cfg = topupTestConfig(name => Deno.env.get(name));
  if (!cfg) return new Response('Sandbox unavailable', { status: 503 });
  const signature = req.headers.get('stripe-signature');
  if (!signature) return new Response('Missing signature', { status: 400 });
  const stripe = new Stripe(cfg.key, { apiVersion: '2024-06-20' });
  let event: Stripe.Event;
  try { event = await stripe.webhooks.constructEventAsync(await req.text(), signature, cfg.webhookSecret); }
  catch { return new Response('Invalid signature', { status: 400 }); }
  if (event.livemode !== false) return new Response('Live events prohibited', { status: 400 });
  const ack = () => new Response(JSON.stringify({ received: true, sandbox: true }), { headers: { 'content-type': 'application/json' } });
  try {
    let booking: Booking | null = null;
    if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
      const sessionEvent = event.data.object as Stripe.Checkout.Session;
      if (sessionEvent.metadata?.product_type !== TOPUP_TEST_TYPE) return ack();
      const session = await stripe.checkout.sessions.retrieve(sessionEvent.id);
      if (session.payment_status === 'unpaid') return ack(); // wait for async success
      const piId = stripeId(session.payment_intent);
      if (!piId) throw new Error('missing payment intent');
      const [items, intent] = await Promise.all([
        stripe.checkout.sessions.listLineItems(session.id, { limit: 2 }),
        stripe.paymentIntents.retrieve(piId, { expand: ['latest_charge'] }),
      ]);
      if (items.has_more || !intent.latest_charge || typeof intent.latest_charge === 'string') throw new Error('incomplete payment facts');
      booking = paidTopupTestBooking(session, items.data, intent, intent.latest_charge, cfg);
    } else if (event.type === 'charge.refunded' || event.type === 'charge.dispute.created') {
      const chargeId = event.type === 'charge.refunded'
        ? (event.data.object as Stripe.Charge).id
        : stripeId((event.data.object as Stripe.Dispute).charge);
      if (!chargeId) return ack();
      const charge = await stripe.charges.retrieve(chargeId);
      const piId = stripeId(charge.payment_intent);
      if (!piId) return ack();
      const intent = await stripe.paymentIntents.retrieve(piId);
      if (intent.metadata?.product_type !== TOPUP_TEST_TYPE) return ack();
      // Current provider facts plus sticky DB state protect against event reordering.
      booking = revokedTopupTestBooking(intent, charge, cfg.tenantId);
    } else {
      // Expired/cancelled or async_payment_failed never grants minutes.
      return ack();
    }
    if (booking) {
      const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
        auth: { persistSession: false },
      });
      const { error } = await admin.rpc('voice_topup_test_apply', {
        p_order_id: booking.orderId, p_tenant_id: booking.tenantId,
        p_session_id: booking.sessionId, p_payment_intent_id: booking.paymentIntentId,
        p_result: booking.result,
      });
      if (error) throw new Error('sandbox order booking failed');
    }
    return ack();
  } catch {
    // No earlier processed-event marker: a failure can be retried, and the
    // transactional order RPC makes repeated/concurrent events a no-op.
    return new Response('Sandbox fulfillment failed', { status: 500 });
  }
}
