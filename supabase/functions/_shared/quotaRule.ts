// Reine Kontingentregel ohne `jsr:`-/Deno-Importe, damit vitest und der
// Frontend-Typecheck sie direkt prüfen können (test/edge/ai-gateway-quota.test.ts).
// Genutzt von _shared/usage.ts (assertWithinQuota / consumeUsage).
//
// Regel (unverändert aus consumeUsage übernommen):
//   - Plan-Limit aus tenant_entitlements: -1 = unbegrenzt, fehlender Eintrag
//     (null) = kein Kontingent, sonst muss current + delta <= Limit sein.
//   - Globale hard_limit aus usage_limits_config, orthogonal zum Plan.
//   - delta <= 0 wird nie gesperrt (Gutschriften/Korrekturen).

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

export function quotaViolation(args: {
  entitlementKey: string;
  current: number;
  delta: number;
  planLimit: number | null;
  hardLimit: number | null;
}): QuotaViolation | null {
  const { entitlementKey, current, delta, planLimit, hardLimit } = args;
  const next = current + delta;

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
