// In-process usage helpers for edge functions.
//
// Two layers:
//
// 1. Read current month total:           getCurrentTotal(admin, tenantId, key)
// 2. Check + record in one go:           consumeUsage(admin, tenantId, key, delta)
// 3. Check only (book later):            assertWithinQuota(admin, tenantId, key, delta)
//
// `consumeUsage` is the canonical pattern: it loads the per-tenant entitlement
// limit (from product_entitlements via tenant_entitlements), checks any global
// hard cap from usage_limits_config, then inserts a usage_events row. The DB
// trigger updates usage_totals atomically.
//
// Failure semantics:
//   QUOTA_EXCEEDED  the new total would exceed the per-plan or global hard limit
//   INTERNAL        DB error
//
// The check-then-insert sequence is intentionally cheap and explicit. It is
// race-prone under heavy concurrency; for hard isolation we'd need a SELECT ...
// FOR UPDATE on usage_totals or a SERIALIZABLE transaction. That's an opt-in
// follow-up; the v1 contract is "one increment per request, the trigger keeps
// totals correct, brief over-shoot under contention is acceptable for soft
// quotas".
//
// Wertesemantik (fehlender Schlüssel / -1 / 0 / n) und Fail-closed-Regeln
// stehen in _shared/quotaRule.ts. Unbrauchbare Resolver- oder Konfig-Daten
// → UsageError('INTERNAL'), nie „passt". Weder consumeUsage noch
// assertWithinQuota sind eine harte Budgetgarantie (keine Reservierung,
// keine Sperre, keine Idempotenz).

import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { hardLimitFromConfig, planLimitFromResolver, QuotaConfigError, quotaViolation } from './quotaRule.ts';

export class UsageError extends Error {
  code: 'QUOTA_EXCEEDED' | 'INTERNAL' | 'NOT_FOUND' = 'QUOTA_EXCEEDED';
  details?: Record<string, unknown>;
  constructor(message: string, code: UsageError['code'] = 'QUOTA_EXCEEDED', details?: Record<string, unknown>) {
    super(message); this.code = code; this.details = details;
  }
}

export interface UsageSnapshot {
  total: number;
  hardLimit: number | null;     // -1 = unlimited, null = no cap
  softLimit: number | null;
  billingMode: 'included' | 'metered' | 'overage' | 'none';
  warning: boolean;             // true if total >= softLimit
}

const periodMonth = (d = new Date()): string =>
  `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`;

export async function getCurrentTotal(
  admin: SupabaseClient,
  tenantId: string,
  entitlementKey: string,
): Promise<number> {
  const { data, error } = await admin
    .from('usage_totals')
    .select('total')
    .eq('tenant_id', tenantId)
    .eq('entitlement_key', entitlementKey)
    .eq('period_month', periodMonth())
    .maybeSingle();
  if (error) throw new UsageError(error.message, 'INTERNAL');
  return data?.total ?? 0;
}

interface ConfigRow { hard_limit: number | null; soft_limit: number | null; billing_mode: UsageSnapshot['billingMode'] }

async function loadLimits(
  admin: SupabaseClient,
  tenantId: string,
  entitlementKey: string,
): Promise<{ planLimit: number | null; cfg: ConfigRow | null }> {
  const [planResp, cfgResp] = await Promise.all([
    admin.rpc('tenant_entitlements', { p_tenant_id: tenantId }),
    admin.from('usage_limits_config')
      .select('hard_limit, soft_limit, billing_mode')
      .eq('entitlement_key', entitlementKey)
      .maybeSingle(),
  ]);
  if (planResp.error) throw new UsageError(planResp.error.message, 'INTERNAL');
  if (cfgResp.error)  throw new UsageError(cfgResp.error.message, 'INTERNAL');

  // Fehlender Schlüssel → null (keine Planprüfung, siehe quotaRule.ts);
  // unbrauchbare Antwort → INTERNAL (fail-closed).
  try {
    const planLimit = planLimitFromResolver(planResp.data, entitlementKey);
    hardLimitFromConfig(cfgResp.data);
    return { planLimit, cfg: cfgResp.data as ConfigRow | null };
  } catch (e) {
    if (e instanceof QuotaConfigError) throw new UsageError(e.message, 'INTERNAL');
    throw e;
  }
}

/**
 * Record a usage delta without checking limits.
 *
 * Use this AFTER an external resource (LLM call, third-party API) has been
 * paid for, when refusing to log would silently lose the usage. The DB trigger
 * still keeps usage_totals correct; consumers can react to over-limit on the
 * next read.
 */
export async function recordUsage(
  admin: SupabaseClient,
  tenantId: string,
  entitlementKey: string,
  delta = 1,
  metadata: Record<string, unknown> = {},
): Promise<void> {
  if (delta === 0) return;
  const { error } = await admin.from('usage_events').insert({
    tenant_id: tenantId,
    entitlement_key: entitlementKey,
    delta,
    metadata,
  });
  if (error) throw new UsageError(error.message, 'INTERNAL');
}

interface QuotaState {
  current: number;
  next: number;
  planLimit: number | null;
  cfg: ConfigRow | null;
}

/**
 * Reine Vorab-Prüfung ohne Buchung — dieselbe Regel wie consumeUsage
 * (quotaRule.ts): Plan-Limit aus tenant_entitlements (fehlender Schlüssel =
 * keine Planprüfung, -1 = unbegrenzt, 0 = kein Kontingent, n = Obergrenze)
 * und globale hard_limit aus usage_limits_config.
 *
 * Für Aufrufer, die den tatsächlichen Verbrauch erst NACH dem externen Aufruf
 * kennen (ai-gateway: Tokens) und deshalb vorher prüfen, danach mit
 * recordUsage buchen. Reserviert nichts: parallele Aufrufe können das
 * Kontingent überschreiten. Wirft UsageError('QUOTA_EXCEEDED') bzw.
 * ('INTERNAL') bei DB-/Konfigurationsfehlern.
 */
export async function assertWithinQuota(
  admin: SupabaseClient,
  tenantId: string,
  entitlementKey: string,
  delta = 1,
): Promise<QuotaState> {
  const [current, limits] = await Promise.all([
    getCurrentTotal(admin, tenantId, entitlementKey),
    loadLimits(admin, tenantId, entitlementKey),
  ]);

  const next = current + delta;
  const planLimit = limits.planLimit;
  let violation;
  try {
    violation = quotaViolation({
      entitlementKey,
      current,
      delta,
      planLimit,
      hardLimit: hardLimitFromConfig(limits.cfg),
    });
  } catch (e) {
    if (e instanceof QuotaConfigError) throw new UsageError(e.message, 'INTERNAL');
    throw e;
  }
  if (violation) throw new UsageError(violation.message, 'QUOTA_EXCEEDED', violation.details);

  return { current, next, planLimit, cfg: limits.cfg };
}

export async function consumeUsage(
  admin: SupabaseClient,
  tenantId: string,
  entitlementKey: string,
  delta = 1,
  metadata: Record<string, unknown> = {},
): Promise<UsageSnapshot> {
  const { next, planLimit, cfg } = await assertWithinQuota(admin, tenantId, entitlementKey, delta);
  const hard = cfg?.hard_limit ?? null;

  // Insert event — trigger keeps usage_totals in sync.
  const { error: insertErr } = await admin.from('usage_events').insert({
    tenant_id: tenantId,
    entitlement_key: entitlementKey,
    delta,
    metadata,
  });
  if (insertErr) throw new UsageError(insertErr.message, 'INTERNAL');

  const soft = cfg?.soft_limit ?? null;
  return {
    total: next,
    hardLimit: hard ?? planLimit ?? null,
    softLimit: soft,
    billingMode: cfg?.billing_mode ?? 'included',
    warning: soft !== null && next >= soft,
  };
}
