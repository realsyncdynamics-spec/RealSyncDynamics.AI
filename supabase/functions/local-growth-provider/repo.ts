// local-growth-provider — Datenzugriff. Nur hier wird supabase-js berührt;
// handler.ts kennt ausschließlich die Interfaces `LgAuth` und `LgRepo`.
// Ohne Deno-/jsr-Importe, damit vitest das Modul direkt prüfen kann.

import type { KillSwitchState } from '../_shared/agentKillSwitch.ts';
import { readAgentKillSwitch } from '../_shared/agentKillSwitch.ts';

export type LgOperation = 'keywords' | 'serp';

export interface Membership {
  tenant_id: string;
  role: string;
}

export interface ReserveInput {
  tenantId: string;
  provider: string;
  operation: LgOperation;
  endpoint: string;
  requestHash: string;
  reservedUsd: number;
  runLimitUsd: number;
  monthLimitUsd: number;
  requestedBy: string;
  minIntervalMs: number;
  staleAfterSeconds: number;
}

export type ReserveOutcome =
  | { outcome: 'reserved'; runId: string; monthSpentUsd: number }
  | { outcome: 'duplicate'; runId: string; existingStatus: 'reserved' | 'succeeded'; monthSpentUsd: number }
  | { outcome: 'budget_exceeded_run' | 'budget_exceeded_month' | 'rate_limited'; monthSpentUsd: number };

/** Zeile für lg_keyword_metrics. NULL = unbekannt, nie 0. */
export interface KeywordRow {
  keyword: string;
  location_code: number | null;
  location_name: string | null;
  language: 'de';
  search_volume: number | null;
  cpc_usd: number | null;
  low_top_of_page_bid_usd: number | null;
  high_top_of_page_bid_usd: number | null;
  competition: 'HIGH' | 'MEDIUM' | 'LOW' | null;
  competition_index: number | null;
  monthly_searches: ReadonlyArray<{ year: number; month: number; search_volume: number | null }> | null;
  source: string;
  collected_at: string;
}

/** Zeile für lg_serp_snapshots. */
export interface SerpRow {
  keyword: string;
  location_code: number | null;
  location_name: string | null;
  language: 'de';
  device: 'desktop' | 'mobile';
  depth: number;
  items: ReadonlyArray<Record<string, unknown>>;
  check_url: string | null;
  source: string;
  collected_at: string;
}

export interface FinishInput {
  runId: string;
  tenantId: string;
  status: 'succeeded' | 'failed';
  costUsd: number;
  costBasis: 'response' | 'reservation_fallback' | 'not_sent';
  errorCode: string | null;
  keywords: readonly KeywordRow[];
  serp: readonly SerpRow[];
}

export interface StoredResults {
  keywords: KeywordRow[];
  serp: SerpRow[];
}

export interface LgAuth {
  /** Nutzer aus dem JWT (auth.getUser). null = ungültig/abgelaufen. */
  getUserId(authHeader: string): Promise<string | null>;
  /** is_platform_operator() mit dem Nutzer-JWT. Wirft bei Fehler. */
  isPlatformOperator(authHeader: string): Promise<boolean>;
}

export interface LgRepo {
  /** Mitgliedschaften des verifizierten Nutzers. Wirft bei Fehler. */
  listMemberships(userId: string): Promise<Membership[]>;
  /** Not-Aus frisch je Aufruf (agent_configuration.enabled). Wirft bei Fehler. */
  readKillSwitch(tenantId: string): Promise<KillSwitchState>;
  /** public.lg_reserve_provider_run. Wirft bei Fehler. */
  reserve(input: ReserveInput): Promise<ReserveOutcome>;
  /** public.lg_finish_provider_run. false = Lauf nicht offen. Wirft bei Fehler. */
  finish(input: FinishInput): Promise<boolean>;
  /** Gespeicherte Ergebnisse eines erfolgreichen Laufs (Idempotenz). Wirft bei Fehler. */
  loadResults(tenantId: string, runId: string): Promise<StoredResults>;
}

// deno-lint-ignore no-explicit-any
type Db = any;

const KEYWORD_COLUMNS =
  'keyword, location_code, location_name, language, search_volume, cpc_usd, low_top_of_page_bid_usd, high_top_of_page_bid_usd, competition, competition_index, monthly_searches, source, collected_at';
const SERP_COLUMNS = 'keyword, location_code, location_name, language, device, depth, items, check_url, source, collected_at';

/** numeric kommt aus PostgREST als Zahl oder Text; null/leer ist kein Wert (nie 0). */
const num = (v: unknown): number =>
  typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : Number.NaN;

/** Bildet eine RPC-Zeile auf das Ergebnis ab (fail-closed: Unbekanntes → wirft). */
export function mapReserveRow(row: unknown): ReserveOutcome {
  if (!row || typeof row !== 'object') throw new Error('lg_reserve_provider_run: leere Antwort');
  const r = row as Record<string, unknown>;
  const monthSpentUsd = num(r.month_spent_usd);
  if (!Number.isFinite(monthSpentUsd) || monthSpentUsd < 0) throw new Error('lg_reserve_provider_run: Monatsverbrauch ungültig');
  switch (r.outcome) {
    case 'reserved':
      if (typeof r.run_id !== 'string') throw new Error('lg_reserve_provider_run: run_id fehlt');
      return { outcome: 'reserved', runId: r.run_id, monthSpentUsd };
    case 'duplicate':
      if (typeof r.run_id !== 'string' || (r.existing_status !== 'reserved' && r.existing_status !== 'succeeded')) {
        throw new Error('lg_reserve_provider_run: Duplikat ohne Lauf');
      }
      return { outcome: 'duplicate', runId: r.run_id, existingStatus: r.existing_status, monthSpentUsd };
    case 'budget_exceeded_run':
    case 'budget_exceeded_month':
    case 'rate_limited':
      return { outcome: r.outcome, monthSpentUsd };
    default:
      throw new Error('lg_reserve_provider_run: unbekanntes Ergebnis');
  }
}

export function createLgRepo(admin: Db): LgRepo {
  return {
    async listMemberships(userId) {
      const { data, error } = await admin.from('memberships').select('tenant_id, role').eq('user_id', userId);
      if (error) throw new Error('memberships read failed');
      if (!Array.isArray(data)) throw new Error('memberships read returned invalid data');
      return data.filter((m: unknown): m is Membership =>
        !!m && typeof (m as Membership).tenant_id === 'string' && typeof (m as Membership).role === 'string');
    },
    readKillSwitch(tenantId) {
      return readAgentKillSwitch(admin, tenantId);
    },
    async reserve(i) {
      const { data, error } = await admin.rpc('lg_reserve_provider_run', {
        p_tenant_id: i.tenantId,
        p_provider: i.provider,
        p_operation: i.operation,
        p_endpoint: i.endpoint,
        p_request_hash: i.requestHash,
        p_reserved_usd: i.reservedUsd,
        p_run_limit_usd: i.runLimitUsd,
        p_month_limit_usd: i.monthLimitUsd,
        p_requested_by: i.requestedBy,
        p_min_interval_ms: i.minIntervalMs,
        p_stale_after_seconds: i.staleAfterSeconds,
      });
      if (error) throw new Error('lg_reserve_provider_run failed');
      return mapReserveRow(Array.isArray(data) ? data[0] : data);
    },
    async finish(i) {
      const { data, error } = await admin.rpc('lg_finish_provider_run', {
        p_run_id: i.runId,
        p_tenant_id: i.tenantId,
        p_status: i.status,
        p_cost_usd: i.costUsd,
        p_cost_basis: i.costBasis,
        p_error_code: i.errorCode,
        p_keywords: i.keywords,
        p_serp: i.serp,
      });
      if (error) throw new Error('lg_finish_provider_run failed');
      return data === true;
    },
    async loadResults(tenantId, runId) {
      const [k, s] = await Promise.all([
        admin.from('lg_keyword_metrics').select(KEYWORD_COLUMNS).eq('tenant_id', tenantId).eq('run_id', runId),
        admin.from('lg_serp_snapshots').select(SERP_COLUMNS).eq('tenant_id', tenantId).eq('run_id', runId),
      ]);
      if (k.error || s.error) throw new Error('lg results read failed');
      return { keywords: (k.data ?? []) as KeywordRow[], serp: (s.data ?? []) as SerpRow[] };
    },
  };
}

export function createLgAuth(makeUserClient: (authHeader: string) => Db): LgAuth {
  return {
    async getUserId(authHeader) {
      const { data, error } = await makeUserClient(authHeader).auth.getUser();
      if (error || !data?.user?.id) return null;
      return data.user.id as string;
    },
    async isPlatformOperator(authHeader) {
      const { data, error } = await makeUserClient(authHeader).rpc('is_platform_operator');
      if (error) throw new Error('is_platform_operator failed');
      return data === true;
    },
  };
}
