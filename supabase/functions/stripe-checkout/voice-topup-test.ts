// Dedicated sandbox checkout. No production Stripe secret, no subscription,
// no actual customer email, no billable voice entitlement.
import Stripe from 'npm:stripe@16.12.0';
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { handleOptions, jsonError, jsonResponse } from '../_shared/gateway.ts';
import { topupTestConfig, topupTestMetadata, validTopupTestPrice, UUID_RE, TOPUP } from '../_shared/voice-topup-test.ts';
import { voiceCheckoutReturnBase } from '../_shared/voice-agent-checkout.ts';

type TestOrder = { id: string; tenant_id: string; stripe_session_id: string | null; state: string; created_at: string };
export async function handleVoiceTopupTestCheckout(req: Request): Promise<Response> {
  const preflight = handleOptions(req);
  if (preflight) return preflight;
  if (req.method !== 'POST') return jsonError(405, 'BAD_REQUEST', 'POST only');
  const cfg = topupTestConfig(name => Deno.env.get(name));
  if (!cfg) return jsonError(503, 'TOPUP_TEST_DISABLED', 'Sandbox not configured');
  const auth = req.headers.get('Authorization');
  if (!auth?.startsWith('Bearer ')) return jsonError(401, 'UNAUTHORIZED', 'login required');
  const url = Deno.env.get('SUPABASE_URL')!;
  const userClient = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } }, auth: { persistSession: false },
  });
  const { data: user, error: userError } = await userClient.auth.getUser();
  if (userError || !user.user) return jsonError(401, 'UNAUTHORIZED', 'invalid token');
  let body: { tenant_id?: unknown; request_id?: unknown };
  try { body = await req.json(); } catch { return jsonError(400, 'BAD_REQUEST', 'invalid json'); }
  if (!body || body.tenant_id !== cfg.tenantId || typeof body.request_id !== 'string' || !UUID_RE.test(body.request_id)) {
    return jsonError(400, 'BAD_REQUEST', 'sandbox tenant and request_id required');
  }
  const { data: membership, error: memberError } = await userClient.from('memberships')
    .select('role').eq('tenant_id', cfg.tenantId).eq('user_id', user.user.id).maybeSingle();
  if (memberError) return jsonError(500, 'INTERNAL', 'membership lookup failed');
  if (membership?.role !== 'owner' && membership?.role !== 'admin') return jsonError(403, 'FORBIDDEN', 'owner/admin only');

  // Never reuse a live customer, price or secret. Test project + singular
  // allowlisted tenant + Stripe test key are required independently.
  const stripe = new Stripe(cfg.key, { apiVersion: '2024-06-20' });
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  try {
    const price = await stripe.prices.retrieve(cfg.priceId);
    if (!validTopupTestPrice(price, cfg.priceId)) return jsonError(409, 'PRICE_MISMATCH', 'Sandbox price mismatch');
    const prep = await admin.rpc('voice_topup_test_prepare', { p_tenant_id: cfg.tenantId, p_request_id: body.request_id });
    if (prep.error || !prep.data) throw new Error('test order prepare failed');
    const order = (Array.isArray(prep.data) && prep.data.length === 1 ? prep.data[0] : prep.data) as TestOrder;
    if (!order || order.tenant_id !== cfg.tenantId || !UUID_RE.test(order.id)) throw new Error('test order binding failed');
    if (order.state !== 'pending') return jsonError(409, 'TOPUP_TEST_ORDER_CLOSED', 'Order already processed');
    // Stripe drops idempotency keys eventually. Never create again for stale orders.
    const age = Date.now() - Date.parse(order.created_at);
    if (!Number.isFinite(age) || age < -60000 || age > 60 * 60 * 1000)
      return jsonError(409, 'TOPUP_TEST_ORDER_EXPIRED', 'Start a new explicit test order');

    const binding = { tenantId: cfg.tenantId, orderId: order.id };
    const metadata = topupTestMetadata(binding);
    // Fixed trusted return base across retries. The return URL is never fulfillment.
    const base = voiceCheckoutReturnBase(Deno.env.get('VOICE_TOPUP_TEST_RETURN_ORIGIN'), 'https://realsyncdynamicsai.de');
    const session = order.stripe_session_id
      ? await stripe.checkout.sessions.retrieve(order.stripe_session_id)
      : await stripe.checkout.sessions.create({
          mode: 'payment', line_items: [{ price: cfg.priceId, quantity: 1 }],
          client_reference_id: order.id, metadata, payment_intent_data: { metadata },
          success_url: base + '/phonebot/start?voice_topup_test=success',
          cancel_url: base + '/phonebot/start?voice_topup_test=cancelled',
          allow_promotion_codes: false, // no auto top-up, discount or recurring purchase
          // Synthetic fixed-price test only; no real tax/customer data.
          automatic_tax: { enabled: false },
        }, { idempotencyKey: 'voice-topup-test:' + order.id });

    if (session.livemode !== false || !session.id.startsWith('cs_test_') || session.status !== 'open'
      || session.mode !== 'payment' || session.client_reference_id !== order.id
      || session.metadata?.order_id !== order.id || session.metadata?.tenant_id !== cfg.tenantId
      || session.metadata?.product_type !== metadata.product_type || session.metadata?.topup_id !== TOPUP.id
      || !session.url) return jsonError(409, 'TOPUP_TEST_SESSION_CLOSED', 'Test session unavailable');
    const bound = await admin.rpc('voice_topup_test_apply', {
      p_order_id: order.id, p_tenant_id: cfg.tenantId, p_session_id: session.id,
      p_payment_intent_id: null, p_result: 'bind',
    });
    if (bound.error) throw new Error('test session bind failed');
    return jsonResponse({ ok: true, sandbox: true, url: session.url, order_id: order.id, offer_id: TOPUP.id });
  } catch {
    // Don't log provider payload, keys, or sensitive identifiers.
    return jsonError(502, 'TOPUP_TEST_FAILED', 'Sandbox checkout failed');
  }
}
