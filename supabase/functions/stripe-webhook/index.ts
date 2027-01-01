// Stripe webhook receiver — idempotent subscription sync.
//
// Endpoint: POST /functions/v1/stripe-webhook
// Stripe must be configured with the secret stored in STRIPE_WEBHOOK_SECRET.
// Tenant linkage:
//   We expect every Stripe Customer (or Subscription) to carry
//   `metadata.tenant_id` matching a row in public.tenants. Without it, we
//   cannot map a subscription back to a tenant and the event is rejected.

import Stripe from 'npm:stripe@16.12.0';
import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { reportServerConversion } from '../_shared/conversions-api.ts';
import { normalizePlanKey, planByKey, PRICING_TAX_MODE, isStandaloneVoiceOfferReleased, standaloneVoiceOfferById } from '../_shared/pricing.generated.ts';
import { invoiceTaxFacts, reviewCheckoutTax, reviewInvoiceTax, type InvoiceLike } from '../_shared/checkout-tax.ts';
import {
  pickPlanItem,
  syncSubscriptionFromStripe,
} from '../_shared/stripe-subscription-sync.ts';
import { invoiceSubscriptionId, type InvoiceSubscriptionShape } from '../_shared/stripe-invoice.ts';
import {
  planEnqueue,
  readVoiceEntitlements,
  type ExistingVoiceAgent,
} from '../_shared/voice-agent-provisioning.ts';
import {
  isVoiceAgentSubscription,
  VOICE_GRANT_SOURCE,
  voiceGrantDecision,
  voiceOfferIdForPrice,
  voicePlanKey,
  voiceProductSentinel,
} from '../_shared/voice-agent-checkout.ts';

// Re-export for unit tests that import pickPlanItem from this module.
export { pickPlanItem };

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

interface SupabaseAdminClient {
  from(table: string): {
    select(columns?: string): {
      eq(col: string, val: unknown): {
        limit(n: number): {
          maybeSingle(): Promise<{ data: unknown; error: unknown }>;
        };
        maybeSingle(): Promise<{ data: unknown; error: unknown }>;
      };
    };
    // PostgrestBuilder ist selbst awaitable UND kann mit .select() verkettet
    // werden — beide Formen werden hier genutzt (upsert ohne select in
    // syncSubscription, mit select bei der Idempotenz-Prüfung).
    upsert(row: Record<string, unknown>, options?: Record<string, unknown>):
      Promise<{ data: unknown; error: unknown }> & {
        select(columns?: string): Promise<{ data: unknown; error: unknown }>;
      };
    insert(row: Record<string, unknown>): {
      select(columns?: string): {
        single(): Promise<{ data: unknown; error: unknown }>;
        maybeSingle(): Promise<{ data: unknown; error: unknown }>;
      };
    };
    delete(): {
      eq(col: string, val: unknown): Promise<{ error: unknown }>;
    };
  };
}

// Vault-first, env-fallback. Lets an operator rotate a secret via
//   select public.set_app_secret('stripe_secret_key', 'sk_test_...');
// without a function redeploy, and overrides a stale placeholder env var.
async function getSecret(envVar: string, vaultName: string): Promise<string | null> {
  try {
    const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false },
    });
    const { data } = await admin.rpc('get_app_secret', { secret_name: vaultName });
    if (typeof data === 'string' && data.length > 0) return data;
  } catch { /* RPC missing or vault empty — fall through to env */ }
  return Deno.env.get(envVar) ?? null;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return new Response('POST only', { status: 405 });
  }
  const sig = req.headers.get('stripe-signature');
  if (!sig) return new Response('missing signature', { status: 400 });

  const STRIPE_SECRET = await getSecret('STRIPE_SECRET_KEY', 'stripe_secret_key');
  const WEBHOOK_SECRET = await getSecret('STRIPE_WEBHOOK_SECRET', 'stripe_webhook_secret');
  if (!STRIPE_SECRET || !WEBHOOK_SECRET) {
    return new Response('stripe secrets not configured (neither vault nor env)', { status: 500 });
  }
  const stripe = new Stripe(STRIPE_SECRET, { apiVersion: '2024-06-20' });

  const raw = await req.text();
  let event: Stripe.Event;
  try {
    // constructEventAsync because Deno's WebCrypto is async.
    event = await stripe.webhooks.constructEventAsync(raw, sig, WEBHOOK_SECRET);
  } catch (err) {
    return new Response(`signature verify failed: ${(err as Error).message}`, { status: 400 });
  }

  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });

  // 1. Idempotency check — insert with ON CONFLICT DO NOTHING and treat the
  //    "already exists" branch as a no-op success.
  const { error: insertErr, data: insertData } = await admin
    .from('webhook_events')
    .insert({ id: event.id, type: event.type, payload: event as unknown as object })
    .select('id')
    .maybeSingle();

  if (insertErr && !/duplicate key/i.test(insertErr.message)) {
    return new Response(`idempotency store failed: ${insertErr.message}`, { status: 500 });
  }
  if (!insertData) {
    // Already processed (or insert raced) — acknowledge.
    return new Response(JSON.stringify({ received: true, duplicate: true }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }

  // 2. Business logic
  try {
    switch (event.type) {
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted': {
        const sub = event.data.object as Stripe.Subscription;
        // Eigenständiges Voice-Agent-Abo: NICHT durch den Plan-Sync. Der
        // ersetzt die subscriptions-Zeile des Mandanten (Konflikt-Ziel
        // tenant_id) und würde dessen Add-ons widerrufen.
        if (isVoiceAgentSubscription(sub.metadata) || subscriptionPack(sub)) {
          await syncVoiceAgentSubscription(admin as unknown as SupabaseClient, sub);
          await enqueueVoiceAgent(admin, sub, event.id);
          break;
        }
        const applied = await syncSubscription(admin, sub);
        // Add-on-Positionen nur für das Abo, das tatsächlich gilt — ein
        // verspätetes Ereignis einer abgelösten Subscription (siehe
        // syncSubscription) darf auch die Add-ons nicht anfassen.
        if (applied) await syncAddonItems(admin, sub);
        // Nach Plan- und Add-on-Sync, damit tenant_entitlements() den neuen
        // Stand sieht (bots.voice kommt aus Plan oder Add-on „Voice“).
        if (applied) await enqueueVoiceAgent(admin, sub, event.id);
        // Bot-Budget aus Tarifprofil (active/trialing) bzw. 0 (canceled,
        // past_due, …). Idempotent je Stripe-Ereignis.
        if (applied) await applyBotUsagePlan(admin as unknown as SupabaseClient, subscriptionTenantId(sub), event.id);
        if (event.type === 'customer.subscription.created') {
          await recordTrialEventIfApplicable(admin, event, 'trial_started');
        }
        if (event.type === 'customer.subscription.deleted') {
          await recordTrialEventIfApplicable(admin, event, 'canceled');
        }
        break;
      }
      case 'customer.subscription.trial_will_end': {
        const sub = event.data.object as Stripe.Subscription;
        if (isVoiceAgentSubscription(sub.metadata) || subscriptionPack(sub)) break;
        const applied = await syncSubscription(admin, sub);
        if (applied) await syncAddonItems(admin, sub);
        await recordTrialEventIfApplicable(admin, event, 'trial_will_end');
        break;
      }
      case 'invoice.paid':
      case 'invoice.finalized':
      case 'invoice.created':
      case 'invoice.payment_failed':
        await syncInvoice(admin, event.data.object as Stripe.Invoice);
        if (event.type === 'invoice.finalized') {
          await flagInvoiceTaxReview(admin, event.data.object as Stripe.Invoice);
        }
        if (event.type === 'invoice.paid' || event.type === 'invoice.payment_failed') {
          await recordPaymentEvent(admin, event);
        }
        if (event.type === 'invoice.paid') {
          const inv = event.data.object as Stripe.Invoice;
          const subId = invoiceSubscriptionId(inv as InvoiceSubscriptionShape);
          if (subId) {
            const { data: sub } = await admin
              .from('subscriptions')
              .select('tenant_id')
              .eq('stripe_subscription_id', subId)
              .maybeSingle();
            if (sub?.tenant_id) {
              await sendInvoiceEmail(inv.id, sub.tenant_id);
            }
          }
        }
        break;
      case 'charge.failed':
      case 'charge.refunded':
        await recordPaymentEvent(admin, event);
        break;
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session;
        // Einmalkäufe (Modus `payment`) erzeugen KEINE Stripe-Subscription und
        // damit auch kein `customer.subscription.created`. Ohne diesen Zweig
        // hätte ein bezahlter Einmalkauf nirgends eine Spur und der Kunde
        // bekäme keine Entitlements.
        //
        // Abos werden hier bewusst NICHT synchronisiert: das übernimmt
        // `customer.subscription.created` mit dem echten Subscription-Objekt.
        if (session.mode === 'payment') {
          await recordOneTimePurchase(admin, stripe, session);
        }
        // Abo-Checkout: Profil anwenden, falls die Subscription-Zeile schon
        // synchronisiert ist (sonst übernimmt customer.subscription.created).
        if (session.mode === 'subscription' && !isVoiceAgentSubscription(session.metadata)) {
          await applyBotUsagePlan(
            admin as unknown as SupabaseClient,
            session.metadata?.tenant_id ?? session.client_reference_id ?? null,
            event.id,
          );
        }
        await sendOnboardingWelcome(admin, session);
        await triggerWebsiteRebuildIfApplicable(admin, session);
        await reportPurchaseToAdPlatforms(session, req);
        await flagCheckoutTaxReview(admin, session);
        break;
      }
      // Add more handlers as the billing surface grows; ignore unknown types.
    }
  } catch (err) {
    // Roll back the idempotency row so Stripe will retry.
    await admin.from('webhook_events').delete().eq('id', event.id);
    return new Response(`handler failed: ${(err as Error).message}`, { status: 500 });
  }

  return new Response(JSON.stringify({ received: true }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
});

async function addonPriceMap(admin: SupabaseClient): Promise<Map<string, { addon_id: string; product_id: string | null }>> {
  const map = new Map<string, { addon_id: string; product_id: string | null }>();
  const { data, error } = await admin
    .from('plan_addons')
    .select('addon_id, stripe_price_id, product_id')
    .not('stripe_price_id', 'is', null);
  if (error) {
    // Der Abo-Sync darf nie an der Add-on-Tabelle scheitern — etwa im
    // Fenster zwischen Function-Deploy und Migration. Ohne Preis-Liste gilt
    // schlicht: keine Add-ons bekannt, `items.data[0]` ist der Plan.
    console.warn(`[stripe-webhook] plan_addons nicht lesbar: ${error.message}`);
    return map;
  }
  for (const row of (data ?? []) as { addon_id: string; stripe_price_id: string | null; product_id: string | null }[]) {
    if (row.stripe_price_id) map.set(row.stripe_price_id, { addon_id: row.addon_id, product_id: row.product_id });
  }
  return map;
}

/**
 * Add-on-Positionen mit Stripe abgleichen (AP6): Für jede Position mit einem
 * Add-on-Price gibt es eine Zeile in `subscription_addons` und einen aktiven
 * Grant; was in Stripe nicht mehr vorkommt, wird beendet. Beides über die
 * Item-ID idempotent — `subscription-addons` schreibt dieselben Zeilen sofort,
 * der Webhook bestätigt sie nur.
 *
 * Endet das Abo, werden seine Add-on-Grants widerrufen. Der Auflöser ließe
 * sie ohnehin ruhen (`abo_wirksam`); der Widerruf macht es im Prüfpfad
 * sichtbar.
 */
async function syncAddonItems(admin: SupabaseClient, sub: Stripe.Subscription): Promise<void> {
  const tenantId =
    (sub.metadata && sub.metadata.tenant_id) ||
    (typeof sub.customer === 'object' ? sub.customer?.metadata?.tenant_id : undefined);
  if (!tenantId) return;

  const prices = await addonPriceMap(admin);
  const jetzt = new Date().toISOString();
  const beendet = ['canceled', 'incomplete_expired'].includes(sub.status);

  const { data: subRow } = await admin
    .from('subscriptions')
    .select('id, plan_key, stripe_customer_id')
    .eq('stripe_subscription_id', sub.id)
    .maybeSingle();
  const subscriptionId = (subRow as { id?: string } | null)?.id ?? null;
  const planKey = (subRow as { plan_key?: string } | null)?.plan_key ?? 'free_audit';
  const customerId = (subRow as { stripe_customer_id?: string } | null)?.stripe_customer_id
    ?? (typeof sub.customer === 'string' ? sub.customer : sub.customer.id);

  const aktiveItemIds = new Set<string>();
  if (!beendet && subscriptionId) {
    for (const item of sub.items.data) {
      const addon = prices.get(item.price?.id ?? '');
      if (!addon) continue;
      aktiveItemIds.add(item.id);
      const menge = Math.max(1, item.quantity ?? 1);

      const { error: rowErr } = await admin.from('subscription_addons').upsert({
        subscription_id: subscriptionId,
        tenant_id: tenantId,
        addon_key: addon.addon_id,
        stripe_item_id: item.id,
        stripe_price_id: item.price.id,
        quantity: menge,
        status: 'active',
        removed_at: null,
        updated_at: jetzt,
      }, { onConflict: 'stripe_item_id' });
      if (rowErr) throw new Error(`subscription_addons: ${rowErr.message}`);

      if (!addon.product_id) {
        // Ohne Produkt gibt es nichts zu gewähren — sichtbar machen statt
        // einen leeren Grant zu schreiben, für den der Kunde bezahlt.
        console.warn(`[stripe-webhook] add-on ${addon.addon_id} ohne product_id — Grant übersprungen`);
        continue;
      }
      const { error: grantErr } = await admin.from('entitlement_grants').upsert({
        tenant_id: tenantId,
        product_id: addon.product_id,
        plan_key: planKey,
        source: 'addon_subscription',
        purchase_reference: item.id,
        stripe_subscription_item_id: item.id,
        stripe_subscription_id: sub.id,
        stripe_customer_id: customerId,
        addon_id: addon.addon_id,
        quantity: menge,
        status: 'active',
        revoked_at: null,
        revoked_reason: null,
        expires_at: null,
        updated_at: jetzt,
      }, { onConflict: 'source,purchase_reference' });
      if (grantErr) throw new Error(`entitlement_grants: ${grantErr.message}`);
    }
  }

  // Positionen, die Stripe nicht mehr führt (oder das ganze Abo ist zu Ende).
  const { data: offene, error: offeneErr } = await admin
    .from('subscription_addons')
    .select('id, stripe_item_id')
    .eq('tenant_id', tenantId)
    .eq('status', 'active');
  if (offeneErr) throw new Error(`subscription_addons: ${offeneErr.message}`);
  for (const row of (offene ?? []) as { id: string; stripe_item_id: string | null }[]) {
    if (row.stripe_item_id && aktiveItemIds.has(row.stripe_item_id)) continue;
    const { error: e1 } = await admin.from('subscription_addons')
      .update({ status: 'removed', removed_at: jetzt, updated_at: jetzt })
      .eq('id', row.id);
    if (e1) throw new Error(`subscription_addons: ${e1.message}`);
    if (row.stripe_item_id) {
      const { error: e2 } = await admin.from('entitlement_grants')
        .update({ status: 'revoked', revoked_at: jetzt, revoked_reason: beendet ? 'subscription_ended' : 'stripe_item_removed', updated_at: jetzt })
        .eq('source', 'addon_subscription')
        .eq('purchase_reference', row.stripe_item_id)
        .eq('status', 'active');
      if (e2) throw new Error(`entitlement_grants: ${e2.message}`);
    }
  }
}

/**
 * Voice-Agent einreihen (public.tenant_voice_agents, Migration 20261029091700).
 *
 * Soll-Zustand allein aus `bots.voice` in tenant_entitlements(). Nur ein
 * echter Wechsel, eine gescheiterte Zeile oder geänderte Minuten eines
 * aktiven Agenten setzen `status = 'pending'` und stoßen
 * provision-voice-agent im Hintergrund an. Die Arbeit beim Provider läuft
 * dort — der Webhook bleibt schnell; geht der Anstoß verloren, holt der
 * Reconcile-Lauf (pg_cron, 20261029091800) die Zeile ab.
 *
 * Fehlt die Tabelle (Function vor Migration deployt), darf der Abo-Sync
 * nicht scheitern: Warnung statt Stripe-Retry. Jeder andere DB-Fehler wirft,
 * damit Stripe erneut zustellt (alle Schritte sind idempotent).
 */
async function enqueueVoiceAgent(admin: SupabaseClient, sub: Stripe.Subscription, eventId: string): Promise<void> {
  const customer = sub.customer;
  const tenantId =
    (sub.metadata && sub.metadata.tenant_id) ||
    (typeof customer === 'object' && customer && 'metadata' in customer ? customer.metadata?.tenant_id : undefined);
  if (!tenantId) return;

  const { data: entRows, error: entErr } = await admin.rpc('tenant_entitlements', { p_tenant_id: tenantId });
  if (entErr) throw new Error(`tenant_entitlements: ${entErr.message}`);
  const ent = readVoiceEntitlements((entRows ?? []) as { key: string; value: number }[]);

  const { data: existing, error: readErr } = await admin
    .from('tenant_voice_agents')
    .select('id, desired_state, status, config_snapshot')
    .eq('tenant_id', tenantId)
    .maybeSingle();
  if (readErr) {
    if (isMissingRelation(readErr)) {
      console.warn(`[stripe-webhook] tenant_voice_agents fehlt — Voice-Agent für ${tenantId} nicht eingereiht`);
      return;
    }
    throw new Error(`tenant_voice_agents: ${readErr.message}`);
  }

  const plan = planEnqueue(existing as ExistingVoiceAgent | null, ent);
  if (plan.action === 'none') return;

  const fields = {
    desired_state: plan.desired,
    status: 'pending',
    attempts: 0,
    last_error: null,
    claimed_at: null,
    stripe_subscription_id: sub.id,
    last_stripe_event_id: eventId,
  };
  const { error: writeErr } = plan.action === 'insert'
    ? await admin.from('tenant_voice_agents').upsert({ tenant_id: tenantId, ...fields }, { onConflict: 'tenant_id' })
    : await admin.from('tenant_voice_agents').update(fields).eq('id', (existing as { id: string }).id);
  if (writeErr) throw new Error(`tenant_voice_agents: ${writeErr.message}`);

  const key = await getSecret('VOICE_PROVISION_KEY', 'voice_provision_key');
  if (!key) {
    console.warn(`[stripe-webhook] VOICE_PROVISION_KEY fehlt — ${tenantId} wartet auf den Reconcile-Lauf`);
    return;
  }
  const trigger = fetch(`${SUPABASE_URL}/functions/v1/provision-voice-agent`, {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ tenant_id: tenantId }),
  }).then(async (r) => {
    if (!r.ok) console.error(`[stripe-webhook] provision-voice-agent ${tenantId}: ${r.status} ${await r.text().catch(() => '')}`);
  }).catch((e) => {
    console.error(`[stripe-webhook] provision-voice-agent ${tenantId} threw: ${(e as Error).message}`);
  });
  // @ts-ignore — EdgeRuntime is provided by Supabase Edge Runtime
  if (typeof EdgeRuntime !== 'undefined' && typeof EdgeRuntime.waitUntil === 'function') {
    // @ts-ignore
    EdgeRuntime.waitUntil(trigger);
  }
}

/**
 * Eigenständiges Voice-Agent-Abo → Grant (source 'voice_subscription').
 *
 * Das Angebot bestimmt der Stripe-Price des Abos (Edge-Secrets
 * STRIPE_PRICE_VOICE_<ID>), nicht die Metadaten. Unbekannter Price oder
 * fehlendes Produkt (Migration 20261118120000 nicht angewandt) → keine
 * Freischaltung, Fehler sichtbar im Log; ein bereits aktiver Grant wird
 * dann widerrufen statt still weiterzulaufen.
 *
 * Idempotent über (source, purchase_reference = Subscription-ID).
 */
const VOICE_PACKS: Readonly<Record<string, string>> = Object.freeze({
  "price_1UrmugREjTWueUcGVnxPFIEj": "voice_100",
  "price_1UrvwZREjTWueUcGZfwZJqIP": "voice_250",
  "price_1UrvwaREjTWueUcGZ23aFIOu": "voice_500",
  "price_1UrvwbREjTWueUcGsiOmSkEy": "voice_1000",
  "price_1UrvwcREjTWueUcGcYtCibVk": "voice_2500",
  "price_1UrvwdREjTWueUcGrz4Qur47": "voice_5000",
  "price_1UrvweREjTWueUcGkvIMZFqs": "voice_avatar"
});
const TOPUP_PRICE = 'price_1UrvwdREjTWueUcGNlusArex';

function subscriptionPack(sub: Stripe.Subscription): string | undefined {
  return sub.items.data.map(item => VOICE_PACKS[item.price?.id ?? '']).find(Boolean);
}

async function grantVoiceTopup(admin: SupabaseClient, session: Stripe.Checkout.Session, line: Stripe.LineItem): Promise<void> {
  const tenant = session.metadata?.tenant_id;
  const customer = typeof session.customer === 'string' ? session.customer : session.customer?.id;
  const intent = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id;
  if (!session.livemode || session.mode !== 'payment' || session.payment_status !== 'paid' ||
      !customer || !tenant || !intent || session.metadata?.voice_offer_id !== 'voice_topup_250' ||
      line.price?.id !== TOPUP_PRICE || line.quantity !== 1 || session.amount_total !== 11900 ||
      session.currency !== 'eur') throw new Error('Invalid Voice top-up');
  const {data: periods,error} = await admin.rpc('voice_pack_periods',{p_tenant_id:tenant});
  if (error) throw error;
  const active = (periods ?? []).filter((p: {kind:string}) => p.kind === 'base');
  if (active.length !== 1 || active[0].customer !== customer ||
      active[0].subscription !== session.metadata?.voice_subscription_id ||
      session.created * 1000 < Date.parse(active[0].starts) ||
      session.created * 1000 >= Date.parse(active[0].ends)) throw new Error('No matching paid period');
  const product = await admin.from('products').select('id')
    .eq('stripe_price_id','internal_voice_agent_voice_topup_250').single();
  if (product.error || !product.data) throw new Error('Missing Voice top-up product');
  const saved = await admin.from('entitlement_grants').upsert({
    tenant_id:tenant, product_id:product.data.id, plan_key:'voice_topup_250',
    source:'one_time_purchase', purchase_reference:session.id, stripe_checkout_session_id:session.id,
    stripe_payment_intent_id:intent, stripe_subscription_id:active[0].subscription, stripe_customer_id:customer,
    quantity:1, amount_total_cents:11900, currency:'eur', status:'active',
    granted_at:new Date(session.created*1000).toISOString(), expires_at:active[0].ends,
  },{onConflict:'source,purchase_reference',ignoreDuplicates:true});
  if (saved.error) throw saved.error;
}

async function syncVoiceAgentSubscription(admin: SupabaseClient, sub: Stripe.Subscription): Promise<void> {
  const tenantId = subscriptionTenantId(sub);
  if (!tenantId) {
    console.error(`[stripe-webhook] voice subscription ${sub.id} ohne tenant_id — nichts freigeschaltet`);
    return;
  }
  // Private catalog entry only. No public checkout or main-plan sync.
  const packKey = subscriptionPack(sub);
  const decision = packKey
    ? (isVoiceAgentSubscription(sub.metadata) && sub.status === 'active' && sub.livemode && sub.items.data.length === 1 &&
       !sub.items.has_more && sub.items.data[0]?.quantity === 1 &&
       sub.metadata?.voice_offer_id === packKey ? 'active' : 'revoked')
    : voiceGrantDecision(sub.status);
  if (decision === 'skip') return;

  const jetzt = new Date().toISOString();
  const customerId = typeof sub.customer === 'string' ? sub.customer : sub.customer.id;
  const priceId = sub.items.data[0]?.price?.id ?? null;
  const pricedOfferId = voiceOfferIdForPrice(priceId, (name) => Deno.env.get(name));
  // Ohne bestätigtes Minutenkontingent kein bots.voice: die Bereitstellung
  // setzte sonst beim Provider kein Tageslimit (fail-closed).
  const pricedOffer = standaloneVoiceOfferById(pricedOfferId);
  const offerId = pricedOffer && isStandaloneVoiceOfferReleased(pricedOffer) ? pricedOffer.id : null;
  if (pricedOfferId && !offerId) {
    console.error(`[stripe-webhook] voice subscription ${sub.id}: Angebot ${pricedOfferId} nicht freigegeben`);
  }
  if (offerId && sub.metadata?.voice_offer_id && sub.metadata.voice_offer_id !== offerId) {
    console.warn(`[stripe-webhook] voice subscription ${sub.id}: metadata ${sub.metadata.voice_offer_id} ≠ price ${offerId} — Price gilt`);
  }

  let productId: string | null = null;
  const sentinel = packKey ? 'internal_voice_agent_' + packKey : offerId ? voiceProductSentinel(offerId) : null;
  if (sentinel) {
    const { data: product, error: productErr } = await admin
      .from('products')
      .select('id')
      .eq('stripe_price_id', sentinel)
      .maybeSingle();
    if (productErr) throw new Error(`products: ${productErr.message}`);
    productId = (product as { id?: string } | null)?.id ?? null;
  }

  if (decision === 'active' && (packKey || offerId) && productId) {
    const { error } = await admin.from('entitlement_grants').upsert({
      tenant_id: tenantId,
      product_id: productId,
      plan_key: packKey ? 'voice_agent_' + packKey : voicePlanKey(offerId!),
      source: VOICE_GRANT_SOURCE,
      purchase_reference: sub.id,
      stripe_subscription_id: sub.id,
      stripe_subscription_item_id: sub.items.data[0]?.id ?? null,
      stripe_customer_id: customerId,
      quantity: 1,
      status: 'active',
      revoked_at: null,
      revoked_reason: null,
      expires_at: null,
      updated_at: jetzt,
    }, { onConflict: 'source,purchase_reference' });
    if (error) throw new Error(`entitlement_grants: ${error.message}`);
    return;
  }

  if (decision === 'active') {
    console.error(
      `[stripe-webhook] voice subscription ${sub.id}: ` +
      (offerId ? `kein products-Eintrag ${voiceProductSentinel(offerId)}` : `Price ${priceId ?? '–'} keinem Voice-Angebot zugeordnet`) +
      ' — nicht freigeschaltet',
    );
  }
  const { error } = await admin.from('entitlement_grants')
    .update({
      status: 'revoked',
      revoked_at: jetzt,
      revoked_reason: decision === 'revoked' ? `subscription_${sub.status}` : 'voice_offer_unresolved',
      updated_at: jetzt,
    })
    .eq('source', VOICE_GRANT_SOURCE)
    .eq('purchase_reference', sub.id)
    .eq('status', 'active');
  if (error) throw new Error(`entitlement_grants: ${error.message}`);
}

function isMissingRelation(err: { code?: string; message?: string }): boolean {
  return err.code === '42P01' || err.code === 'PGRST205' || /does not exist|schema cache/i.test(err.message ?? '');
}

function subscriptionTenantId(sub: Stripe.Subscription): string | null {
  return (
    sub.metadata?.tenant_id ||
    (typeof sub.customer === 'object' && sub.customer && 'metadata' in sub.customer
      ? (sub.customer.metadata?.tenant_id ?? null)
      : null) ||
    null
  );
}

// Bot-Kostenbremse an den Tarif koppeln (Migration 20261030130000).
// Fehler werfen → Webhook 500 → Stripe wiederholt (Idempotenz je event.id in
// bot_usage_plan_applications). Enterprise ohne Profil liefert einen Alarm
// statt eines stillen Nullbudgets.
async function applyBotUsagePlan(admin: SupabaseClient, tenantId: string | null, eventId: string): Promise<void> {
  if (!tenantId) {
    console.error(`[stripe-webhook] bot usage plan: no tenant for ${eventId}`);
    return;
  }
  const { data, error } = await admin.rpc('bot_usage_sync_plan_from_subscription', {
    p_tenant_id: tenantId,
    p_source: `stripe:${eventId}`,
  });
  if (error) throw new Error(`bot_usage_sync_plan_from_subscription: ${error.message}`);
  if (typeof data === 'string' && data.startsWith('alert:')) {
    console.error(`[stripe-webhook] ALERT bot usage ${tenantId}: ${data} (manuell konfigurieren)`);
  }
}

// deno-lint-ignore no-explicit-any
async function syncSubscription(admin: SupabaseAdminClient, sub: Stripe.Subscription): Promise<boolean> {
  if (subscriptionPack(sub)) return false;
  // Add-on-Prices sind keine Plan-Prices: Der Plan ist die Position, die
  // keinem Add-on gehört (pickPlanItem). Ein Add-on-Price als Plan gelesen
  // ergäbe `free_audit` und nähme dem Kunden sein Abo.
  //
  // Konflikt-Ziel tenant_id (nicht stripe_subscription_id): Free-Tier-Zeile
  // mit NULL stripe_subscription_id wird durch das bezahlte Abo ersetzt.
  // Terminal events for a superseded subscription are ignored inside the
  // shared helper so a late deleted-event cannot wipe a newer paid plan.
  const addonPrices = await addonPriceMap(admin as unknown as SupabaseClient);
  return syncSubscriptionFromStripe(admin, sub, new Set(addonPrices.keys()));
}

// Einmalkauf als Entitlement-Grant festhalten (z.B. Governance Launch, 349 €).
//
// Warum `entitlement_grants` und nicht `subscriptions`?
//   Das Subscription-Modell ist „genau eine aktive Subscription pro Tenant".
//   Ein Einmalkauf dort würde das laufende Abo überschreiben und den Kunden
//   auf den Umfang des Einmalprodukts herabsetzen. Zusätzlich wählt
//   `tenant_entitlements()` per ORDER BY updated_at DESC LIMIT 1 ohnehin nur
//   EINE Subscription-Zeile aus — eine zweite Zeile wirkte also nicht
//   additiv, sondern verdrängend. Grants sind deshalb eine eigene Achse;
//   `tenant_entitlements()` vereinigt beide per MAX().
//
// Der Grant verweist auf ein `products`-Zeile; deren `product_entitlements`
// definieren, was er gewährt. Es gibt damit keine zweite Rechte-Definition.
//
// Idempotenz: UNIQUE(source, purchase_reference) mit der Checkout-Session-ID
// als Referenz. Ein Stripe-Retry aktualisiert dieselbe Zeile, statt einen
// zweiten Grant zu erzeugen.
async function recordOneTimePurchase(
  admin: SupabaseAdminClient,
  stripe: Stripe,
  session: Stripe.Checkout.Session,
): Promise<void> {
  const tenantId = session.metadata?.tenant_id;
  if (!tenantId) {
    // Ohne Tenant-Zuordnung ist der Kauf nicht zuordenbar. Das ist ein
    // Konfigurationsfehler in der Checkout-Erstellung und darf nicht still
    // verschluckt werden — werfen sorgt für einen Stripe-Retry und einen
    // sichtbaren Fehler im Function-Log.
    throw new Error(`one-time checkout ${session.id} has no metadata.tenant_id`);
  }

  // `line_items` ist im Webhook-Payload NICHT enthalten (Stripe liefert es nur
  // bei expliziter Expansion). Es muss deshalb nachgeladen werden — ein Zugriff
  // auf session.line_items wäre hier immer `undefined`.
  let lineItem: Stripe.LineItem | undefined;
  try {
    const lineItems = await stripe.checkout.sessions.listLineItems(session.id, { limit: 2 });
    if (lineItems.data.some(item => item.price?.id === TOPUP_PRICE) &&
        (lineItems.data.length !== 1 || lineItems.has_more)) throw new Error('Mixed top-up checkout');
    lineItem = lineItems.data[0];
  } catch (e) {
    if (session.metadata?.voice_offer_id === 'voice_topup_250' || (e as Error).message === 'Mixed top-up checkout') throw e;
    console.warn(`[stripe-webhook] one-time ${session.id}: listLineItems failed: ${(e as Error).message}`);
  }

  if (session.metadata?.voice_offer_id === 'voice_topup_250' || lineItem?.price?.id === TOPUP_PRICE) {
    if (!lineItem) throw new Error('Missing Voice top-up line');
    return grantVoiceTopup(admin as unknown as SupabaseClient, session, lineItem);
  }
  const price = lineItem?.price ?? null;
  const planKey = await resolveOneTimePlanKey(admin, session, price);
  if (!planKey) {
    throw new Error(`one-time checkout ${session.id}: plan_key not resolvable (price=${price?.id ?? 'unknown'})`);
  }

  // Das Produkt, dessen Entitlements der Grant gewährt. Ohne Treffer gibt es
  // nichts zu gewähren — dann muss der Kauf als Fehler auffallen, statt einen
  // wirkungslosen Grant zu schreiben, für den der Kunde bezahlt hat.
  const productId = await resolveGrantProductId(admin, price?.id ?? null, planKey);
  if (!productId) {
    throw new Error(
      `one-time checkout ${session.id}: no products row for plan_key=${planKey} (price=${price?.id ?? 'unknown'}) — grant would be empty`,
    );
  }

  const paymentIntentId = typeof session.payment_intent === 'string'
    ? session.payment_intent
    : session.payment_intent?.id ?? null;

  // `payment_status` ist bei erfolgreichem Checkout 'paid'; 'unpaid' tritt bei
  // asynchronen Zahlarten auf. Nur ein bezahlter Kauf darf Rechte gewähren —
  // ein unbezahlter wird als widerrufen geführt und später über
  // `checkout.session.async_payment_succeeded` o. ä. nachgezogen.
  const paid = session.payment_status === 'paid';

  const row = {
    tenant_id: tenantId,
    product_id: productId,
    plan_key: planKey,
    source: 'one_time_purchase',
    purchase_reference: session.id,
    stripe_checkout_session_id: session.id,
    stripe_payment_intent_id: paymentIntentId,
    stripe_customer_id: typeof session.customer === 'string' ? session.customer : session.customer?.id ?? null,
    amount_total_cents: session.amount_total ?? 0,
    currency: (session.currency ?? 'eur').toLowerCase(),
    status: paid ? 'active' : 'revoked',
    // Der CHECK entitlement_grants_revocation_consistent verlangt, dass
    // revoked_at genau dann gesetzt ist, wenn der Status 'revoked' lautet.
    revoked_at: paid ? null : new Date().toISOString(),
    revoked_reason: paid ? null : `payment_status=${session.payment_status ?? 'unknown'}`,
    // Governance Launch gewährt dauerhaft — kein Ablaufdatum.
    expires_at: null,
    granted_at: new Date(session.created * 1000).toISOString(),
    updated_at: new Date().toISOString(),
  };

  const { error } = await admin
    .from('entitlement_grants')
    .upsert(row, { onConflict: 'source,purchase_reference' });
  if (error) throw error;
}

// Produkt-Zeile für einen Grant auflösen: erst über die konkrete Stripe-Price,
// sonst über `default_for_plan_key`. Dieselbe Reihenfolge wie in
// `tenant_entitlements()`, damit Grant und Subscription dasselbe Produkt
// treffen, sobald Ops die echte Price-ID nachträgt.
async function resolveGrantProductId(
  admin: SupabaseAdminClient,
  priceId: string | null,
  planKey: string,
): Promise<string | null> {
  if (priceId) {
    const { data } = await admin
      .from('products')
      .select('id')
      .eq('stripe_price_id', priceId)
      .maybeSingle();
    const id = (data as { id?: string } | null)?.id;
    if (id) return id;
  }

  const { data } = await admin
    .from('products')
    .select('id')
    .eq('default_for_plan_key', planKey)
    .maybeSingle();
  return (data as { id?: string } | null)?.id ?? null;
}

// Plan-Key eines Einmalkaufs auflösen.
//
// Reihenfolge: Session-Metadaten (von `stripe-checkout` gesetzt) →
// Preis-Metadaten (im Stripe-Dashboard gepflegt) → `public.products` über die
// Price-ID. Es gibt bewusst KEINEN 'free'-Fallback wie bei Abos: ein bezahlter
// Einmalkauf, dessen Plan sich nicht auflösen lässt, muss als Fehler
// auffallen, statt als Free-Kauf verbucht zu werden.
async function resolveOneTimePlanKey(
  admin: SupabaseAdminClient,
  session: Stripe.Checkout.Session,
  price: Stripe.Price | null,
): Promise<string | null> {
  const fromSession = normalizePlanKey(session.metadata?.plan_key);
  if (fromSession) return fromSession;

  const fromPrice = normalizePlanKey(price?.metadata?.plan_key);
  if (fromPrice) return fromPrice;

  if (price?.id) {
    const { data } = await admin
      .from('products')
      .select('default_for_plan_key')
      .eq('stripe_price_id', price.id)
      .maybeSingle();
    const fromProducts = normalizePlanKey(
      (data as { default_for_plan_key?: string } | null)?.default_for_plan_key,
    );
    if (fromProducts) return fromProducts;
  }

  return null;
}

// Plan-Key-Auflösung mit additivem Fallback.
//
// Jeder Kandidat wird über die Pricing-SSoT normalisiert: Altdaten wie
// `scale` werden auf `partner` abgebildet, unbekannte Keys verworfen. So
// landet niemals ein Plan-Bezeichner in `subscriptions.plan_key`, den das
// Prefer price.metadata.plan_key; else products.default_for_plan_key (UEm live
// catalog); else free_audit. Shared with stripe-checkout-verify via
// `_shared/stripe-subscription-sync.ts`.

// deno-lint-ignore no-explicit-any
async function syncInvoice(admin: SupabaseAdminClient, inv: Stripe.Invoice): Promise<void> {
  const customerId = typeof inv.customer === 'string' ? inv.customer : inv.customer?.id ?? null;
  const subId = invoiceSubscriptionId(inv as InvoiceSubscriptionShape);

  // Best-effort tenant lookup via subscriptions table — keeps invoices joinable.
  let tenantId: string | null = null;
  if (subId) {
    const { data } = await admin
      .from('subscriptions')
      .select('tenant_id')
      .eq('stripe_subscription_id', subId)
      .maybeSingle();
    tenantId = data?.tenant_id ?? null;
  }

  const row = {
    stripe_invoice_id: inv.id,
    stripe_customer_id: customerId,
    stripe_subscription_id: subId,
    tenant_id: tenantId,
    amount_due_cents: inv.amount_due ?? 0,
    amount_paid_cents: inv.amount_paid ?? 0,
    amount_remaining_cents: inv.amount_remaining ?? 0,
    currency: (inv.currency ?? 'eur').toLowerCase(),
    status: inv.status ?? 'open',
    billing_reason: inv.billing_reason ?? null,
    attempt_count: inv.attempt_count ?? 0,
    hosted_invoice_url: inv.hosted_invoice_url ?? null,
    invoice_pdf: inv.invoice_pdf ?? null,
    period_start: inv.period_start ? new Date(inv.period_start * 1000).toISOString() : null,
    period_end: inv.period_end ? new Date(inv.period_end * 1000).toISOString() : null,
    paid_at: inv.status_transitions?.paid_at
      ? new Date(inv.status_transitions.paid_at * 1000).toISOString()
      : null,
    updated_at: new Date().toISOString(),
    raw: inv as unknown as object,
  };

  const { error } = await admin
    .from('stripe_invoices')
    .upsert(row, { onConflict: 'stripe_invoice_id' });
  if (error) throw error;
}

// Steuer-Prüfung nach dem Kauf (Regeln in _shared/checkout-tax.ts).
//
// Erkennt Käufe außerhalb der steuerlich geprüften Märkte, fehlende USt bei
// Regelbesteuerung, ausgewiesene USt im § 19-Modus und falsche Fußzeilen —
// korrigiert aber NICHT automatisch: Erstattung, Kündigung, Storno oder
// Freigabe entscheidet ein Mensch. Deshalb best effort: Ein Befund hält die
// Webhook-Verarbeitung nie auf.
async function flagCheckoutTaxReview(admin: SupabaseClient, session: Stripe.Checkout.Session): Promise<void> {
  const billingCountry = session.customer_details?.address?.country ?? null;
  const taxCents = session.total_details?.amount_tax ?? 0;
  const findings = reviewCheckoutTax({
    taxMode: PRICING_TAX_MODE,
    billingCountry,
    amountTotalCents: session.amount_total ?? 0,
    taxAmountCents: taxCents,
  });
  if (findings.length === 0) return;
  await recordTaxReview(admin, {
    tenantId: session.metadata?.tenant_id ?? null,
    targetType: 'stripe_checkout_session',
    targetId: session.id,
    findings,
    details: {
      billing_country: billingCountry,
      tax_cents: taxCents,
      amount_total_cents: session.amount_total ?? 0,
      currency: session.currency ?? null,
      mode: session.mode,
      livemode: session.livemode,
    },
  });
}

async function flagInvoiceTaxReview(admin: SupabaseClient, inv: Stripe.Invoice): Promise<void> {
  // Versionsfest lesen: Der Produktions-Webhook bekommt Payloads in der
  // Konto-Standardversion (2026-04-22.dahlia) ohne `tax`/`subscription_details`.
  const facts = invoiceTaxFacts(inv as unknown as InvoiceLike);
  const findings = reviewInvoiceTax({
    taxMode: PRICING_TAX_MODE,
    customerCountry: facts.customerCountry,
    totalCents: facts.totalCents,
    taxAmountCents: facts.taxCents,
    footer: facts.footer,
  });
  if (findings.length === 0) return;
  await recordTaxReview(admin, {
    tenantId: facts.tenantId,
    targetType: 'stripe_invoice',
    targetId: inv.id,
    findings,
    details: {
      number: inv.number ?? null,
      customer_country: facts.customerCountry,
      tax_cents: facts.taxCents,
      total_cents: facts.totalCents,
      currency: inv.currency ?? null,
      billing_reason: inv.billing_reason ?? null,
      livemode: inv.livemode,
    },
  });
}

async function recordTaxReview(
  admin: SupabaseClient,
  args: {
    tenantId: string | null;
    targetType: string;
    targetId: string;
    findings: string[];
    details: Record<string, unknown>;
  },
): Promise<void> {
  // Immer im Function-Log, auch ohne Mandant (z. B. Rebuild-Kauf ohne Login).
  console.error(JSON.stringify({
    level: 'error',
    scope: 'billing_tax_review',
    tax_mode: PRICING_TAX_MODE,
    tenant_id: args.tenantId,
    target_type: args.targetType,
    target_id: args.targetId,
    findings: args.findings,
    ...args.details,
  }));
  if (!args.tenantId) return;
  try {
    const { error } = await admin.from('governance_admin_log').insert({
      tenant_id: args.tenantId,
      actor_user_id: null,
      actor_email: 'stripe-webhook',
      action: 'billing.tax_review_required',
      target_type: args.targetType,
      target_id: args.targetId,
      payload: { tax_mode: PRICING_TAX_MODE, findings: args.findings, ...args.details },
    });
    if (error) console.error(`[stripe-webhook] tax review log failed: ${error.message}`);
  } catch (e) {
    console.error(`[stripe-webhook] tax review log failed: ${(e as Error).message}`);
  }
}

// deno-lint-ignore no-explicit-any
async function recordPaymentEvent(admin: SupabaseAdminClient, event: Stripe.Event): Promise<void> {
  const occurredAt = new Date(event.created * 1000).toISOString();

  let amount = 0;
  let currency = 'eur';
  let status: 'succeeded' | 'failed' | 'pending' = 'pending';
  let failureCode: string | null = null;
  let failureMessage: string | null = null;
  let invoiceId: string | null = null;
  let customerId: string | null = null;
  let chargeId: string | null = null;
  let paymentIntentId: string | null = null;

  if (event.type === 'invoice.paid' || event.type === 'invoice.payment_failed') {
    const inv = event.data.object as Stripe.Invoice;
    amount = (event.type === 'invoice.paid' ? inv.amount_paid : inv.amount_due) ?? 0;
    currency = (inv.currency ?? 'eur').toLowerCase();
    status = event.type === 'invoice.paid' ? 'succeeded' : 'failed';
    invoiceId = inv.id;
    customerId = typeof inv.customer === 'string' ? inv.customer : inv.customer?.id ?? null;
    if (event.type === 'invoice.payment_failed') {
      const lastErr = (inv as unknown as { last_finalization_error?: { code?: string; message?: string } }).last_finalization_error;
      failureCode = lastErr?.code ?? null;
      failureMessage = lastErr?.message ?? null;
    }
  } else if (event.type === 'charge.failed' || event.type === 'charge.refunded') {
    const charge = event.data.object as Stripe.Charge;
    amount = charge.amount ?? 0;
    currency = (charge.currency ?? 'eur').toLowerCase();
    status = event.type === 'charge.failed' ? 'failed' : 'succeeded';
    failureCode = charge.failure_code ?? null;
    failureMessage = charge.failure_message ?? null;
    chargeId = charge.id;
    customerId = typeof charge.customer === 'string' ? charge.customer : charge.customer?.id ?? null;
    paymentIntentId = typeof charge.payment_intent === 'string' ? charge.payment_intent : charge.payment_intent?.id ?? null;
  }

  // tenant lookup via customer
  let tenantId: string | null = null;
  if (customerId) {
    const { data } = await admin
      .from('subscriptions')
      .select('tenant_id')
      .eq('stripe_customer_id', customerId)
      .limit(1)
      .maybeSingle();
    tenantId = data?.tenant_id ?? null;
  }

  const { error } = await admin
    .from('stripe_payment_events')
    .insert({
      stripe_event_id: event.id,
      event_type: event.type,
      stripe_invoice_id: invoiceId,
      stripe_customer_id: customerId,
      stripe_payment_intent_id: paymentIntentId,
      stripe_charge_id: chargeId,
      tenant_id: tenantId,
      status,
      amount_cents: amount,
      currency,
      failure_code: failureCode,
      failure_message: failureMessage,
      occurred_at: occurredAt,
      raw: event as unknown as object,
    });

  // unique-conflict means duplicate webhook delivery → silently ok
  if (error && !/duplicate key/i.test(error.message)) throw error;
}

async function recordTrialEventIfApplicable(
  admin: SupabaseAdminClient,
  event: Stripe.Event,
  kind: 'trial_started' | 'trial_will_end' | 'converted' | 'canceled',
): Promise<void> {
  const sub = event.data.object as Stripe.Subscription;
  // Only persist a trial-row if the subscription actually has trial fields,
  // otherwise we'd record `canceled` for every non-trial cancel — noise.
  if (kind !== 'canceled' && !sub.trial_start && !sub.trial_end) return;

  const customerId = typeof sub.customer === 'string' ? sub.customer : sub.customer?.id ?? null;

  let tenantId: string | null = null;
  if (sub.metadata?.tenant_id) tenantId = sub.metadata.tenant_id;
  else if (customerId) {
    const { data } = await admin
      .from('subscriptions')
      .select('tenant_id')
      .eq('stripe_customer_id', customerId)
      .limit(1)
      .maybeSingle();
    tenantId = data?.tenant_id ?? null;
  }

  const { error } = await admin
    .from('stripe_trial_events')
    .insert({
      stripe_event_id: event.id,
      stripe_subscription_id: sub.id,
      stripe_customer_id: customerId,
      tenant_id: tenantId,
      kind,
      trial_start: sub.trial_start ? new Date(sub.trial_start * 1000).toISOString() : null,
      trial_end: sub.trial_end ? new Date(sub.trial_end * 1000).toISOString() : null,
      occurred_at: new Date(event.created * 1000).toISOString(),
      raw: event as unknown as object,
    });

  if (error && !/duplicate key/i.test(error.message)) {
    console.warn('[stripe-webhook] trial event insert:', error.message);
  }
}

async function sendOnboardingWelcome(admin: SupabaseAdminClient, session: Stripe.Checkout.Session): Promise<void> {
  const email = session.customer_details?.email ?? session.customer_email;
  if (!email) {
    console.log("[stripe-webhook] checkout.session.completed: no email — skip welcome");
    return;
  }

  const RESEND_KEY = await getSecret('RESEND_API_KEY', 'resend_api_key');
  const FROM = Deno.env.get("RESEND_FROM") ?? "RealSync Dynamics <hello@realsyncdynamicsai.de>";
  const SITE = Deno.env.get("PUBLIC_SITE_URL") ?? "https://RealSyncDynamicsAI.de";

  // Plan-Key + Produkt aus Line-Items für Email-Personalisierung.
  // Verwende eine einfache Detection: amount_total + currency + first line description.
  const amount = session.amount_total ?? 0;
  const currency = (session.currency ?? "eur").toUpperCase();
  const isOneTime = session.mode === "payment";
  const isSubscription = session.mode === "subscription";
  // Der Plan-Name kommt aus der Pricing-SSoT, sobald die Session einen
  // plan_key trägt (das tut jede von `stripe-checkout` erzeugte Session).
  // Die Literale darunter sind nur noch der Fallback für Alt-Sessions —
  // ohne diese Auflösung bekäme ein Governance-Launch-Käufer eine
  // Willkommensmail über „RealSync Audit-Pro".
  const purchasedPlan = planByKey(session.metadata?.plan_key ?? null);
  const voiceOffer = isVoiceAgentSubscription(session.metadata)
    ? standaloneVoiceOfferById(session.metadata?.voice_offer_id)
    : undefined;
  const packLabel = session.metadata?.voice_offer_id;
  const selected = {"voice_100":"Sync & AI Voice 100","voice_250":"Sync & AI Voice 250","voice_500":"Sync & AI Voice 500","voice_1000":"Sync & AI Voice 1000","voice_2500":"Sync & AI Voice 2500","voice_5000":"Sync & AI Voice 5000","voice_topup_250":"Sync & AI Voice – 250 Zusatzminuten","voice_avatar":"Sync & AI Voice – Avatar-Erweiterung"} as Record<string,string>;
  const productLabel = (packLabel && Object.hasOwn(selected,packLabel) ? selected[packLabel] : undefined)
    ?? (voiceOffer ? `RealSync Voice Agent ${voiceOffer.name}` : undefined)
    ?? purchasedPlan?.name
    ?? (isSubscription
      ? "RealSync Cookie-SDK Pro"
      : isOneTime
        ? "RealSync Audit-Pro"
        : "RealSync Dynamics");

  // Setup-Wizard-URL mit session-id für Auto-Linking
  const setupUrl = `${SITE}/welcome?session=${encodeURIComponent(session.id)}&product=${encodeURIComponent(productLabel)}`;

  // Persistiere Onboarding-State (idempotent — falls Webhook retry, nichts kaputt)
  await admin
    .from("customer_onboarding")
    .upsert(
      {
        stripe_session_id: session.id,
        email,
        product_label: productLabel,
        amount_cents: amount,
        currency,
        mode: session.mode,
        completed_at: null,
      },
      { onConflict: "stripe_session_id" }
    )
    .select()
    .single();

  if (!RESEND_KEY) {
    console.log("[stripe-webhook] RESEND_API_KEY missing — onboarding state saved, email skipped");
    return;
  }

  const subject = `Willkommen bei RealSync Dynamics — ${productLabel}`;
  const html = `<!doctype html>
<html lang="de">
<body style="font-family:-apple-system,BlinkMacSystemFont,sans-serif;background:#f9fafb;margin:0;padding:24px;color:#374151;line-height:1.6">
  <div style="max-width:560px;margin:0 auto;background:#fff;padding:32px 28px;border:1px solid #e5e7eb">
    <h1 style="font-size:22px;color:#0f172a;font-weight:700;margin:0 0 16px">Willkommen — Kauf bestätigt.</h1>
    <p style="margin:0 0 16px"><strong>Produkt:</strong> ${productLabel}<br /><strong>Betrag:</strong> ${(amount / 100).toFixed(2)} ${currency}</p>
    <p style="margin:0 0 24px">Nächster Schritt: 3-Klick-Setup. Dort generierst du deinen API-Key, verbindest deine Domain und lädst das Embed-Snippet.</p>
    <a href="${setupUrl}" style="display:inline-block;padding:12px 24px;background:#6366f1;color:#fff;text-decoration:none;font-weight:600;border-radius:0">Setup starten</a>
    <hr style="border:none;border-top:1px solid #e5e7eb;margin:32px 0 16px" />
    <p style="font-size:11px;color:#9ca3af;margin:0 0 8px">RealSync Dynamics · Schwarzburger Str. 31, 98724 Neuhaus am Rennweg · Made in Germany · EU-Hosted</p>
    <p style="font-size:11px;color:#9ca3af;margin:0">Bei Fragen: <a href="mailto:hello@realsyncdynamicsai.de" style="color:#9ca3af">hello@realsyncdynamicsai.de</a></p>
  </div>
</body>
</html>`;

  await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${RESEND_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from: FROM, to: [email], subject, html }),
  });
}

// Trigger den Website-Rebuild-Workflow wenn der Checkout den
// Managed-Website-Tier gekauft hat. Stripe-Checkout-Session muss in metadata:
//   product_type: 'managed_website'
//   source_url:   'https://kunde.de'
//   tier?:        'managed' | 'premium' | 'enterprise'   (default: 'managed')
//   tenant_id?:   uuid
//   audit_id?:    uuid    (verlinkt vorhandenen DSGVO-Audit)
//   company?:     'ACME GmbH'
// gesetzt haben. Insert ist synchron (sichtbar im Admin sofort), Workflow-Run
// läuft via EdgeRuntime.waitUntil im Hintergrund — Webhook acked sofort.
//
async function triggerWebsiteRebuildIfApplicable(admin: SupabaseAdminClient, session: Stripe.Checkout.Session): Promise<void> {
  const meta = session.metadata ?? {};
  if (meta.product_type !== 'managed_website') return;

  const sourceUrl = meta.source_url;
  const email = session.customer_details?.email ?? session.customer_email;
  if (!sourceUrl || !email) {
    console.warn(`[stripe-webhook] managed_website checkout ${session.id}: missing source_url or email — skip rebuild`);
    return;
  }

  let domain = '';
  try { domain = new URL(sourceUrl).hostname.toLowerCase(); }
  catch {
    console.warn(`[stripe-webhook] managed_website ${session.id}: invalid source_url ${sourceUrl}`);
    return;
  }

  const tier = (['managed', 'premium', 'enterprise'].includes(meta.tier ?? '') ? meta.tier : 'managed') as
    'managed' | 'premium' | 'enterprise';

  // Insert queued row — Admin sieht ihn sofort, auch wenn waitUntil-Trigger
  // verloren geht ist der Job sichtbar und manuell resumebar.
  const { data: rebuild, error } = await admin
    .from('website_rebuilds')
    .insert({
      tenant_id:      meta.tenant_id ?? null,
      audit_id:       meta.audit_id ?? null,
      source_url:     sourceUrl,
      source_domain:  domain,
      customer_email: String(email).toLowerCase(),
      company:        meta.company ?? null,
      tier,
      status:         'queued',
    })
    .select('id')
    .single();

  if (error || !rebuild) {
    console.error(`[stripe-webhook] failed to queue website_rebuild for ${session.id}: ${error?.message}`);
    return;
  }

  // Fire-and-forget — Webhook muss in <30s acken, Workflow läuft im Hintergrund.
  const triggerPromise = fetch(`${SUPABASE_URL}/functions/v1/rebuild-website`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ rebuild_id: rebuild.id }),
  }).then(async (r) => {
    if (!r.ok) {
      const txt = await r.text().catch(() => '');
      console.error(`[stripe-webhook] rebuild-website trigger ${rebuild.id} failed: ${r.status} ${txt}`);
    } else {
      console.log(`[stripe-webhook] rebuild-website ${rebuild.id} triggered for ${domain}`);
    }
  }).catch((e) => {
    console.error(`[stripe-webhook] rebuild-website trigger ${rebuild.id} threw: ${(e as Error).message}`);
  });

  // @ts-ignore — EdgeRuntime is provided by Supabase Edge Runtime
  if (typeof EdgeRuntime !== 'undefined' && typeof EdgeRuntime.waitUntil === 'function') {
    // @ts-ignore
    EdgeRuntime.waitUntil(triggerPromise);
  }
}

/**
 * Server-side Purchase fan-out to ad platforms. Uses Stripe `session.id` as
 * the dedup eventId so a corresponding client-side pixel (if it ever fires
 * from a /success page) is merged by Meta instead of double-counted.
 *
 * Failures are intentionally swallowed — ad attribution loss must not roll
 * back the subscription write, since Stripe will retry the webhook on 500.
 */
async function reportPurchaseToAdPlatforms(
  session: Stripe.Checkout.Session,
  req: Request,
): Promise<void> {
  const amount = session.amount_total ?? 0;
  if (amount <= 0) return;

  try {
    await reportServerConversion({
      eventName: session.mode === 'subscription' ? 'Subscribe' : 'Purchase',
      eventId: session.id,
      eventTime: Math.floor(Date.now() / 1000),
      value: amount / 100,
      currency: (session.currency ?? 'eur').toUpperCase(),
      user: {
        email: session.customer_details?.email ?? session.customer_email ?? undefined,
        phone: session.customer_details?.phone ?? undefined,
        city: session.customer_details?.address?.city ?? undefined,
        country: session.customer_details?.address?.country ?? undefined,
        clientIp: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim(),
        userAgent: req.headers.get('user-agent') ?? undefined,
      },
      sourceUrl: session.success_url ?? undefined,
    });
  } catch (err) {
    console.warn('[stripe-webhook] purchase fan-out failed:', (err as Error).message);
  }
}

// Fire-and-forget: send invoice email via invoice-email Edge Function
async function sendInvoiceEmail(stripeInvoiceId: string, tenantId: string): Promise<void> {
  try {
    const fn_url = Deno.env.get('SUPABASE_URL');
    if (!fn_url) return; // No Supabase URL available
    const res = await fetch(`${fn_url}/functions/v1/invoice-email`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`,
      },
      body: JSON.stringify({
        stripe_invoice_id: stripeInvoiceId,
        tenant_id: tenantId,
      }),
    });
    if (!res.ok) {
      console.warn(
        `[stripe-webhook] invoice-email failed: HTTP ${res.status} for invoice ${stripeInvoiceId}`
      );
    }
  } catch (err) {
    console.warn(
      `[stripe-webhook] invoice-email error: ${(err as Error).message}`
    );
  }
}
