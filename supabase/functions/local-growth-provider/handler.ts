// local-growth-provider — Handler-Logik (S-3 Local Growth Engine).
// Ohne Deno-/jsr-Importe: vitest prüft diese Datei direkt
// (test/edge/local-growth-provider.test.ts). Deno-Anbindung in index.ts.
//
// Ablauf (jeder Fehlerpfad lehnt ab, bevor der Provider aufgerufen wird):
//   1. JWT → Nutzer (auth.getUser). Fehlt/ungültig → 401.
//   2. Plattform-Rolle is_platform_operator() mit dem Nutzer-JWT (ADR 0011 D5),
//      Fehler → 503, nein → 403. Grund: ein DataForSEO-Konto, ein Budget —
//      nur Operatoren dürfen kostenpflichtige Abfragen auslösen.
//   2b. MFA: `aal`-Claim des (von der Plattform verifizierten) JWT muss `aal2`
//      sein — gleicher Helfer wie ai-os-control (decodeAalFromJwt). aal1 oder
//      fehlender Claim → 403 mfa_required, vor Reservierung und Aufruf.
//   3. Mandant serverseitig aus memberships (owner/admin). Ein `tenant_id` im
//      Body wird nie gelesen. Mehrere Mandanten → Header `x-tenant-id`, der nur
//      gilt, wenn er einer dieser Mitgliedschaften entspricht.
//   4. Not-Aus des Mandanten (agent_configuration.enabled), frisch, fail-closed —
//      und ein zweites Mal direkt nach der Reservierung, vor dem Provider-Aufruf.
//   5. Body-Validierung (Keywords/Standort/Gerät/depth).
//   6. Zugangsdaten und Budget aus der Function-Konfiguration; fehlt etwas →
//      blocked_missing_credentials / blocked_missing_budget, kein Aufruf.
//   7. Reservierung in lg_provider_runs (Monatssumme, Laufbudget, Idempotenz,
//      Mindestabstand) — atomar in der DB. Nur `reserved` darf aufrufen.
//   8. Ein Provider-Request über den S-2-Adapter (ohne Retry: jeder Versuch
//      kostet), danach Abrechnung + Ergebnisse atomar (lg_finish_provider_run).
// Zugangsdaten erscheinen nie in Logs oder Antworten.

import { buildCorsHeaders, handleOptions, jsonResponse } from '../_shared/gateway.ts';
import { decideKillSwitch } from '../_shared/agentKillSwitch.ts';
import { readCappedText } from '../_shared/readCappedBody.ts';
import { decodeAalFromJwt } from '../_shared/requireAal2.ts';
import {
  DATAFORSEO_DEFAULT_PRICES,
  DATAFORSEO_ENDPOINTS,
  DATAFORSEO_PROVIDER_ID,
  DataForSeoAdapter,
  KEYWORD_LIMITS,
  SERP_LIMITS,
  estimateKeywordCostUsd,
  estimateSerpCostUsd,
  hasSearchOperator,
  validateKeyword,
} from '../../../src/lib/local-growth/providers/dataforseo.ts';
import type { HttpTransport } from '../../../src/lib/local-growth/providers/transport.ts';
import type {
  KeywordData,
  ProviderCostEvent,
  ProviderFailure,
  ProviderLocation,
  SerpSnapshot,
} from '../../../src/lib/local-growth/providers/types.ts';
import type { Metric } from '../../../src/lib/local-growth/types.ts';
import { KEYWORD_SOURCE } from '../../../src/lib/local-growth/providers/dataforseo-schema.ts';
import type { FinishInput, KeywordRow, LgAuth, LgOperation, LgRepo, Membership, ReserveOutcome, SerpRow } from './repo.ts';

export const LG_CORS = buildCorsHeaders('POST, OPTIONS', ['x-tenant-id']);
export const MAX_BODY_BYTES = 64 * 1024;
/** Mindestabstand zwischen Provider-Requests über alle Instanzen (12/min Live-Limit). */
export const MIN_INTERVAL_MS = 5_000;
/** Offene Reservierungen gelten danach als abgebrochen (Kosten bleiben gebucht). */
export const STALE_AFTER_SECONDS = 600;
const PROVIDER_TIMEOUT_MS = 60_000;
const OWNER_ROLES = new Set(['owner', 'admin']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Nur diese Namen liest die Function aus ihrer Konfiguration. */
export const LG_ENV_KEYS = ['DATAFORSEO_LOGIN', 'DATAFORSEO_PASSWORD', 'LG_BUDGET_RUN_USD', 'LG_BUDGET_MONTH_USD'] as const;
export type LgEnv = Partial<Record<(typeof LG_ENV_KEYS)[number], string>>;

export interface LgDeps {
  auth: LgAuth;
  repo: LgRepo;
  env: LgEnv;
  transport: HttpTransport;
  sha256Hex: (input: string) => Promise<string>;
  now?: () => Date;
  log?: (line: Record<string, unknown>) => void;
}

type ValidRequest =
  | { op: 'keywords'; keywords: string[]; location: ProviderLocation }
  | { op: 'serp'; keyword: string; location: ProviderLocation; device: 'desktop' | 'mobile'; depth: number };

const reply = (body: Record<string, unknown>, status: number) => jsonResponse(body, status, LG_CORS);
const roundUsd = (n: number) => Math.round(n * 1e6) / 1e6;

// ---------------------------------------------------------------- Validierung

function parseLocation(v: unknown, issues: string[]): ProviderLocation | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) {
    issues.push('location: Objekt mit code ODER name erwartet');
    return null;
  }
  const l = v as Record<string, unknown>;
  const hasCode = l.code !== undefined;
  const hasName = l.name !== undefined;
  if (hasCode === hasName) {
    issues.push('location: genau eines von code oder name angeben');
    return null;
  }
  if (hasCode) {
    if (typeof l.code !== 'number' || !Number.isInteger(l.code) || l.code <= 0 || l.code > 2_147_483_647) {
      issues.push('location.code: positive Ganzzahl erwartet');
      return null;
    }
    return { kind: 'code', code: l.code };
  }
  if (typeof l.name !== 'string' || !l.name.trim() || l.name.length > 200) {
    issues.push('location.name: 1–200 Zeichen erwartet');
    return null;
  }
  return { kind: 'name', name: l.name.trim() };
}

/** Validiert den Body. Ein `tenant_id` im Body wird bewusst nicht gelesen. */
export function validateBody(body: unknown): { ok: true; req: ValidRequest } | { ok: false; issues: string[] } {
  const issues: string[] = [];
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, issues: ['Body: JSON-Objekt erwartet'] };
  const b = body as Record<string, unknown>;
  if (b.language !== undefined && b.language !== 'de') issues.push('language: nur "de" unterstützt');
  const location = parseLocation(b.location, issues);

  if (b.op === 'keywords') {
    if (!Array.isArray(b.keywords) || b.keywords.length < 1 || b.keywords.length > KEYWORD_LIMITS.maxPerTask) {
      issues.push(`keywords: 1–${KEYWORD_LIMITS.maxPerTask} Einträge erwartet`);
      return { ok: false, issues };
    }
    const seen = new Set<string>();
    const keywords: string[] = [];
    b.keywords.forEach((k, i) => {
      if (typeof k !== 'string') {
        issues.push(`keywords[${i}]: Text erwartet`);
        return;
      }
      const kw = k.trim();
      issues.push(...validateKeyword(kw, `keywords[${i}]`));
      const key = kw.toLocaleLowerCase('de-DE');
      if (seen.has(key)) issues.push(`keywords[${i}]: doppelt`);
      seen.add(key);
      keywords.push(kw);
    });
    if (issues.length || !location) return { ok: false, issues };
    return { ok: true, req: { op: 'keywords', keywords, location } };
  }

  if (b.op === 'serp') {
    const keyword = typeof b.keyword === 'string' ? b.keyword.trim() : '';
    issues.push(...validateKeyword(keyword, 'keyword', SERP_LIMITS.maxKeywordChars, null));
    if (keyword && hasSearchOperator(keyword)) issues.push('keyword: Suchoperatoren/Anführungszeichen nicht zulässig');
    if (b.device !== 'desktop' && b.device !== 'mobile') issues.push('device: desktop oder mobile');
    const depth = b.depth === undefined ? SERP_LIMITS.defaultDepth : b.depth;
    if (typeof depth !== 'number' || !Number.isInteger(depth) || depth < 1 || depth > SERP_LIMITS.maxDepth) {
      issues.push(`depth: Ganzzahl 1–${SERP_LIMITS.maxDepth}`);
    }
    if (issues.length || !location) return { ok: false, issues };
    return { ok: true, req: { op: 'serp', keyword, location, device: b.device as 'desktop' | 'mobile', depth: depth as number } };
  }

  issues.push('op: "keywords" oder "serp" erwartet');
  return { ok: false, issues };
}

// ---------------------------------------------------------------- Konfiguration

function missingCredentials(env: LgEnv): string[] {
  const missing: string[] = [];
  if (!env.DATAFORSEO_LOGIN?.trim()) missing.push('DATAFORSEO_LOGIN');
  if (!env.DATAFORSEO_PASSWORD?.trim()) missing.push('DATAFORSEO_PASSWORD');
  return missing;
}

/** Budget nur aus der Function-Konfiguration; fehlt oder ungültig → null. */
export function parseBudget(env: LgEnv): { runUsd: number; monthUsd: number } | null {
  const parse = (raw: string | undefined) => {
    if (raw === undefined || !raw.trim()) return null;
    const n = Number(raw.trim());
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const runUsd = parse(env.LG_BUDGET_RUN_USD);
  const monthUsd = parse(env.LG_BUDGET_MONTH_USD);
  return runUsd !== null && monthUsd !== null ? { runUsd, monthUsd } : null;
}

// ---------------------------------------------------------------- Mapping (NULL statt 0)

const val = <T>(m: Metric<T>): T | null => (m.state === 'known' ? m.value : null);
const locCols = (l: ProviderLocation) =>
  l.kind === 'code' ? { location_code: l.code, location_name: null } : { location_code: null, location_name: l.name };

export function keywordRow(d: KeywordData, collectedAt: string, source: string): KeywordRow {
  const trend = val(d.monthlyTrend);
  return {
    keyword: d.keyword,
    ...locCols(d.location),
    language: d.languageCode,
    search_volume: val(d.searchVolume),
    cpc_usd: val(d.cpcUsd),
    low_top_of_page_bid_usd: val(d.lowTopOfPageBidUsd),
    high_top_of_page_bid_usd: val(d.highTopOfPageBidUsd),
    competition: val(d.adCompetitionLevel),
    competition_index: val(d.adCompetition),
    monthly_searches: trend ? trend.map((m) => ({ year: m.year, month: m.month, search_volume: m.searchVolume })) : null,
    source,
    collected_at: collectedAt,
  };
}

export function serpRow(s: SerpSnapshot): SerpRow {
  return {
    keyword: s.query.keyword,
    ...locCols(s.location),
    language: s.languageCode,
    device: s.device,
    depth: s.depth,
    items: s.items.map((i) => ({ type: i.type, rank_group: i.rankGroup, rank_absolute: i.rankAbsolute, domain: i.domain, url: i.url, title: i.title })),
    check_url: s.checkUrl,
    source: s.source,
    collected_at: s.collectedAt,
  };
}

function settleCosts(costs: readonly ProviderCostEvent[] | undefined): Pick<FinishInput, 'costUsd' | 'costBasis'> {
  if (!costs || costs.length === 0) return { costUsd: 0, costBasis: 'not_sent' };
  return {
    costUsd: roundUsd(costs.reduce((s, c) => s + c.chargedUsd, 0)),
    costBasis: costs.some((c) => c.basis === 'reservation_fallback') ? 'reservation_fallback' : 'response',
  };
}

export function failureCode(f: ProviderFailure): string {
  switch (f.status) {
    case 'error':
      if (f.httpStatus !== undefined && f.httpStatus !== 200) return `http_${f.httpStatus}`;
      if (f.providerStatusCode !== undefined) return `provider_${f.providerStatusCode}`;
      return 'provider_error';
    default:
      return f.status;
  }
}

/** Öffentliche Fehlersicht: keine Header, keine Zugangsdaten, keine Roh-Antworten. */
function publicFailure(f: ProviderFailure): Record<string, unknown> {
  if (f.status === 'error') return { status: 'error', code: failureCode(f), message: f.message };
  return { ...f };
}

// ---------------------------------------------------------------- Handler

export async function handleLocalGrowthProvider(req: Request, deps: LgDeps): Promise<Response> {
  const preflight = handleOptions(req, LG_CORS);
  if (preflight) return preflight;
  if (req.method !== 'POST') return reply({ status: 'error', code: 'method_not_allowed' }, 405);
  const log = deps.log ?? ((line: Record<string, unknown>) => console.log(JSON.stringify(line)));
  const now = deps.now ?? (() => new Date());

  // 1. Authentifizierung
  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ') || !authHeader.slice(7).trim()) {
    return reply({ status: 'error', code: 'missing_authorization' }, 401);
  }
  let userId: string | null;
  try {
    userId = await deps.auth.getUserId(authHeader);
  } catch {
    userId = null;
  }
  if (!userId) return reply({ status: 'error', code: 'invalid_token' }, 401);

  // 2. Plattform-Rolle (fail-closed)
  let operator: boolean;
  try {
    operator = await deps.auth.isPlatformOperator(authHeader);
  } catch {
    return reply({ status: 'error', code: 'role_check_failed' }, 503);
  }
  if (!operator) return reply({ status: 'error', code: 'not_operator' }, 403);

  // 2b. MFA (AAL2) für kostenpflichtige Abfragen — fail-closed
  if (decodeAalFromJwt(authHeader) !== 'aal2') {
    return reply({ status: 'mfa_required', code: 'mfa_required', message: 'Kostenpflichtige Abfragen nur mit MFA (AAL2).' }, 403);
  }

  // 3. Mandant serverseitig (nie aus dem Body)
  let memberships: Membership[];
  try {
    memberships = (await deps.repo.listMemberships(userId)).filter((m) => OWNER_ROLES.has(m.role));
  } catch {
    return reply({ status: 'error', code: 'membership_check_failed' }, 503);
  }
  const requested = req.headers.get('x-tenant-id')?.trim() || null;
  let tenantId: string;
  if (requested) {
    if (!UUID_RE.test(requested) || !memberships.some((m) => m.tenant_id === requested)) {
      return reply({ status: 'error', code: 'tenant_forbidden' }, 403);
    }
    tenantId = requested;
  } else {
    const distinct = [...new Set(memberships.map((m) => m.tenant_id))];
    if (distinct.length === 0) return reply({ status: 'error', code: 'no_tenant' }, 403);
    if (distinct.length > 1) return reply({ status: 'error', code: 'tenant_ambiguous', message: 'Header x-tenant-id setzen.' }, 409);
    tenantId = distinct[0];
  }

  // 4. Not-Aus
  const kill = await decideKillSwitch(() => deps.repo.readKillSwitch(tenantId));
  if (!kill.ok) return reply({ status: 'error', code: kill.code, message: kill.message }, kill.status);

  // 5. Body
  const raw = await readCappedText(req, MAX_BODY_BYTES);
  if (!raw.ok) return reply({ status: 'error', code: 'body_too_large' }, 413);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.text);
  } catch {
    return reply({ status: 'invalid_request', provider: DATAFORSEO_PROVIDER_ID, issues: ['Body: ungültiges JSON'] }, 400);
  }
  const valid = validateBody(parsed);
  if (!valid.ok) return reply({ status: 'invalid_request', provider: DATAFORSEO_PROVIDER_ID, issues: valid.issues }, 400);
  const r = valid.req;

  // 6. Zugangsdaten und Budget (Werte werden nie ausgegeben)
  const missing = missingCredentials(deps.env);
  if (missing.length) return reply({ status: 'blocked_missing_credentials', provider: DATAFORSEO_PROVIDER_ID, missing }, 503);
  const budget = parseBudget(deps.env);
  if (!budget) {
    return reply({ status: 'blocked_missing_budget', provider: DATAFORSEO_PROVIDER_ID, missing: ['LG_BUDGET_RUN_USD', 'LG_BUDGET_MONTH_USD'] }, 503);
  }

  const op: LgOperation = r.op;
  const endpoint = op === 'keywords' ? DATAFORSEO_ENDPOINTS.keywordSearchVolumeLive : DATAFORSEO_ENDPOINTS.serpOrganicLiveAdvanced;
  const estimate = r.op === 'keywords'
    ? estimateKeywordCostUsd(r.keywords.length, DATAFORSEO_DEFAULT_PRICES)
    : estimateSerpCostUsd(r.depth, DATAFORSEO_DEFAULT_PRICES);
  if (estimate === null) return reply({ status: 'error', code: 'price_missing' }, 500);

  // Idempotenz: gleiche Abfrage am selben UTC-Tag = derselbe Lauf.
  const day = now().toISOString().slice(0, 10);
  const canonical = r.op === 'keywords'
    ? { v: 1, provider: DATAFORSEO_PROVIDER_ID, endpoint, day, location: r.location, keywords: [...r.keywords].map((k) => k.toLocaleLowerCase('de-DE')).sort() }
    : { v: 1, provider: DATAFORSEO_PROVIDER_ID, endpoint, day, location: r.location, keyword: r.keyword.toLocaleLowerCase('de-DE'), device: r.device, depth: r.depth };
  const requestHash = await deps.sha256Hex(JSON.stringify(canonical));

  // 7. Reservierung (atomar in der DB)
  let reserved: ReserveOutcome;
  try {
    reserved = await deps.repo.reserve({
      tenantId, provider: DATAFORSEO_PROVIDER_ID, operation: op, endpoint, requestHash,
      reservedUsd: estimate, runLimitUsd: budget.runUsd, monthLimitUsd: budget.monthUsd,
      requestedBy: userId, minIntervalMs: MIN_INTERVAL_MS, staleAfterSeconds: STALE_AFTER_SECONDS,
    });
  } catch {
    log({ scope: 'local_growth_provider', level: 'error', event: 'reserve_failed', tenant_id: tenantId, op });
    return reply({ status: 'error', code: 'reservation_unavailable' }, 503);
  }

  if (reserved.outcome === 'duplicate') {
    if (reserved.existingStatus === 'reserved') {
      return reply({ status: 'in_progress', runId: reserved.runId }, 409);
    }
    try {
      const stored = await deps.repo.loadResults(tenantId, reserved.runId);
      return reply({ status: 'ok', cached: true, runId: reserved.runId, data: op === 'keywords' ? stored.keywords : stored.serp }, 200);
    } catch {
      return reply({ status: 'error', code: 'results_unavailable', runId: reserved.runId }, 503);
    }
  }
  if (reserved.outcome === 'rate_limited') {
    return reply({ status: 'rate_limited', provider: DATAFORSEO_PROVIDER_ID, retryAfterMs: MIN_INTERVAL_MS }, 429);
  }
  if (reserved.outcome !== 'reserved') {
    const scope = reserved.outcome === 'budget_exceeded_run' ? 'run' : 'month';
    const limitUsd = scope === 'run' ? budget.runUsd : budget.monthUsd;
    const remainingUsd = scope === 'run' ? budget.runUsd : Math.max(0, roundUsd(budget.monthUsd - reserved.monthSpentUsd));
    return reply({ status: 'budget_exceeded', provider: DATAFORSEO_PROVIDER_ID, scope, limitUsd, remainingUsd, requiredUsd: estimate }, 409);
  }

  const runId = reserved.runId;

  // 7b. Not-Aus erneut, unmittelbar vor dem kostenpflichtigen Aufruf: Zwischen
  // Schritt 4 und hier liegen Body-Lesen, Hashing und Reservierung. Gesperrt
  // oder nicht lesbar → kein Aufruf; Lauf als failed / not_sent / 0 USD schließen.
  const killAgain = await decideKillSwitch(() => deps.repo.readKillSwitch(tenantId));
  if (!killAgain.ok) {
    const errorCode = killAgain.status === 403 ? 'kill_switch' : 'kill_switch_unavailable';
    let closed = false;
    try {
      closed = await deps.repo.finish({
        runId, tenantId, status: 'failed', costUsd: 0, costBasis: 'not_sent', errorCode, keywords: [], serp: [],
      });
    } catch {
      closed = false;
    }
    log({ scope: 'local_growth_provider', event: 'run_blocked_before_call', run_id: runId, tenant_id: tenantId, op, error_code: errorCode, closed });
    return reply({ status: 'error', code: killAgain.code, message: killAgain.message, runId }, killAgain.status);
  }

  // 8. Ein Provider-Request, dann Abrechnung + Persistenz atomar
  const adapter = new DataForSeoAdapter(
    { login: deps.env.DATAFORSEO_LOGIN, password: deps.env.DATAFORSEO_PASSWORD },
    { maxUsdPerRun: budget.runUsd, maxUsdPerMonth: budget.monthUsd, spentUsdThisMonth: reserved.monthSpentUsd },
    { transport: deps.transport, minIntervalMs: 0, retry: { maxRetries: 0, timeoutMs: PROVIDER_TIMEOUT_MS }, now },
  );

  let finish: FinishInput;
  let okData: unknown = null;
  if (r.op === 'keywords') {
    const res = await adapter.keywordData(r.keywords.map((keyword) => ({ keyword, location: r.location, languageCode: 'de' as const })));
    const at = res.costs?.[0]?.at ?? now().toISOString();
    if (res.status === 'ok') {
      const rows = res.data.map((d) => keywordRow(d, at, KEYWORD_SOURCE));
      finish = { runId, tenantId, status: 'succeeded', ...settleCosts(res.costs), errorCode: null, keywords: rows, serp: [] };
      okData = rows;
    } else {
      finish = { runId, tenantId, status: 'failed', ...settleCosts(res.costs), errorCode: failureCode(res), keywords: [], serp: [] };
      okData = publicFailure(res);
    }
  } else {
    const res = await adapter.serp({ keyword: r.keyword, location: r.location, languageCode: 'de', device: r.device, depth: r.depth });
    if (res.status === 'ok') {
      const rows = [serpRow(res.data)];
      finish = { runId, tenantId, status: 'succeeded', ...settleCosts(res.costs), errorCode: null, keywords: [], serp: rows };
      okData = rows;
    } else {
      finish = { runId, tenantId, status: 'failed', ...settleCosts(res.costs), errorCode: failureCode(res), keywords: [], serp: [] };
      okData = publicFailure(res);
    }
  }

  let persisted = false;
  try {
    persisted = await deps.repo.finish(finish);
  } catch {
    persisted = false;
  }
  log({
    scope: 'local_growth_provider', event: 'run_finished', run_id: runId, tenant_id: tenantId, op,
    status: finish.status, cost_usd: finish.costUsd, cost_basis: finish.costBasis, error_code: finish.errorCode, persisted,
  });
  if (!persisted) {
    // Lauf bleibt `reserved` und verfällt nach STALE_AFTER_SECONDS mit der
    // Reservierung als Kosten (konservativ). Daten werden nicht ausgeliefert,
    // weil sie nicht nachweisbar gespeichert sind.
    return reply({ status: 'error', code: 'persist_failed', runId }, 502);
  }
  if (finish.status === 'failed') {
    return reply({ ...(okData as Record<string, unknown>), runId, costUsd: finish.costUsd }, 502);
  }
  return reply({ status: 'ok', cached: false, runId, costUsd: finish.costUsd, costBasis: finish.costBasis, data: okData }, 200);
}
