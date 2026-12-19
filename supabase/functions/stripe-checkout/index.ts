// Stripe Checkout creator.
//
// POST /functions/v1/stripe-checkout
// Authorization: Bearer <user JWT>
// Body: { tenant_id: uuid, plan_key: string, return_url?: string }
//
// 1. Verifies the caller is owner / admin of the tenant.
// 2. Resolves the Stripe Price ID for `plan_key` from public.products
//    (default_for_plan_key match). Falls back to 400 if no real Stripe
//    price is wired yet (sentinel `internal_default_*` prices won't work
//    against Stripe's API).
// 3. Re-uses or creates a Stripe Customer carrying metadata.tenant_id
//    so the existing stripe-webhook can sync the resulting subscription.
// 4. Creates a Stripe Checkout Session and returns its URL. The Stripe mode is
//    derived from `plan.purchaseMode` in the pricing SSoT — NOT from the
//    request body:
//      purchaseMode 'checkout'  → mode 'subscription' (recurring, trial-capable)
//      purchaseMode 'one_time'  → mode 'payment'      (single charge, no trial)
//    One-time purchases land in `entitlement_grants` via the webhook and ADD to
//    the tenant's subscription entitlements rather than replacing them.
//
// `plan_key = 'free_audit'` short-circuits with 400 — there's nothing to charge.
//
// Der Plan-Key wird gegen die Pricing-SSoT validiert und normalisiert
// (`scale` → `partner`), bevor irgendetwas mit Stripe passiert. So kann kein
// unbekannter oder veralteter Key eine Checkout-Session erzeugen.

import Stripe from 'npm:stripe@16.12.0';
import { handleVoiceTopupTestCheckout } from './voice-topup-test.ts';
import { isTopupTestPath } from '../_shared/voice-topup-test.ts';
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { corsHeaders, handleOptions, jsonResponse, jsonError } from '../_shared/gateway.ts';
import { normalizePlanKey, planByKey, PRICING_TAX_MODE, ENTERPRISE_SELF_SERVICE_PAUSED } from '../_shared/pricing.generated.ts';
import { checkoutTaxParams, invoiceFooter } from '../_shared/checkout-tax.ts';
import {
  isRealStripeCustomerId, isTrialEligibleForCheckout,
  customerIdempotencyKey, customerSearchQuery, STRIPE_ERROR_PUBLIC_MESSAGE,
  isValidTenantId,
} from './customer.ts';
import { checkStripePrice, stripeEnvironmentFromKey } from './price-match.ts';
import { handleVoiceAgentCheckout } from './voice-agent.ts';
import { isVoiceAgentCheckoutPath } from '../_shared/voice-agent-checkout.ts';

// COMMERCIAL-SSOT: temporary production hotfix.
// Canonical source migration tracked in Phase 2.
// Plan-Keys, die niemals über Self-Service gekauft oder als Trial gestartet
// werden dürfen. Seit 2026-10-24 (Dominik) ist Enterprise monatlich per
// Checkout kaufbar; die Jahresvariante bleibt gesperrt (keine Jahres-Prices
// in Stripe, `yearlyCheckoutUnavailable`).
const ENTERPRISE_SELF_SERVICE_BLOCKED = new Set(['enterprise_yearly']);

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

// Vault-first, env-fallback. Lets an operator provision the live key via
//   select public.set_app_secret('stripe_secret_key', 'sk_live_...');
// without a function redeploy. Critically, this must run inside the request
// handler — a missing key must never throw at module-evaluation time, since
// that crashes ALL requests (including the OPTIONS preflight) without CORS
// headers and surfaces to the browser as "Failed to send a request to the
// Edge Function".
async function getSecret(envVar: string, vaultName: string): Promise<string | null> {
  // Vault-first, env-fallback: a key provisioned via set_app_secret() must be
  // able to OVERRIDE a stale or placeholder env var without a function
  // redeploy. (Previously this read env first, which silently defeated that
  // override — a `sk_live_…_KEY` placeholder env var could not be corrected
  // via the Vault.)
  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const { data, error } = await admin.rpc('get_app_secret', { secret_name: vaultName });
  if (!error && typeof data === 'string' && data.length > 0) return data;
  return Deno.env.get(envVar) ?? null;
}

Deno.serve(async (req) => {
  if (isTopupTestPath(new URL(req.url).pathname, 'stripe-checkout')) return await handleVoiceTopupTestCheckout(req);
  // Voice-Agent-Abo als Unterpfad, weil kein neuer Function-Slot möglich ist
  // (Free-Plan). Eigene Regeln und eigener Schalter in ./voice-agent.ts.
  if (isVoiceAgentCheckoutPath(new URL(req.url).pathname)) {
    try {
      return await handleVoiceAgentCheckout(req);
    } catch (e) {
      console.error('[stripe-checkout/voice-agent] unhandled error', (e as Error)?.message ?? 'unknown');
      return jsonError(500, 'INTERNAL', 'request failed');
    }
  }
  const preflight = handleOptions(req); if (preflight) return preflight;
  if (req.method !== 'POST')   return jsonError(405, 'BAD_REQUEST', 'POST only');

  const stripeSecret = await getSecret('STRIPE_SECRET_KEY', 'stripe_secret_key');
  if (!stripeSecret) return jsonError(500, 'STRIPE_NOT_CONFIGURED', 'stripe secret key not configured (neither env nor vault)');
  const stripe = new Stripe(stripeSecret, { apiVersion: '2024-06-20' });

  const auth = req.headers.get('Authorization');
  if (!auth?.startsWith('Bearer ')) return jsonError(401, 'UNAUTHORIZED', 'missing bearer token');

  // Verify caller
  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
  const { data: userResp, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userResp.user) return jsonError(401, 'UNAUTHORIZED', 'invalid token');
  const userId = userResp.user.id;
  const userEmail = userResp.user.email;

  let body: { tenant_id?: string; plan_key?: string; return_url?: string; pilot?: boolean };
  try { body = await req.json(); } catch { return jsonError(400, 'BAD_REQUEST', 'invalid json'); }

  if (!body.tenant_id || !body.plan_key) {
    return jsonError(400, 'BAD_REQUEST', 'tenant_id and plan_key required');
  }
  // tenant_id fließt in die Stripe-Search-Query — nur UUIDs zulassen, sonst
  // 400 ohne jeden Stripe-Aufruf.
  if (!isValidTenantId(body.tenant_id)) {
    return jsonError(400, 'BAD_REQUEST', 'invalid tenant_id');
  }

  // Validierung gegen die Pricing-SSoT. `normalizePlanKey` bildet Altdaten
  // (`scale`, `scale_yearly`, `free`) auf die kanonischen Keys ab; alles
  // andere wird abgewiesen, statt später an Stripe zu scheitern.
  const planKey = normalizePlanKey(body.plan_key);
  const plan = planKey ? planByKey(planKey) : null;
  if (!planKey || !plan) {
    return jsonError(400, 'UNKNOWN_PLAN', `unbekannter plan_key: ${body.plan_key}`);
  }
  if (plan.purchaseMode === 'free') {
    return jsonError(400, 'BAD_REQUEST', 'Free Audit braucht keinen Checkout');
  }
  if (plan.purchaseMode === 'inquiry') {
    return jsonError(400, 'INQUIRY_ONLY',
      `${plan.name} wird über /contact-sales abgeschlossen, nicht über Self-Service-Checkout`);
  }
  // Enterprise-Neukauf vorläufig nur auf Anfrage (shared/pricing.ts,
  // ENTERPRISE_SELF_SERVICE_PAUSED, 2026-11-21) — serverseitig, damit ein
  // selbst gebauter Request die Sperre nicht umgeht. Bestehende Abos und das
  // Kundenportal sind nicht betroffen; diese Function legt nur neue Sessions an.
  if (plan.id === 'enterprise' && ENTERPRISE_SELF_SERVICE_PAUSED) {
    return jsonError(400, 'INQUIRY_ONLY',
      `${plan.name} ist derzeit nur auf Anfrage über /contact-sales erhältlich`);
  }
  // Stillgelegte Pläne sind aus dem Verkauf, nicht aus dem Betrieb: Ihre
  // laufenden Abos rechnen unverändert weiter ab, ein *neues* entsteht nicht
  // mehr. Die Prüfung gehört hierher und nicht nur in die Oberfläche — sonst
  // bliebe der Plan über einen selbst gebauten Request käuflich, und die
  // Stilllegung wäre eine Anzeigeentscheidung statt einer Regel.
  if (plan.availability === 'legacy') {
    return jsonError(400, 'PLAN_RETIRED',
      `${plan.name} wird nicht mehr angeboten. Bestehende Abos laufen unverändert weiter.`);
  }
  // COMMERCIAL-SSOT: temporary production hotfix.
  // Canonical source migration tracked in Phase 2.
  //
  // Harter Stopp für die Enterprise-Jahresvariante — bewusst unabhängig von
  // `purchaseMode` UND von `availability`. Der Monatsplan ist seit
  // 2026-10-24 per Checkout kaufbar (ohne Trial, `trialDays: 0`).
  //
  // Wirkt ausschliesslich auf NEUE Checkout-Sessions. Bestehende Abos und
  // laufende Trials liegen in `public.subscriptions` und werden hier nicht
  // gelesen, nicht geschrieben und nicht beendet.
  if (ENTERPRISE_SELF_SERVICE_BLOCKED.has(planKey)) {
    return jsonError(400, 'ENTERPRISE_CONTRACT_ONLY',
      `${plan.name} jährlich ist nicht im Self-Service buchbar — ` +
      `bitte monatlich buchen oder über /contact-sales anfragen.`);
  }
  body.plan_key = planKey;

  // Membership + role check
  const { data: membership, error: memberErr } = await userClient
    .from('memberships').select('role')
    .eq('tenant_id', body.tenant_id).eq('user_id', userId).maybeSingle();
  if (memberErr) return jsonError(500, 'INTERNAL', memberErr.message);
  if (!membership) return jsonError(403, 'FORBIDDEN', 'not a member of this tenant');
  if (membership.role !== 'owner' && membership.role !== 'admin') {
    return jsonError(403, 'FORBIDDEN', 'only owner/admin may start checkout');
  }

  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });

  // Resolve Stripe Price ID.
  //
  // COMMERCIAL-SSOT: temporary production hotfix.
  // Canonical source migration tracked in Phase 2.
  //
  // Frueher war das eine Sperrliste: alles galt als echte Price, was NICHT
  // mit `internal_default_` beginnt. Gegen die Live-Daten gemessen liess das
  // sechs Eintraege durch, die Stripe nie akzeptiert:
  //
  //   starter_yearly   STRIPE_PRICE_STARTER_YEARLY_XXX
  //   growth_yearly    STRIPE_PRICE_GROWTH_YEARLY_XXX
  //   agency_yearly    STRIPE_PRICE_AGENCY_YEARLY_XXX
  //   partner_yearly   STRIPE_PRICE_SCALE_YEARLY_XXX
  //   free_tier        internal_free_tier   (anderes Praefix)
  //   free_audit       ""                   (leer)
  //
  // `starter_yearly` und `growth_yearly` sind verkaufbar: Wer heute
  // „jaehrlich" waehlt, bekam damit einen Stripe-API-Fehler statt einer
  // verstaendlichen Antwort — der Fehlschlag passierte spaet und an der
  // falschen Stelle.
  //
  // Deshalb jetzt eine Positivliste: Nur eine echte Stripe-Price-ID zaehlt,
  // und die beginnt immer mit `price_`. Alles andere ist ein Platzhalter,
  // ein Sentinel oder leer und wird hier sauber mit PRICE_NOT_CONFIGURED
  // abgewiesen, bevor Stripe ueberhaupt gerufen wird.
  const { data: products, error: prodErr } = await admin
    .from('products')
    .select('stripe_price_id, name')
    .eq('default_for_plan_key', body.plan_key);
  if (prodErr) return jsonError(500, 'INTERNAL', prodErr.message);

  const isLiveStripePrice = (id: string | null | undefined): boolean =>
    typeof id === 'string' && id.startsWith('price_');
  const realPrice = (products ?? []).find((p) => isLiveStripePrice(p.stripe_price_id));
  if (!realPrice) {
    return jsonError(400, 'PRICE_NOT_CONFIGURED',
      `no Stripe Price wired for plan_key=${body.plan_key}; insert a real price_xxx into public.products with default_for_plan_key=${body.plan_key}`);
  }

  // Re-use or create the tenant's Stripe Customer.
  let stripeCustomerId: string | null = null;
  const { data: existingSub, error: subErr } = await admin
    .from('subscriptions').select('stripe_customer_id, plan_key, status, trial_end, trial_ends_at')
    .eq('tenant_id', body.tenant_id)
    // Feste Sortierung: bei (unerwartet) mehreren Zeilen immer die jüngste.
    .order('updated_at', { ascending: false, nullsFirst: false })
    .limit(1).maybeSingle();
  // Ein Lookup-Fehler darf nicht wie „kein Abo" aussehen — sonst bekäme ein
  // Bestandskunde bei einem DB-Aussetzer eine zweite Testphase und einen
  // zweiten Stripe-Customer.
  if (subErr) return jsonError(500, 'INTERNAL', subErr.message);

  // Eine Testphase pro Mandant. Wer schon eine hatte (kartenlos über
  // `create-trial-subscription` oder über Stripe — beide hinterlassen ein
  // Trial-Ende in der Abo-Zeile) oder ein laufendes Abo führt (Upgrade),
  // zahlt ab der ersten Abbuchung. Ohne diese Prüfung bekäme jeder erneute
  // Checkout desselben Mandanten wieder 14 Tage geschenkt. Spiegelbild:
  // `isTrialEligible()` in src/core/billing/trial.ts für die Anzeige.
  // Free-Tier-Zeilen (plan_key free_audit/free_tier bzw. Platzhalter-Customer
  // `free_tier_no_stripe_<tenant_id>`) zählen weder als laufendes Abo noch als
  // verbrauchte Testphase — Free-Nutzer bekommen die 14 Tage.
  const trialEligible = isTrialEligibleForCheckout(existingSub);

  const SITE = Deno.env.get('PUBLIC_SITE_URL') ?? 'https://realsyncdynamicsai.de';
  const base = req.headers.get('origin') ?? body.return_url ?? SITE;
  const successUrl = `${base}/checkout/success?session_id={CHECKOUT_SESSION_ID}&plan_key=${encodeURIComponent(body.plan_key!)}`;
  // Cancel lands on the dedicated abort screen (CTA back to /#pricing), not /pricing?checkout=.
  const cancelUrl  = `${base}/checkout/cancelled`;

  // Einmalkauf vs. Abo. Der Modus stammt AUSSCHLIESSLICH aus der Pricing-SSoT
  // (`plan.purchaseMode`) und niemals aus dem Request-Body — sonst könnte ein
  // Aufrufer ein Abo als Einmalzahlung abschließen.
  const isOneTime = plan.purchaseMode === 'one_time';

  // Trial: Die Pricing-SSoT (`plan.trialDays`) entscheidet allein, ob ein
  // Abo mit Testphase startet. Die Preisseite bewirbt „14 Tage kostenlos
  // testen" für Starter/Growth — bis hierher wurde der Trial aber nur mit
  // `body.pilot === true` gesetzt, das öffentliche CTAs nie senden. Ergebnis:
  // beworbener Trial, sofortige Abbuchung. Stripe belastet erst nach Ablauf
  // der Testphase — Kündigung innerhalb der Frist bleibt kostenfrei.
  // `pilot` markiert nur noch Sales-Piloten (Metadaten für Auswertung),
  // ändert an der Abrechnung nichts mehr.
  // Für Einmalkäufe existiert keine Subscription und damit auch kein Trial.
  const subscriptionData: Stripe.Checkout.SessionCreateParams.SubscriptionData = {
    metadata: { tenant_id: body.tenant_id, plan_key: body.plan_key },
  };
  if (!isOneTime && plan.trialDays > 0 && trialEligible) {
    subscriptionData.trial_period_days = plan.trialDays;
  }
  if (!isOneTime && body.pilot === true) {
    subscriptionData.metadata = { ...subscriptionData.metadata, pilot: 'true' };
  }

  // Stripe-API-Aufrufe in try/catch: ohne Fang würde eine Exception (z.B.
  // ungültiger STRIPE_SECRET_KEY oder fehlende Stripe-Tax-Adresse) Deno.serve
  // mit einer Response ohne CORS-/JSON-Header verlassen — supabase-js meldet
  // das dann nur als generisches "Failed to send a request to the Edge
  // Function" ohne nutzbare Fehlermeldung im Frontend.
  try {
    // Der Betrag des Stripe-Price muss dem angezeigten SSoT-Betrag
    // entsprechen. Price-ID (Migration) und Anzeige (Deploy) werden getrennt
    // ausgerollt — ein Rest der alten Price-ID darf nie still einen anderen
    // Betrag abrechnen. Vor dem Customer-Anlegen, damit nichts liegen bleibt.
    // Für Pläne mit Eintrag in PLAN_STRIPE_EXPECTATIONS (Enterprise) zusätzlich
    // Umgebung, Steuermodus und Produkt; unbekannte Umgebung oder fehlende
    // Produkt-Zuordnung sperren den Checkout.
    const stripePrice = await stripe.prices.retrieve(realPrice.stripe_price_id);
    const priceCheck = checkStripePrice(
      stripePrice, plan.price, isOneTime, body.plan_key!, stripeEnvironmentFromKey(stripeSecret),
    );
    if (!priceCheck.ok) {
      console.error('[stripe-checkout] price mismatch', {
        plan_key: body.plan_key, price_id: realPrice.stripe_price_id, reason: priceCheck.reason,
        unit_amount: stripePrice.unit_amount, currency: stripePrice.currency,
        interval: stripePrice.recurring?.interval ?? null,
        interval_count: stripePrice.recurring?.interval_count ?? null,
        active: stripePrice.active, livemode: stripePrice.livemode,
        tax_behavior: stripePrice.tax_behavior ?? null,
        product: typeof stripePrice.product === 'string' ? stripePrice.product : stripePrice.product?.id ?? null,
      });
      return jsonError(409, 'PRICE_MISMATCH',
        `Der hinterlegte Stripe-Preis für ${plan.name} passt nicht zum angezeigten Preis ` +
        `oder ist nicht freigegeben. Der Checkout ist gesperrt, bis der Preis angeglichen ist.`);
    }

    // Nur echte Stripe-Customer (`cus_…`) wiederverwenden. Der Free-Tier-
    // Platzhalter `free_tier_no_stripe_<tenant_id>` würde von Stripe mit
    // „No such customer" abgelehnt (→ 502 für jeden Free-Tenant).
    if (isRealStripeCustomerId(existingSub?.stripe_customer_id)) {
      stripeCustomerId = existingSub!.stripe_customer_id!;
    } else {
      // Doppelte Customers vermeiden: Ein abgebrochener Checkout hinterlässt
      // einen Customer, den erst der Webhook (checkout.session.completed →
      // upsert auf tenant_id) in `subscriptions` nachträgt. Daher zuerst einen
      // vorhandenen Customer dieses Mandanten suchen, sonst idempotent anlegen.
      const found = await stripe.customers.search({
        query: customerSearchQuery(body.tenant_id), limit: 1,
      });
      if (found.data[0]?.id) {
        stripeCustomerId = found.data[0].id;
      } else {
        const customer = await stripe.customers.create({
          email: userEmail ?? undefined,
          metadata: { tenant_id: body.tenant_id },
        }, { idempotencyKey: customerIdempotencyKey(body.tenant_id, userId) });
        stripeCustomerId = customer.id;
      }
    }

    // Abo-Rechnungen erzeugt Stripe selbst und übernimmt die Fußzeile vom
    // Customer. Deshalb vor jedem Abo-Checkout an den Steuermodus angleichen:
    // EXEMPT → § 19-Hinweis (§ 34a UStDV), EU_STANDARD → leer (entfernt einen
    // alten § 19-Hinweis). Einmalkäufe setzen die Fußzeile über invoice_creation.
    if (!isOneTime) {
      await stripe.customers.update(stripeCustomerId!, {
        invoice_settings: { footer: invoiceFooter(PRICING_TAX_MODE) },
      });
    }

    const session = await stripe.checkout.sessions.create({
      mode: isOneTime ? 'payment' : 'subscription',
      customer: stripeCustomerId!,
      line_items: [{ price: realPrice.stripe_price_id, quantity: 1 }],
      metadata: {
        tenant_id: body.tenant_id,
        plan_key: body.plan_key,
        pilot: body.pilot ? 'true' : 'false',
        purchase_mode: plan.purchaseMode,
      },
      // `subscription_data` ist im Modus `payment` von Stripe nicht erlaubt und
      // würde die Session-Erstellung mit einem 400 abweisen. Stattdessen tragen
      // wir die Tenant-Zuordnung über `payment_intent_data.metadata`, damit
      // auch Charge-Events (charge.failed / charge.refunded) auf den Tenant
      // zurückführbar bleiben.
      ...(isOneTime
        ? {
            payment_intent_data: {
              metadata: { tenant_id: body.tenant_id, plan_key: body.plan_key },
            },
          }
        : { subscription_data: subscriptionData }),
      success_url: successUrl,
      cancel_url: cancelUrl,
      allow_promotion_codes: true,
      // Steuer, Rechnungsadresse, Rechnung (Einmalkauf) und Hinweis über dem
      // Bezahlknopf aus dem Steuermodus der Pricing-SSoT, nie fest verdrahtet.
      // EU_STANDARD → Stripe Tax schlägt die USt auf die Netto-Preise auf.
      ...checkoutTaxParams({
        sessionMode: isOneTime ? 'payment' : 'subscription',
        existingCustomer: true,
        taxMode: PRICING_TAX_MODE,
      }),
    });

    return jsonResponse({ ok: true, url: session.url, session_id: session.id });
  } catch (e) {
    const err = e as { message?: string; code?: string; type?: string };
    console.error('[stripe-checkout] stripe error', {
      message: err?.message, code: err?.code, type: err?.type,
    });
    return jsonError(502, 'STRIPE_ERROR', STRIPE_ERROR_PUBLIC_MESSAGE);
  }
});

