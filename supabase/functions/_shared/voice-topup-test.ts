// REA-22: strictly sandbox-only. Pulls denominations from Pricing SSoT.
// No Stripe or Deno imports; the verified webhook adapter supplies fresh facts.
import { VOICE_STANDALONE_TOPUP } from './pricing.generated.ts';

export const TOPUP = VOICE_STANDALONE_TOPUP;
export const TOPUP_TEST_TYPE = 'voice_topup_test';
export const TOPUP_CENTS = Math.round(TOPUP.priceEur * 100);
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isTopupTestPath(path: string, surface: 'stripe-checkout' | 'stripe-webhook'): boolean {
  return path.replace(/\/+$/, '').endsWith('/' + surface + '/voice-topup-test');
}
export function topupTestConfig(env: (key: string) => string | undefined) {
  const key = env('STRIPE_VOICE_TOPUP_TEST_KEY');
  const webhookSecret = env('STRIPE_VOICE_TOPUP_TEST_WEBHOOK_SECRET');
  const priceId = env('STRIPE_VOICE_TOPUP_TEST_PRICE_ID');
  const tenantId = env('VOICE_TOPUP_TEST_TENANT_ID');
  const dbUrl = env('VOICE_TOPUP_TEST_SUPABASE_URL');
  if (env('VOICE_TOPUP_TEST_ENABLED') !== 'true' || !key || !/^[rs]k_test_\S+$/.test(key)
    || !webhookSecret || !webhookSecret.startsWith('whsec_') || !priceId || !/^price_\w+$/.test(priceId)
    || !tenantId || !UUID_RE.test(tenantId) || !dbUrl || dbUrl !== env('SUPABASE_URL')) return null;
  return { key, webhookSecret, priceId, tenantId };
}
type Metadata = Record<string, string> | null | undefined;
export type OrderBinding = { orderId: string; tenantId: string };

export function topupTestMetadata(binding: OrderBinding) {
  return { product_type: TOPUP_TEST_TYPE, topup_id: TOPUP.id, tenant_id: binding.tenantId, order_id: binding.orderId };
}
export function readTopupTestBinding(metadata: Metadata, allowedTenant: string): OrderBinding | null {
  if (metadata?.product_type !== TOPUP_TEST_TYPE || metadata.topup_id !== TOPUP.id
    || metadata.tenant_id !== allowedTenant || !UUID_RE.test(allowedTenant)
    || !UUID_RE.test(metadata.order_id ?? '')) return null;
  return { orderId: metadata.order_id, tenantId: allowedTenant };
}
export interface PriceFacts {
  id: string; active: boolean; livemode: boolean; currency: string;
  unit_amount: number | null; type: string; recurring?: unknown;
}
export function validTopupTestPrice(p: PriceFacts, priceId: string): boolean {
  return p.id === priceId && p.livemode === false && p.active === true
    && p.currency === 'eur' && p.type === 'one_time' && p.recurring == null && p.unit_amount === TOPUP_CENTS;
}
export interface SessionFacts {
  id: string; livemode: boolean; mode: string | null; status: string | null;
  payment_status: string; currency: string | null; amount_subtotal: number | null;
  amount_total: number | null; metadata?: Metadata; client_reference_id: string | null;
  payment_intent: string | { id: string } | null;
}
export interface IntentFacts {
  id: string; livemode: boolean; status: string; amount: number; amount_received: number;
  currency: string; metadata?: Metadata;
}
export interface ChargeFacts {
  id: string; livemode: boolean; paid: boolean; captured: boolean; currency: string;
  amount: number; amount_refunded: number; disputed: boolean;
  payment_intent: string | { id: string } | null;
}
export interface LineFacts { quantity: number | null; price: PriceFacts | null; amount_subtotal: number; amount_total: number }
export const stripeId = (value: string | { id: string } | null | undefined) =>
  typeof value === 'string' ? value : value?.id ?? null;
export type Booking = OrderBinding & { sessionId: string | null; paymentIntentId: string; result: 'credited' | 'revoked' };

function trustedIntent(intent: IntentFacts, charge: ChargeFacts, allowedTenant: string): OrderBinding {
  const binding = readTopupTestBinding(intent.metadata, allowedTenant);
  if (!binding || intent.livemode !== false || !/^pi_\w+$/.test(intent.id)
    || intent.status !== 'succeeded' || intent.currency !== 'eur' || intent.amount !== TOPUP_CENTS
    || intent.amount_received !== TOPUP_CENTS || charge.livemode !== false
    || charge.paid !== true || charge.captured !== true || charge.currency !== 'eur'
    || charge.amount !== TOPUP_CENTS || stripeId(charge.payment_intent) !== intent.id
    || !Number.isInteger(charge.amount_refunded) || charge.amount_refunded < 0
    || charge.amount_refunded > TOPUP_CENTS || typeof charge.disputed !== 'boolean') {
    throw new Error('TOPUP_TEST_PAYMENT_MISMATCH');
  }
  return binding;
}
// Called only with session and PI reloaded from Stripe AFTER signature verification.
export function paidTopupTestBooking(session: SessionFacts, lines: readonly LineFacts[],
  intent: IntentFacts, charge: ChargeFacts, cfg: { tenantId: string; priceId: string }): Booking | null {
  const binding = readTopupTestBinding(session.metadata, cfg.tenantId);
  if (!binding || session.livemode !== false || !/^cs_test_\w+$/.test(session.id)
    || session.mode !== 'payment' || session.status !== 'complete'
    || session.client_reference_id !== binding.orderId) throw new Error('TOPUP_TEST_SESSION_MISMATCH');
  if (session.payment_status === 'unpaid') return null;
  if (session.payment_status !== 'paid' || session.currency !== 'eur'
    || session.amount_subtotal !== TOPUP_CENTS || session.amount_total !== TOPUP_CENTS
    || lines.length !== 1 || lines[0].quantity !== 1 || !lines[0].price
    || !validTopupTestPrice(lines[0].price, cfg.priceId)
    || lines[0].amount_subtotal !== TOPUP_CENTS || lines[0].amount_total !== TOPUP_CENTS
    || stripeId(session.payment_intent) !== intent.id) throw new Error('TOPUP_TEST_PRICE_MISMATCH');
  const verified = trustedIntent(intent, charge, cfg.tenantId);
  if (verified.orderId !== binding.orderId || verified.tenantId !== binding.tenantId)
    throw new Error('TOPUP_TEST_BINDING_MISMATCH');
  return { ...binding, sessionId: session.id, paymentIntentId: intent.id,
    result: charge.amount_refunded > 0 || charge.disputed ? 'revoked' : 'credited' };
}
// Refund or dispute may arrive before checkout completion. Revocation is sticky in SQL.
export function revokedTopupTestBooking(intent: IntentFacts, charge: ChargeFacts, allowedTenant: string): Booking {
  const binding = trustedIntent(intent, charge, allowedTenant);
  if (charge.amount_refunded === 0 && !charge.disputed) throw new Error('TOPUP_TEST_NOT_REVOKED');
  return { ...binding, sessionId: null, paymentIntentId: intent.id, result: 'revoked' };
}
