// Kontingent-Reservierung des ai-gateway (M1 CP-01, Entscheidung D2) — ohne
// Deno-/jsr-Importe, damit vitest sie direkt prüfen kann. index.ts
// verdrahtet sie mit getPdpAdmin() (service_role).
//
// Ablauf (Migration 20261205120000_ai_quota_reservations.sql):
//   checkQuota   → RPC ai_quota_reserve  VOR Evidence-Reservierung und Provider
//                  (Aufrufe +1, Tokens = geschätzte Eingabe + geklemmtes
//                  max_tokens; atomar je Mandant+Metrik per
//                  pg_advisory_xact_lock, idempotent je Request-ID)
//   settleQuota  → RPC ai_quota_settle   nach Erfolg (tatsächlicher Verbrauch
//                  → usage_events, genau einmal)
//   releaseQuota → RPC ai_quota_release  bei Fehler/Abbruch (keine Buchung)
//
// Ergebnis der Reservierung:
//   allow                         → { ok: true }
//   deny                          → 402 QUOTA_EXCEEDED (kein Provider)
//   existing (Request-ID belegt)  → 409 DUPLICATE_REQUEST_ID (kein Provider;
//                                   die vorhandene Reservierung bleibt unberührt)
//   jeder andere Fall (DB-Fehler, unbekannte Antwort, fehlender Admin-
//   Client, ungültige Eingabe)    → wirft → Handler 503
//                                   QUOTA_CHECK_UNAVAILABLE (fail-closed)
//
// Regel wie _shared/quotaRule.ts (D1 = A): fehlender Plan-Schlüssel (z. B.
// starter, free_audit, governance_launch) → keine Planprüfung, eine globale
// hard_limit (usage_limits_config) greift trotzdem; -1 unbegrenzt; 0 kein
// Kontingent; ungültige Werte → DB-Exception → 503.
//
// Bewusst so entschieden (D1=A, 05.12.2026, PR #2523): keine neuen Limits
// ableiten. Bekannte Grenze: Pläne ohne Schlüssel haben im Gateway damit
// kein Plan-KI-Kontingent, nur die globale hard_limit.
//
// Grenzen: Die Token-Reservierung ist eine Schätzung (settle bucht den echten
// Verbrauch, auch über der Reservierung). Meldet der Provider keine Tokens,
// wird 0 gebucht (keine erfundene Zahl). Eine Reservierung, deren settle
// scheitert, zählt bis zu ihrer Ablaufzeit weiter und wird danach ohne
// Buchung als `expired` geführt.
//
// Der Not-Aus je Mandant (M1 CP-02, _shared/agentKillSwitch.ts) greift im
// Handler VOR checkQuota — ein gesperrter Mandant legt keine Reservierung an.

import type { QuotaCheck, QuotaDecision, QuotaRelease, QuotaSettlement } from './handler.ts';

export const GATEWAY_QUOTA_KEYS = ['limit.ai_calls_monthly', 'limit.ai_tokens_monthly'] as const;

/**
 * Ablaufzeit einer Reservierung. Deutlich über MAX_TIMEOUT_MS (90 s,
 * _shared/aiGateway/access.ts) und üblichen Stream-Laufzeiten; danach zählt
 * eine nicht abgerechnete Reservierung nicht mehr.
 */
export const RESERVATION_TTL_SECONDS = 900;

/** usage_events.delta ist INTEGER — größere Werte sind ein Eingabefehler. */
const INT32_MAX = 2_147_483_647;

export const QUOTA_EXCEEDED_MESSAGE =
  'Anfrage abgelehnt: Das KI-Kontingent des Arbeitsbereichs ist für diesen Monat aufgebraucht.';
export const DUPLICATE_REQUEST_MESSAGE =
  'Anfrage abgelehnt: Diese Request-ID wurde bereits verwendet.';

export interface RpcAdmin {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

export interface GatewayQuotaReservationDeps<A extends RpcAdmin> {
  getAdmin: () => Promise<A | null>;
}

export interface GatewayQuotaReservation {
  checkQuota: (q: QuotaCheck) => Promise<QuotaDecision>;
  settleQuota: (s: QuotaSettlement) => Promise<void>;
  releaseQuota: (r: QuotaRelease) => Promise<void>;
}

const isAmount = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= INT32_MAX;

const isRequestId = (v: unknown): v is string =>
  typeof v === 'string' && v.length >= 1 && v.length <= 200;

function num(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return undefined;
}

export function createGatewayQuotaReservation<A extends RpcAdmin>(
  deps: GatewayQuotaReservationDeps<A>,
): GatewayQuotaReservation {
  async function rpcRow(fn: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const admin = await deps.getAdmin();
    if (!admin) throw new Error('quota admin client not configured');
    const { data, error } = await admin.rpc(fn, args);
    if (error) throw new Error(`${fn} failed: ${error.message}`);
    const row = Array.isArray(data) ? data[0] : data;
    if (!row || typeof row !== 'object') throw new Error(`${fn} returned no row`);
    return row as Record<string, unknown>;
  }

  function meta(s: Pick<QuotaSettlement, 'route' | 'feature' | 'path' | 'userId' | 'internalCaller'>): Record<string, unknown> {
    return {
      source: 'ai-gateway',
      route: s.route,
      feature: s.feature,
      path: s.path,
      ...(s.userId ? { user_id: s.userId } : {}),
      ...(s.internalCaller ? { internal_caller: s.internalCaller } : {}),
    };
  }

  return {
    async checkQuota(q) {
      if (!q.tenantId) throw new Error('quota check without tenant');
      if (!isRequestId(q.requestId)) throw new Error('quota check without valid request id');
      if (!isAmount(q.calls) || !isAmount(q.tokens) || (q.calls === 0 && q.tokens === 0)) {
        throw new Error('quota check with invalid amounts');
      }
      const row = await rpcRow('ai_quota_reserve', {
        p_tenant_id: q.tenantId,
        p_request_id: q.requestId,
        p_calls: q.calls,
        p_tokens: q.tokens,
        p_ttl_seconds: RESERVATION_TTL_SECONDS,
        p_metadata: meta(q),
      });
      switch (row.decision) {
        case 'allow':
          return { ok: true };
        case 'deny':
          return {
            ok: false,
            status: 402,
            code: 'QUOTA_EXCEEDED',
            message: QUOTA_EXCEEDED_MESSAGE,
            details: {
              entitlementKey: row.metric,
              current: num(row.current_total),
              reserved: num(row.open_reserved),
              requested: num(row.requested),
              limit: num(row.limit_value),
              source: row.limit_source,
            },
          };
        case 'existing':
          return { ok: false, status: 409, code: 'DUPLICATE_REQUEST_ID', message: DUPLICATE_REQUEST_MESSAGE };
        default:
          // Unbekannte Antwort ist ein Fehler, nie eine Freigabe.
          throw new Error(`ai_quota_reserve returned unexpected decision: ${String(row.decision).slice(0, 40)}`);
      }
    },

    async settleQuota(s) {
      if (!s.tenantId || !isRequestId(s.requestId)) throw new Error('quota settle without tenant or request id');
      if (!isAmount(s.calls) || !isAmount(s.tokens)) throw new Error('quota settle with invalid amounts');
      const row = await rpcRow('ai_quota_settle', {
        p_tenant_id: s.tenantId,
        p_request_id: s.requestId,
        p_calls: s.calls,
        p_tokens: s.tokens,
        p_metadata: meta(s),
      });
      // 'already_settled' = Wiederholung, keine Doppelbuchung. Alles andere
      // ('released', 'not_found') ist eine Unstimmigkeit → Alarm im Handler.
      if (row.decision !== 'settled' && row.decision !== 'already_settled') {
        throw new Error(`ai_quota_settle: ${String(row.decision).slice(0, 40)}`);
      }
    },

    async releaseQuota(r) {
      if (!r.tenantId || !isRequestId(r.requestId)) throw new Error('quota release without tenant or request id');
      const row = await rpcRow('ai_quota_release', {
        p_tenant_id: r.tenantId,
        p_request_id: r.requestId,
        p_reason: String(r.reason ?? '').slice(0, 200),
      });
      if (row.decision !== 'released' && row.decision !== 'already_released') {
        throw new Error(`ai_quota_release: ${String(row.decision).slice(0, 40)}`);
      }
    },
  };
}
