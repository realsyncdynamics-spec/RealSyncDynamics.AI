// Vorab-Kontingentprüfung des ai-gateway (M1 CP-01) — ohne Deno-/jsr-
// Importe, damit vitest sie direkt prüfen kann. index.ts verdrahtet sie mit
// getPdpAdmin() und assertWithinQuota() aus _shared/usage.ts.
//
// Geprüft wird VOR Evidence-Reservierung und Provider-Aufruf:
//   limit.ai_calls_monthly  — dieser Aufruf (+1) muss hineinpassen
//   limit.ai_tokens_monthly — der gebuchte Stand darf das Limit noch nicht
//                             erreicht haben (+1; die echte Tokenzahl kennt
//                             erst der Provider)
//
// Ergebnis:
//   beide passen                       → { ok: true }
//   QUOTA_EXCEEDED                     → 402 QUOTA_EXCEEDED (kein Provider)
//   jeder andere Fehler (DB, Konfig,
//   fehlender Admin-Client)            → wirft → Handler 503
//                                        QUOTA_CHECK_UNAVAILABLE (fail-closed)
//
// KEINE harte Budgetgarantie: Prüfung und Buchung (recordUsage nach dem
// Provider) sind getrennt und nicht atomar, es gibt weder Reservierung noch
// Idempotenzschlüssel. Parallele Aufrufe können alle die Prüfung bestehen,
// und ein einzelner Aufruf kann das Token-Limit um seinen eigenen Verbrauch
// (≤ geklemmtes max_tokens + Eingabe) überschreiten. Atomare Reservierung
// braucht eine Migration (Entscheidung D2 in PR #2523).
//
// Fehlender Schlüssel im Plan (z. B. starter, free_audit, governance_launch
// in PLAN_ENTITLEMENTS): keine Plan-Prüfung, nur eine globale hard_limit
// greift. Bewusst so entschieden (D1=A, 05.12.2026, PR #2523): keine neuen
// Limits ableiten. Bekannte Grenze: diese Pläne haben im Gateway damit kein
// KI-Kontingent. Siehe _shared/quotaRule.ts.

import type { QuotaCheck, QuotaDecision } from './handler.ts';

export const GATEWAY_QUOTA_KEYS = ['limit.ai_calls_monthly', 'limit.ai_tokens_monthly'] as const;

export interface GatewayQuotaDeps<A> {
  getAdmin: () => Promise<A | null>;
  /** Wirft bei Überschreitung bzw. bei DB-/Konfigurationsfehlern. */
  assertWithinQuota: (admin: A, tenantId: string, entitlementKey: string, delta: number) => Promise<unknown>;
  /** true nur für eine echte Überschreitung (UsageError QUOTA_EXCEEDED). */
  isQuotaExceeded: (e: unknown) => e is { details?: Record<string, unknown> };
}

export const QUOTA_EXCEEDED_MESSAGE =
  'Anfrage abgelehnt: Das KI-Kontingent des Arbeitsbereichs ist für diesen Monat aufgebraucht.';

export function createGatewayQuotaCheck<A>(deps: GatewayQuotaDeps<A>): (q: QuotaCheck) => Promise<QuotaDecision> {
  return async (q) => {
    if (!q.tenantId) throw new Error('quota check without tenant');
    const admin = await deps.getAdmin();
    if (!admin) throw new Error('quota admin client not configured');
    try {
      for (const key of GATEWAY_QUOTA_KEYS) {
        await deps.assertWithinQuota(admin, q.tenantId, key, 1);
      }
      return { ok: true };
    } catch (e) {
      if (deps.isQuotaExceeded(e)) {
        return {
          ok: false,
          status: 402,
          code: 'QUOTA_EXCEEDED',
          message: QUOTA_EXCEEDED_MESSAGE,
          ...(e.details ? { details: e.details } : {}),
        };
      }
      throw e;
    }
  };
}
