// Reine Kontingentregel ohne `jsr:`-/Deno-Importe, damit vitest und der
// Frontend-Typecheck sie direkt prüfen können (test/edge/ai-gateway-quota.test.ts).
// Genutzt von _shared/usage.ts (assertWithinQuota / consumeUsage).
//
// ── Semantik der Werte (Ist-Verhalten von consumeUsage, unverändert) ──────
//
//   Plan-Limit = Wert des Schlüssels in tenant_entitlements(p_tenant_id)
//
//   Schlüssel fehlt   → `null` → keine Plan-Prüfung (bewusst, D1=A,
//                       05.12.2026). Der Plan begrenzt diesen Schlüssel
//                       nicht; nur eine globale hard_limit greift.
//                       ACHTUNG: Das ist NICHT „kein Kontingent = gesperrt".
//                       Andere Verträge im Repo lesen einen fehlenden
//                       Schlüssel als „nicht gewährt" (fail-closed):
//                       _shared/entitlements.ts requireQuota(), bots_quota()
//                       in 20260920130000_bots_quota_enforcement.sql,
//                       planGrants() in shared/pricing.ts.
//                       Entscheidung D1 (PR #2523, 05.12.2026): Variante A —
//                       für limit.ai_* bleibt „fehlt = keine Plan-Prüfung".
//                       Begründung: keine neuen Preise oder Limits ableiten;
//                       „fehlt = gesperrt" würde Starter sofort sperren.
//                       Bekannte Grenze: free_audit, starter und
//                       governance_launch haben damit im Gateway kein
//                       KI-Kontingent (nur globale hard_limit).
//   -1                → unbegrenzt (keine Planprüfung)
//   0                 → kein Kontingent: jede Buchung mit delta > 0 wird
//                       abgelehnt
//   n > 0             → current + delta <= n
//   anderer Wert      → Konfigurationsfehler (QuotaConfigError), fail-closed
//                       (z. B. -5, 1.5, NaN, Text, doppelter Schlüssel)
//
//   Globale hard_limit (usage_limits_config) — orthogonal zum Plan:
//   NULL / keine Zeile → keine globale Grenze; n >= 0 → current + delta <= n;
//   anderer Wert → QuotaConfigError.
//
//   delta <= 0 wird nie gesperrt (Gutschriften/Korrekturen).
//
// Diese Regel ist eine VORAB-PRÜFUNG gegen den gebuchten Stand. Sie
// reserviert nichts: Prüfung und Buchung sind getrennte Schritte, parallele
// Aufrufe können ein Kontingent überschreiten. Keine harte Budgetgarantie.

export interface QuotaViolation {
  message: string;
  details: {
    entitlementKey: string;
    current: number;
    requested: number;
    limit: number;
    source: 'plan' | 'global';
  };
}

/** Kontingentdaten sind unbrauchbar (Resolver-/Konfigurationsfehler). Fail-closed. */
export class QuotaConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'QuotaConfigError';
  }
}

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

/**
 * Plan-Limit eines Schlüssels aus der Antwort von tenant_entitlements().
 * `null` = Schlüssel fehlt (keine Planprüfung, siehe Kopf). Wirft
 * QuotaConfigError bei unbrauchbarer Antwort.
 */
export function planLimitFromResolver(rows: unknown, entitlementKey: string): number | null {
  if (!Array.isArray(rows)) {
    throw new QuotaConfigError('tenant_entitlements returned no row set');
  }
  const matches = rows.filter(
    (r): r is { key: string; value: unknown } => !!r && typeof r === 'object' && (r as { key?: unknown }).key === entitlementKey,
  );
  if (matches.length === 0) return null;
  if (matches.length > 1) {
    throw new QuotaConfigError(`tenant_entitlements returned ${matches.length} rows for ${entitlementKey}`);
  }
  const value = matches[0].value;
  if (!isInt(value) || value < -1) {
    throw new QuotaConfigError(`invalid plan limit for ${entitlementKey}`);
  }
  return value;
}

/** Globale hard_limit aus einer usage_limits_config-Zeile (oder null). */
export function hardLimitFromConfig(row: unknown): number | null {
  if (row === null || row === undefined) return null;
  if (typeof row !== 'object') throw new QuotaConfigError('invalid usage_limits_config row');
  const hard = (row as { hard_limit?: unknown }).hard_limit;
  if (hard === null || hard === undefined) return null;
  if (!isInt(hard) || hard < 0) throw new QuotaConfigError('invalid usage_limits_config.hard_limit');
  return hard;
}

export function quotaViolation(args: {
  entitlementKey: string;
  current: number;
  delta: number;
  planLimit: number | null;
  hardLimit: number | null;
}): QuotaViolation | null {
  const { entitlementKey, current, delta, planLimit, hardLimit } = args;

  // Fail-closed: unbrauchbare Zahlen dürfen nie als „passt" durchrutschen
  // (NaN-Vergleiche sind immer false).
  if (!Number.isFinite(current) || current < 0) throw new QuotaConfigError(`invalid usage total for ${entitlementKey}`);
  if (!Number.isFinite(delta)) throw new QuotaConfigError(`invalid usage delta for ${entitlementKey}`);
  if (planLimit !== null && (!isInt(planLimit) || planLimit < -1)) {
    throw new QuotaConfigError(`invalid plan limit for ${entitlementKey}`);
  }
  if (hardLimit !== null && (!isInt(hardLimit) || hardLimit < 0)) {
    throw new QuotaConfigError(`invalid global hard limit for ${entitlementKey}`);
  }

  const next = current + delta;

  // planLimit null (Schlüssel fehlt, bewusst D1=A) und -1 (unbegrenzt):
  // keine Plan-Prüfung.
  if (planLimit !== null && planLimit !== -1 && delta > 0 && next > planLimit) {
    return {
      message: `quota ${entitlementKey} exceeded for plan (${next} / ${planLimit})`,
      details: { entitlementKey, current, requested: delta, limit: planLimit, source: 'plan' },
    };
  }

  if (hardLimit !== null && delta > 0 && next > hardLimit) {
    return {
      message: `quota ${entitlementKey} exceeded global cap (${next} / ${hardLimit})`,
      details: { entitlementKey, current, requested: delta, limit: hardLimit, source: 'global' },
    };
  }

  return null;
}
