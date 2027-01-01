/**
 * Eigenständiges Voice-Agent-Abo: Kauf (stripe-checkout/voice-agent) und
 * Freischaltung (stripe-webhook → entitlement_grants, source voice_subscription).
 *
 * Geprüft wird vor allem, was schiefgehen darf, ohne dass es jemand merkt:
 * ein Voice-Abo im Plan-Sync (ersetzt das Haupt-Abo, widerruft Add-ons),
 * ein Kauf ohne bestätigtes Minutenkontingent, ein abweichender Stripe-Betrag.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  checkVoiceStripePrice,
  isVoiceAgentSubscription,
  isVoiceCheckoutEnabled,
  resolveVoiceOfferForCheckout,
  voiceCheckoutReturnBase,
  voiceGrantDecision,
  voiceOfferIdForPrice,
  voicePriceEnvName,
  voiceProductSentinel,
  isVoiceAgentCheckoutPath,
} from '../../supabase/functions/_shared/voice-agent-checkout';
import {
  isStandaloneVoiceOfferReleased,
  standaloneVoiceOfferById,
  VOICE_STANDALONE_OFFERS,
  LEGACY_VOICE_STANDALONE_OFFERS,
  VOICE_STANDALONE_TOPUP,
  VOICE_STANDALONE_AVATAR,
  standaloneVoiceOfferForSubscriptionById,
  type StandaloneVoiceOffer,
} from '../../shared/pricing';
import { canOfferVoiceCheckout, voiceCheckoutFlagEnabled } from '../../src/config/voice-checkout';
import { UNBACKED_CALLERS } from '../../src/config/production-edge-functions';

const root = resolve(__dirname, '../..');
const read = (p: string) => readFileSync(resolve(root, p), 'utf8');

const released: StandaloneVoiceOffer = {
  id: 'starter', name: 'Starter', monthlyEur: 89, availability: 'preview', monthlyMinutes: 300, extraMinuteEur: null, bullets: ['x'],
};
const monthly = { active: true, currency: 'eur', unit_amount: 8900, recurring: { interval: 'month', interval_count: 1 } };

describe('Voice-Angebote in der Pricing-SSoT', () => {
  it('enthält exakt sechs neue Pakete; nur 49 €/100 Min. bepreist; alle Checkout-gesperrt', () => {
    expect(VOICE_STANDALONE_OFFERS.map((offer) => [offer.monthlyMinutes, offer.monthlyEur])).toEqual([
      [100, 49], [250, null], [500, null], [1000, null], [2500, null], [5000, null],
    ]);
    expect(new Set(VOICE_STANDALONE_OFFERS.map((offer) => offer.id)).size).toBe(6);
    for (const offer of VOICE_STANDALONE_OFFERS) {
      expect(offer.id).toMatch(/_v20261219$/);
      expect(offer.extraMinuteEur).toBeNull();
      expect(offer.bullets.join(' ')).toContain('keine verbindliche Terminbuchung');
      expect(isStandaloneVoiceOfferReleased(offer)).toBe(false);
      expect(resolveVoiceOfferForCheckout(offer.id)).toEqual({ ok: false, code: 'OFFER_NOT_RELEASED' });
      expect(canOfferVoiceCheckout(offer, true, true)).toBe(false);
    }
    expect(VOICE_STANDALONE_TOPUP).toMatchObject({
      minutes: 250, priceEur: null, billing: 'one_time', availability: 'preview', checkoutReady: false,
    });
    expect(resolveVoiceOfferForCheckout(VOICE_STANDALONE_TOPUP.id)).toEqual({ ok: false, code: 'UNKNOWN_OFFER' });
  });

  it('Altverträge behalten ID, Preis und Kontingent, sind aber kein Neukauf', () => {
    expect(LEGACY_VOICE_STANDALONE_OFFERS.map(o => [o.id, o.monthlyEur, o.monthlyMinutes])).toEqual([
      ['starter', 89, 300], ['professional', 199, 1000], ['kanzlei_praxis', 349, 1200],
    ]);
    for (const offer of LEGACY_VOICE_STANDALONE_OFFERS) {
      expect(standaloneVoiceOfferById(offer.id)).toBeUndefined();
      expect(standaloneVoiceOfferForSubscriptionById(offer.id)).toEqual(offer);
      expect(isStandaloneVoiceOfferReleased(offer)).toBe(true);
      expect(resolveVoiceOfferForCheckout(offer.id)).toEqual({ ok: false, code: 'UNKNOWN_OFFER' });
    }
  });

  it('Avatar bleibt optional und ohne erfundenen Preis; Zusatzoptionen sind keine Abos', () => {
    expect(VOICE_STANDALONE_AVATAR.optional).toBe(true);
    expect(VOICE_STANDALONE_AVATAR.priceEur).toBeNull();
    expect(VOICE_STANDALONE_AVATAR.billing).toBeNull();
    for (const extra of [VOICE_STANDALONE_TOPUP, VOICE_STANDALONE_AVATAR]) {
      expect(extra.checkoutReady).toBe(false);
      expect(standaloneVoiceOfferById(extra.id)).toBeUndefined();
      expect(standaloneVoiceOfferForSubscriptionById(extra.id)).toBeUndefined();
      expect(resolveVoiceOfferForCheckout(extra.id)).toEqual({ ok: false, code: 'UNKNOWN_OFFER' });
    }
  });

  it('freigegeben erst mit Preis, Minuten > 0 und Leistungsumfang', () => {
    expect(isStandaloneVoiceOfferReleased(released)).toBe(true);
    expect(isStandaloneVoiceOfferReleased({ ...released, bullets: [] })).toBe(false);
    expect(isStandaloneVoiceOfferReleased({ ...released, monthlyMinutes: 0 })).toBe(false);
    expect(isStandaloneVoiceOfferReleased({ ...released, monthlyMinutes: null })).toBe(false);
    expect(isStandaloneVoiceOfferReleased({ ...released, monthlyEur: null })).toBe(false);
  });

  it('Webseitenangebot 499 € / 49 € Betreuung ist kanonisch und checkout-gesperrt', async () => {
    const { WEBSITE_PRODUCT_OFFERS } = await import('../../shared/pricing');
    expect(WEBSITE_PRODUCT_OFFERS.build.oneTimeEur).toBe(499);
    expect(WEBSITE_PRODUCT_OFFERS.maintenance.monthlyEur).toBe(49);
    expect(WEBSITE_PRODUCT_OFFERS.build.checkoutReady).toBe(false);
    expect(WEBSITE_PRODUCT_OFFERS.maintenance.checkoutReady).toBe(false);
  });
});

describe('stripe-checkout/voice-agent — Regeln', () => {
  it('Server-Schalter nur bei exakt "true"', () => {
    expect(isVoiceCheckoutEnabled('true')).toBe(true);
    for (const v of [undefined, null, '', 'TRUE', '1', 'yes', ' true']) expect(isVoiceCheckoutEnabled(v as string)).toBe(false);
  });

  it('lehnt unbekannte und nicht freigegebene Angebote ab', () => {
    expect(resolveVoiceOfferForCheckout('enterprise')).toEqual({ ok: false, code: 'UNKNOWN_OFFER' });
    expect(resolveVoiceOfferForCheckout(42)).toEqual({ ok: false, code: 'UNKNOWN_OFFER' });
    expect(resolveVoiceOfferForCheckout('starter')).toEqual({ ok: false, code: 'UNKNOWN_OFFER' });
    expect(resolveVoiceOfferForCheckout('minutes_100_v20261219')).toEqual({ ok: false, code: 'OFFER_NOT_RELEASED' });
  });

  it('Stripe-Price muss aktiv, EUR, monatlich und betragsgleich sein', () => {
    expect(checkVoiceStripePrice(monthly, released)).toEqual({ ok: true });
    expect(checkVoiceStripePrice({ ...monthly, active: false }, released)).toEqual({ ok: false, reason: 'inactive' });
    expect(checkVoiceStripePrice({ ...monthly, currency: 'usd' }, released)).toEqual({ ok: false, reason: 'currency' });
    expect(checkVoiceStripePrice({ ...monthly, recurring: null }, released)).toEqual({ ok: false, reason: 'not_monthly' });
    expect(checkVoiceStripePrice({ ...monthly, recurring: { interval: 'year', interval_count: 1 } }, released))
      .toEqual({ ok: false, reason: 'not_monthly' });
    expect(checkVoiceStripePrice({ ...monthly, recurring: { interval: 'month', interval_count: 3 } }, released))
      .toEqual({ ok: false, reason: 'not_monthly' });
    expect(checkVoiceStripePrice({ ...monthly, unit_amount: 7900 }, released)).toEqual({ ok: false, reason: 'amount' });
    expect(checkVoiceStripePrice(monthly, { ...released, monthlyEur: null })).toEqual({ ok: false, reason: 'amount' });
  });

  it('Price-IDs nur über Edge-Secrets, Zuordnung zurück über denselben Namen', () => {
    expect(voicePriceEnvName('kanzlei_praxis')).toBe('STRIPE_PRICE_VOICE_KANZLEI_PRAXIS');
    const env: Record<string, string> = { STRIPE_PRICE_VOICE_PROFESSIONAL: 'price_pro' };
    expect(voiceOfferIdForPrice('price_pro', (n) => env[n])).toBe('professional');
    expect(voiceOfferIdForPrice('price_other', (n) => env[n])).toBeNull();
    expect(voiceOfferIdForPrice(null, (n) => env[n])).toBeNull();
    // Leerer Secret-Wert darf keinen leeren Price zuordnen.
    expect(voiceOfferIdForPrice('', () => '')).toBeNull();
  });

  it('Rücksprung nur auf eigene Origins', () => {
    const site = 'https://realsyncdynamicsai.de';
    expect(voiceCheckoutReturnBase('https://realsyncdynamicsai.de', site)).toBe('https://realsyncdynamicsai.de');
    expect(voiceCheckoutReturnBase('https://abc123.realsyncdynamics-ai.pages.dev', site)).toBe('https://abc123.realsyncdynamics-ai.pages.dev');
    expect(voiceCheckoutReturnBase('http://localhost:5173', site)).toBe('http://localhost:5173');
    expect(voiceCheckoutReturnBase('https://evil.example', site)).toBe(site);
    expect(voiceCheckoutReturnBase('https://realsyncdynamicsai.de.evil.example', site)).toBe(site);
    expect(voiceCheckoutReturnBase(null, site)).toBe(site);
  });

  it('Edge Function: Schalter zuerst, Rolle owner/admin, kein Price aus dem Body', () => {
    const src = read('supabase/functions/stripe-checkout/voice-agent.ts');
    expect(src.indexOf("isVoiceCheckoutEnabled(Deno.env.get('VOICE_CHECKOUT_ENABLED'))"))
      .toBeLessThan(src.indexOf("req.headers.get('Authorization')"));
    expect(src).toMatch(/membership\.role !== 'owner' && membership\.role !== 'admin'/);
    expect(src).not.toMatch(/body\.(price|price_id|amount|stripe_price_id)/);
    expect(src).toContain("mode: 'subscription'");
    expect(src).toContain('subscription_data: { metadata }');
    expect(src).toContain('ALREADY_SUBSCRIBED');
  });
});

describe('stripe-webhook — Voice-Abo neben dem Haupt-Abo', () => {
  const src = read('supabase/functions/stripe-webhook/index.ts');

  it('Voice-Abos laufen NICHT durch syncSubscription/syncAddonItems', () => {
    const block = src.slice(src.indexOf("case 'customer.subscription.deleted': {"), src.indexOf("case 'customer.subscription.trial_will_end'"));
    const guard = block.indexOf('if (isVoiceAgentSubscription(sub.metadata))');
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(block.indexOf('syncSubscription(admin, sub)'));
    const voiceBranch = block.slice(guard, block.indexOf('break;', guard));
    expect(voiceBranch).toContain('syncVoiceAgentSubscription');
    expect(voiceBranch).toContain('enqueueVoiceAgent');
    expect(voiceBranch).not.toContain('syncAddonItems');
  });

  it('kein Bot-Budget-Plan aus dem Voice-Checkout', () => {
    expect(src).toContain("session.mode === 'subscription' && !isVoiceAgentSubscription(session.metadata)");
  });

  it('Grant idempotent je Abo, nur für freigegebene Angebote', () => {
    const fn = src.slice(src.indexOf('async function syncVoiceAgentSubscription'));
    expect(fn).toContain("onConflict: 'source,purchase_reference'");
    expect(fn).toContain('purchase_reference: sub.id');
    expect(fn).toContain('isStandaloneVoiceOfferReleased(pricedOffer)');
  });

  it('Grant-Zustand aus dem Abo-Status', () => {
    for (const s of ['active', 'trialing', 'past_due']) expect(voiceGrantDecision(s)).toBe('active');
    expect(voiceGrantDecision('incomplete')).toBe('skip');
    for (const s of ['canceled', 'unpaid', 'incomplete_expired', 'paused']) expect(voiceGrantDecision(s)).toBe('revoked');
  });

  it('erkennt Voice-Abos nur an product_type voice_agent', () => {
    expect(isVoiceAgentSubscription({ product_type: 'voice_agent' })).toBe(true);
    expect(isVoiceAgentSubscription({ product_type: 'managed_website' })).toBe(false);
    expect(isVoiceAgentSubscription(undefined)).toBe(false);
  });
});

describe('Migration 20261118120000', () => {
  const sql = read('supabase/migrations/20261118120000_voice_agent_standalone_subscription.sql');

  it('additiv: neue Grant-Quelle, bestehende Quellen bleiben', () => {
    for (const s of ['one_time_purchase', 'manual', 'promotion', 'migration', 'addon_subscription', 'voice_subscription']) {
      expect(sql).toContain(`'${s}'`);
    }
    expect(sql).not.toMatch(/\b(DROP TABLE|DELETE FROM|TRUNCATE|DROP COLUMN)\b/i);
  });

  it('ein Produkt je Angebot, Sentinel passt zum Webhook', () => {
    for (const o of LEGACY_VOICE_STANDALONE_OFFERS) expect(sql).toContain(`'${voiceProductSentinel(o.id)}'`);
  });

  it('setzt kein Minutenkontingent (kommt mit 20261213160000)', () => {
    expect(sql).not.toContain("'limit.bot_voice_minutes_monthly'");
  });
});

describe('Migration 20261213160000 (Minutenkontingent)', () => {
  const sql = read('supabase/migrations/20261213160000_voice_standalone_minutes.sql');
  const rb = read('supabase/rollback/20261213160000_voice_standalone_minutes.sql');

  it('setzt je Altvertrag genau die historischen Minuten', () => {
    expect(sql).toContain("'limit.bot_voice_minutes_monthly'");
    for (const o of LEGACY_VOICE_STANDALONE_OFFERS) {
      expect(sql).toMatch(new RegExp(`'${voiceProductSentinel(o.id)}',\\s+${o.monthlyMinutes}\\)`));
    }
  });

  it('additiv und idempotent', () => {
    expect(sql).toContain('ON CONFLICT (product_id, entitlement_id) DO NOTHING');
    expect(sql).not.toMatch(/\b(DROP|DELETE|TRUNCATE|UPDATE|ALTER)\b/i);
  });

  it('Rollback entfernt nur den Minutenwert der drei Voice-Produkte', () => {
    expect(rb).toContain('NICHT OHNE FREIGABE');
    expect(rb).toContain("e.key = 'limit.bot_voice_minutes_monthly'");
    for (const o of LEGACY_VOICE_STANDALONE_OFFERS) expect(rb).toContain(`'${voiceProductSentinel(o.id)}'`);
  });
});

describe('Oberfläche', () => {
  it('Kauf-Knopf nur mit Schalter, Deploy und Freigabe', () => {
    expect(voiceCheckoutFlagEnabled(undefined)).toBe(false);
    expect(voiceCheckoutFlagEnabled('true')).toBe(true);
    expect(canOfferVoiceCheckout(released, true, true)).toBe(true);
    expect(canOfferVoiceCheckout(released, false, true)).toBe(false);
    expect(canOfferVoiceCheckout(released, true, false)).toBe(false);
    expect(canOfferVoiceCheckout(standaloneVoiceOfferById('minutes_100_v20261219')!, true, true)).toBe(false);
    expect(canOfferVoiceCheckout(standaloneVoiceOfferById('minutes_100_v20261219')!, false, true)).toBe(false);
    expect(canOfferVoiceCheckout({ ...released, bullets: [] }, true, true)).toBe(false);
  });

  it('Voice-Checkout läuft als Unterpfad von stripe-checkout (kein eigener Slot)', () => {
    expect(UNBACKED_CALLERS.map((c) => c.slug)).not.toContain('checkout-voice-agent');
    expect(existsSync(resolve(root, 'supabase/functions/checkout-voice-agent'))).toBe(false);
    expect(read('src/features/billing/checkout.ts')).toContain("functions.invoke('stripe-checkout/voice-agent'");
    const index = read('supabase/functions/stripe-checkout/index.ts');
    // Weiche vor jeder Logik des Haupt-Checkouts (Body, Plan-Key, Stripe)
    const route = index.indexOf('isVoiceAgentCheckoutPath(new URL(req.url).pathname)');
    expect(route).toBeGreaterThan(-1);
    expect(route).toBeLessThan(index.indexOf("getSecret('STRIPE_SECRET_KEY'"));
  });

  it('Pfad-Erkennung nur für genau stripe-checkout/voice-agent', () => {
    expect(isVoiceAgentCheckoutPath('/functions/v1/stripe-checkout/voice-agent')).toBe(true);
    expect(isVoiceAgentCheckoutPath('/stripe-checkout/voice-agent/')).toBe(true);
    expect(isVoiceAgentCheckoutPath('/functions/v1/stripe-checkout')).toBe(false);
    expect(isVoiceAgentCheckoutPath('/functions/v1/stripe-checkout/voice-agent-x')).toBe(false);
    expect(isVoiceAgentCheckoutPath('/functions/v1/other/voice-agent')).toBe(false);
  });

  it('Route, noindex und Zustimmung zum Widerrufsrecht', () => {
    expect(read('src/App.tsx')).toContain('<Route path="/voice/checkout/:offerId" element={<VoiceCheckoutPage />} />');
    expect(read('public/robots.txt')).toContain('Disallow: /voice/checkout/');
    const page = read('src/pages/VoiceCheckoutPage.tsx');
    expect(page).toContain('noIndex');
    expect(page).toContain('§§ 356 Abs. 5, 327 BGB');
    expect(page).toContain('disabled={!agreedToTerms || !acknowledgedWithdrawal || redirecting}');
  });
});

