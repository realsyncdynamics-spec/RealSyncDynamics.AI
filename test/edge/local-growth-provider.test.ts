// Vertragstests Edge Function `local-growth-provider` (S-3) — Handler-Logik mit
// Mock-Auth, In-Memory-Repo und Mock-Transport. Kein Netzwerk, keine DB.
// Fixtures sind SYNTHETISCHE Testdaten (test/local-growth/fixtures).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  handleLocalGrowthProvider,
  MIN_INTERVAL_MS,
  parseBudget,
  STALE_AFTER_SECONDS,
  validateBody,
  type LgDeps,
  type LgEnv,
} from '../../supabase/functions/local-growth-provider/handler';
import { mapReserveRow } from '../../supabase/functions/local-growth-provider/repo';
import type {
  FinishInput,
  LgRepo,
  Membership,
  ReserveInput,
  ReserveOutcome,
  StoredResults,
} from '../../supabase/functions/local-growth-provider/repo';
import type { HttpTransport } from '../../src/lib/local-growth/providers/transport';
import keywordsOk from '../local-growth/fixtures/dataforseo-keywords-ok.json';
import keywordsMissing from '../local-growth/fixtures/dataforseo-keywords-missing-fields.json';
import serpOk from '../local-growth/fixtures/dataforseo-serp-ok.json';
import http401 from '../local-growth/fixtures/dataforseo-http-401.json';

const USER = '11111111-1111-4111-8111-111111111111';
const TENANT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const TENANT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const LOGIN = 'synthetic-login-value';
const PASSWORD = 'synthetic-password-value';
const FULL_ENV: LgEnv = { DATAFORSEO_LOGIN: LOGIN, DATAFORSEO_PASSWORD: PASSWORD, LG_BUDGET_RUN_USD: '1', LG_BUDGET_MONTH_USD: '10' };
const NOW = new Date('2026-12-14T12:00:00.000Z');

type Reply = { status: number; body: unknown };

/** JWT-förmiges Token (Signatur prüft die Plattform, hier nur der Claim). */
const b64url = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (claims: Record<string, unknown>) => `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({ sub: USER, role: 'authenticated', ...claims })}.sig`;
const AAL2 = `Bearer ${jwt({ aal: 'aal2' })}`;
const AAL1 = `Bearer ${jwt({ aal: 'aal1' })}`;
const NO_AAL = `Bearer ${jwt({})}`;

/** In-Memory-Nachbildung von lg_reserve_provider_run / lg_finish_provider_run (Semantik wie SQL). */
class MemoryRepo implements LgRepo {
  runs: Array<{ id: string; tenantId: string; hash: string; status: string; reserved: number; cost: number | null }> = [];
  reserveCalls: ReserveInput[] = [];
  finishCalls: FinishInput[] = [];
  stored = new Map<string, StoredResults>();
  memberships: Membership[] = [{ tenant_id: TENANT_A, role: 'owner' }];
  kill: 'active' | 'disabled' | 'error' = 'active';
  /** Optionale Folge je Leseaufruf (1. Prüfung, 2. Prüfung vor dem Aufruf). */
  killSequence: Array<'active' | 'disabled' | 'error'> | null = null;
  killReads = 0;
  monthSpentSeed = 0;
  finishFails = false;
  reserveFails = false;

  async listMemberships(userId: string) {
    expect(userId).toBe(USER);
    return this.memberships;
  }
  async readKillSwitch() {
    const state = this.killSequence ? (this.killSequence[this.killReads] ?? this.kill) : this.kill;
    this.killReads++;
    if (state === 'error') throw new Error('db down');
    return state;
  }
  async reserve(i: ReserveInput): Promise<ReserveOutcome> {
    this.reserveCalls.push(i);
    if (this.reserveFails) throw new Error('rpc failed');
    const spent = this.monthSpentSeed + this.runs.reduce((s, r) => s + (r.status === 'reserved' ? r.reserved : (r.cost ?? r.reserved)), 0);
    const dup = this.runs.find((r) => r.tenantId === i.tenantId && r.hash === i.requestHash && (r.status === 'reserved' || r.status === 'succeeded'));
    if (dup) return { outcome: 'duplicate', runId: dup.id, existingStatus: dup.status as 'reserved' | 'succeeded', monthSpentUsd: spent };
    if (i.reservedUsd > i.runLimitUsd) return { outcome: 'budget_exceeded_run', monthSpentUsd: spent };
    if (spent + i.reservedUsd > i.monthLimitUsd) return { outcome: 'budget_exceeded_month', monthSpentUsd: spent };
    const id = `run-${this.runs.length + 1}`;
    this.runs.push({ id, tenantId: i.tenantId, hash: i.requestHash, status: 'reserved', reserved: i.reservedUsd, cost: null });
    return { outcome: 'reserved', runId: id, monthSpentUsd: spent };
  }
  async finish(f: FinishInput) {
    this.finishCalls.push(f);
    if (this.finishFails) throw new Error('rpc failed');
    const run = this.runs.find((r) => r.id === f.runId && r.tenantId === f.tenantId && r.status === 'reserved');
    if (!run) return false;
    run.status = f.status;
    run.cost = f.costUsd;
    this.stored.set(run.id, { keywords: [...f.keywords], serp: [...f.serp] });
    return true;
  }
  async loadResults(tenantId: string, runId: string) {
    const run = this.runs.find((r) => r.id === runId && r.tenantId === tenantId);
    if (!run) throw new Error('unknown run');
    return this.stored.get(runId) ?? { keywords: [], serp: [] };
  }
}

function setup(opts: { replies?: Reply[]; env?: LgEnv; operator?: boolean | 'error'; user?: string | null } = {}) {
  const repo = new MemoryRepo();
  const replies = [...(opts.replies ?? [])];
  const calls: Array<{ url: string; headers: Record<string, string>; body: unknown }> = [];
  const transport: HttpTransport = (url, init) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    const r = replies.shift();
    if (!r) return Promise.reject(new Error('Unerwarteter Provider-Request'));
    return Promise.resolve({ status: r.status, json: async () => r.body });
  };
  const logs: Array<Record<string, unknown>> = [];
  const deps: LgDeps = {
    auth: {
      getUserId: async (h) => (h === 'Bearer forged' ? null : (opts.user === undefined ? USER : opts.user)),
      isPlatformOperator: async () => {
        if (opts.operator === 'error') throw new Error('rpc failed');
        return opts.operator ?? true;
      },
    },
    repo,
    env: opts.env ?? FULL_ENV,
    transport,
    sha256Hex: async (s) => createHash('sha256').update(s).digest('hex'),
    now: () => NOW,
    log: (l) => logs.push(l),
  };
  return { repo, calls, logs, deps };
}

function post(body: unknown, headers: Record<string, string> = {}) {
  return new Request('https://fn.example/local-growth-provider', {
    method: 'POST',
    headers: { Authorization: AAL2, 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

const KW_BODY = { op: 'keywords', keywords: ['entrümpelung testort', 'haushaltsauflösung testort'], location: { code: 1000001 } };
const SERP_BODY = { op: 'serp', keyword: 'entrümpelung testort', location: { code: 1000001 }, device: 'desktop' };

async function run(deps: LgDeps, req: Request) {
  const res = await handleLocalGrowthProvider(req, deps);
  const text = await res.text();
  return { status: res.status, text, json: JSON.parse(text) as Record<string, any> };
}

describe('Authentifizierung und Berechtigung (fail-closed)', () => {
  it('ohne Bearer-Token → 401, kein Repo-/Provider-Zugriff', async () => {
    const { deps, repo, calls } = setup();
    const res = await run(deps, new Request('https://fn.example/x', { method: 'POST', body: '{}' }));
    expect(res.status).toBe(401);
    expect(repo.reserveCalls).toHaveLength(0);
    expect(calls).toHaveLength(0);
  });

  it('ungültiges JWT → 401', async () => {
    const { deps } = setup();
    expect((await run(deps, post(KW_BODY, { Authorization: 'Bearer forged' }))).status).toBe(401);
  });

  it('kein Plattform-Operator → 403; Rollenprüfung scheitert → 503', async () => {
    expect((await run(setup({ operator: false }).deps, post(KW_BODY))).json.code).toBe('not_operator');
    const err = await run(setup({ operator: 'error' }).deps, post(KW_BODY));
    expect(err.status).toBe(503);
    expect(err.json.code).toBe('role_check_failed');
  });

  it('tenant_id im Body wird ignoriert — Mandant kommt aus memberships', async () => {
    const { deps, repo } = setup({ replies: [{ status: 200, body: keywordsOk }] });
    const res = await run(deps, post({ ...KW_BODY, tenant_id: TENANT_B, tenantId: TENANT_B }));
    expect(res.status).toBe(200);
    expect(repo.reserveCalls[0].tenantId).toBe(TENANT_A);
    expect(repo.finishCalls[0].tenantId).toBe(TENANT_A);
  });

  it('x-tenant-id ohne owner/admin-Mitgliedschaft → 403, kein Aufruf', async () => {
    const { deps, repo, calls } = setup();
    const res = await run(deps, post(KW_BODY, { 'x-tenant-id': TENANT_B }));
    expect(res.status).toBe(403);
    expect(res.json.code).toBe('tenant_forbidden');
    expect(repo.reserveCalls).toHaveLength(0);
    expect(calls).toHaveLength(0);
  });

  it('nur member-Rolle → 403 no_tenant; mehrere Mandanten ohne Header → 409', async () => {
    const a = setup();
    a.repo.memberships = [{ tenant_id: TENANT_A, role: 'member' }];
    expect((await run(a.deps, post(KW_BODY))).json.code).toBe('no_tenant');
    const b = setup();
    b.repo.memberships = [{ tenant_id: TENANT_A, role: 'owner' }, { tenant_id: TENANT_B, role: 'admin' }];
    expect((await run(b.deps, post(KW_BODY))).status).toBe(409);
    const c = setup({ replies: [{ status: 200, body: keywordsOk }] });
    c.repo.memberships = b.repo.memberships;
    await run(c.deps, post(KW_BODY, { 'x-tenant-id': TENANT_B }));
    expect(c.repo.reserveCalls[0].tenantId).toBe(TENANT_B);
  });

  it('Not-Aus aktiv → 403 AGENT_DISABLED; Lesefehler → 503; kein Aufruf', async () => {
    const off = setup();
    off.repo.kill = 'disabled';
    expect((await run(off.deps, post(KW_BODY))).json.code).toBe('AGENT_DISABLED');
    const err = setup();
    err.repo.kill = 'error';
    expect((await run(err.deps, post(KW_BODY))).status).toBe(503);
    expect(off.calls.length + err.calls.length).toBe(0);
  });
});

describe('MFA (AAL2) für kostenpflichtige Abfragen', () => {
  it.each([['aal1', AAL1], ['fehlender aal-Claim', NO_AAL]])('%s → 403 mfa_required, keine Reservierung, kein Aufruf', async (_l, token) => {
    const { deps, repo, calls } = setup({ replies: [{ status: 200, body: keywordsOk }] });
    const res = await run(deps, post(KW_BODY, { Authorization: token }));
    expect(res.status).toBe(403);
    expect(res.json.code).toBe('mfa_required');
    expect(repo.reserveCalls).toHaveLength(0);
    expect(calls).toHaveLength(0);
  });

  it('aal2 → normaler Ablauf', async () => {
    const { deps, repo, calls } = setup({ replies: [{ status: 200, body: keywordsOk }] });
    const res = await run(deps, post(KW_BODY, { Authorization: AAL2 }));
    expect(res.status).toBe(200);
    expect(repo.reserveCalls).toHaveLength(1);
    expect(calls).toHaveLength(1);
  });

  it('nutzt den Repo-Helfer decodeAalFromJwt (keine zweite Implementierung)', () => {
    const handler = readFileSync(resolve(__dirname, '../../supabase/functions/local-growth-provider/handler.ts'), 'utf8');
    expect(handler).toContain("import { decodeAalFromJwt } from '../_shared/requireAal2.ts';");
    expect(handler).not.toMatch(/atob\(/);
  });
});

describe('Not-Aus unmittelbar vor dem Provider-Aufruf (Copilot-Review #2690)', () => {
  it.each([
    ['disabled', 403, 'AGENT_DISABLED', 'kill_switch'],
    ['error', 503, 'KILL_SWITCH_UNAVAILABLE', 'kill_switch_unavailable'],
  ] as const)('zweite Prüfung %s → %i, kein Aufruf, Lauf failed/not_sent/0 USD', async (second, status, code, errorCode) => {
    const { deps, repo, calls } = setup({ replies: [{ status: 200, body: keywordsOk }] });
    repo.killSequence = ['active', second];
    const res = await run(deps, post(KW_BODY));
    expect(res.status).toBe(status);
    expect(res.json.code).toBe(code);
    expect(calls).toHaveLength(0);
    expect(repo.reserveCalls).toHaveLength(1);
    expect(repo.killReads).toBe(2);
    expect(repo.finishCalls).toEqual([expect.objectContaining({ status: 'failed', costUsd: 0, costBasis: 'not_sent', errorCode, keywords: [], serp: [] })]);
    expect(repo.runs[0]).toMatchObject({ status: 'failed', cost: 0 });
  });

  it('Normalfall liest den Not-Aus zweimal (vor Reservierung und vor Aufruf)', async () => {
    const { deps, repo, calls } = setup({ replies: [{ status: 200, body: keywordsOk }] });
    await run(deps, post(KW_BODY));
    expect(repo.killReads).toBe(2);
    expect(calls).toHaveLength(1);
  });
});

describe('Konfiguration: Zugangsdaten und Budget nur serverseitig', () => {
  it('fehlende Secrets → blocked_missing_credentials, keine Reservierung, kein Aufruf, keine Werte in der Antwort', async () => {
    const { deps, repo, calls } = setup({ env: { DATAFORSEO_PASSWORD: PASSWORD, LG_BUDGET_RUN_USD: '1', LG_BUDGET_MONTH_USD: '10' } });
    const res = await run(deps, post(KW_BODY));
    expect(res.status).toBe(503);
    expect(res.json).toMatchObject({ status: 'blocked_missing_credentials', missing: ['DATAFORSEO_LOGIN'] });
    expect(res.text).not.toContain(PASSWORD);
    expect(repo.reserveCalls).toHaveLength(0);
    expect(calls).toHaveLength(0);
  });

  it('fehlendes/ungültiges Budget → blocked_missing_budget (kein erfundener Betrag)', async () => {
    for (const env of [
      { DATAFORSEO_LOGIN: LOGIN, DATAFORSEO_PASSWORD: PASSWORD },
      { ...FULL_ENV, LG_BUDGET_RUN_USD: '0' },
      { ...FULL_ENV, LG_BUDGET_MONTH_USD: 'abc' },
      { ...FULL_ENV, LG_BUDGET_MONTH_USD: '-5' },
    ]) {
      const { deps, repo, calls } = setup({ env });
      const res = await run(deps, post(KW_BODY));
      expect(res.json.status).toBe('blocked_missing_budget');
      expect(repo.reserveCalls).toHaveLength(0);
      expect(calls).toHaveLength(0);
    }
    expect(parseBudget({ LG_BUDGET_RUN_USD: '0.5', LG_BUDGET_MONTH_USD: '20' })).toEqual({ runUsd: 0.5, monthUsd: 20 });
  });

  it('Body im Body kann weder Budget noch Zugangsdaten setzen', async () => {
    const { deps, repo, calls } = setup({ env: {} });
    const res = await run(deps, post({ ...KW_BODY, login: 'x', password: 'y', budget: 100, LG_BUDGET_RUN_USD: '100' }));
    expect(res.json.status).toBe('blocked_missing_credentials');
    expect(repo.reserveCalls).toHaveLength(0);
    expect(calls).toHaveLength(0);
  });
});

describe('Budget, Reservierung, Idempotenz', () => {
  it('Reservierung vor dem Aufruf mit verifiziertem Preis und Konfigurationsgrenzen', async () => {
    const { deps, repo } = setup({ replies: [{ status: 200, body: keywordsOk }] });
    await run(deps, post(KW_BODY));
    expect(repo.reserveCalls[0]).toMatchObject({
      provider: 'dataforseo', operation: 'keywords', endpoint: '/v3/keywords_data/google_ads/search_volume/live',
      reservedUsd: 0.09, runLimitUsd: 1, monthLimitUsd: 10, requestedBy: USER,
      minIntervalMs: MIN_INTERVAL_MS, staleAfterSeconds: STALE_AFTER_SECONDS,
    });
    expect(repo.reserveCalls[0].requestHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('Monatsbudget überschritten → 409, KEIN Provider-Aufruf', async () => {
    const { deps, repo, calls } = setup();
    repo.monthSpentSeed = 9.95;
    const res = await run(deps, post(KW_BODY));
    expect(res.status).toBe(409);
    expect(res.json).toMatchObject({ status: 'budget_exceeded', scope: 'month', limitUsd: 10, requiredUsd: 0.09 });
    expect(res.json.remainingUsd).toBeCloseTo(0.05, 6);
    expect(calls).toHaveLength(0);
  });

  it('Laufbudget kleiner als Schätzung (SERP depth 30 = 0,006 USD) → 409, kein Aufruf', async () => {
    const { deps, repo, calls } = setup({ env: { ...FULL_ENV, LG_BUDGET_RUN_USD: '0.005' } });
    const res = await run(deps, post({ ...SERP_BODY, depth: 30 }));
    expect(repo.reserveCalls[0].reservedUsd).toBe(0.006);
    expect(res.json).toMatchObject({ status: 'budget_exceeded', scope: 'run', requiredUsd: 0.006 });
    expect(calls).toHaveLength(0);
  });

  it('gleiche Abfrage zweimal → ein Provider-Aufruf, zweite Antwort aus der Persistenz', async () => {
    const { deps, calls } = setup({ replies: [{ status: 200, body: keywordsOk }] });
    const first = await run(deps, post(KW_BODY));
    const second = await run(deps, post({ ...KW_BODY, keywords: [...KW_BODY.keywords].reverse() }));
    expect(calls).toHaveLength(1);
    expect(first.json.cached).toBe(false);
    expect(second.json).toMatchObject({ status: 'ok', cached: true, runId: first.json.runId });
    expect(second.json.data).toEqual(first.json.data);
  });

  it('offener Lauf mit gleichem Hash → 409 in_progress, kein zweiter Aufruf', async () => {
    const { deps, repo, calls } = setup();
    repo.reserve = async (i) => {
      repo.reserveCalls.push(i);
      return { outcome: 'duplicate', runId: 'run-open', existingStatus: 'reserved', monthSpentUsd: 0 };
    };
    const res = await run(deps, post(KW_BODY));
    expect(res.status).toBe(409);
    expect(res.json.status).toBe('in_progress');
    expect(calls).toHaveLength(0);
  });

  it('Mindestabstand überschritten → 429; Reservierung nicht möglich → 503; je ohne Aufruf', async () => {
    const a = setup();
    a.repo.reserve = async () => ({ outcome: 'rate_limited', monthSpentUsd: 0 });
    expect((await run(a.deps, post(KW_BODY))).status).toBe(429);
    const b = setup();
    b.repo.reserveFails = true;
    expect((await run(b.deps, post(KW_BODY))).json.code).toBe('reservation_unavailable');
    expect(a.calls.length + b.calls.length).toBe(0);
  });
});

describe('Persistenz-Mapping (NULL statt 0) und Abrechnung', () => {
  it('fehlende Felder → NULL; echte 0 vom Provider bleibt 0; Kosten aus der Antwort', async () => {
    const { deps, repo } = setup({ replies: [{ status: 200, body: keywordsMissing }] });
    const res = await run(deps, post({ op: 'keywords', keywords: ['gartenpflege testort', 'fehlt in antwort'], location: { name: 'Testort,Germany' } }));
    expect(res.status).toBe(200);
    const f = repo.finishCalls[0];
    expect(f).toMatchObject({ status: 'succeeded', costUsd: 0.075, costBasis: 'response', errorCode: null });
    for (const row of f.keywords) {
      expect(row).toMatchObject({
        search_volume: null, cpc_usd: null, competition: null, competition_index: null,
        low_top_of_page_bid_usd: null, high_top_of_page_bid_usd: null, monthly_searches: null,
        location_code: null, location_name: 'Testort,Germany', language: 'de', source: 'dataforseo:google_ads',
      });
    }
    const ok = setup({ replies: [{ status: 200, body: keywordsOk }] });
    await run(ok.deps, post(KW_BODY));
    const zero = ok.repo.finishCalls[0].keywords.find((k) => k.keyword === 'haushaltsauflösung testort');
    expect(zero?.search_volume).toBe(0);
  });

  it('SERP: depth wird gespeichert, Items ohne Rohdaten-Felder', async () => {
    const { deps, repo, calls } = setup({ replies: [{ status: 200, body: serpOk }] });
    const res = await run(deps, post({ ...SERP_BODY, device: 'mobile', depth: 20 }));
    expect(res.status).toBe(200);
    expect(calls[0].body).toEqual([expect.objectContaining({ device: 'mobile', depth: 20, language_code: 'de' })]);
    const row = repo.finishCalls[0].serp[0];
    expect(row).toMatchObject({ device: 'mobile', depth: 20, location_code: 1000001, location_name: null });
    expect(Object.keys(row.items[0]).sort()).toEqual(['domain', 'rank_absolute', 'rank_group', 'title', 'type', 'url']);
    expect(repo.reserveCalls[0].reservedUsd).toBe(0.004);
  });

  it('Provider-HTTP-401 → Lauf failed (http_401), 502, Zugangsdaten nirgends in Antwort/Log', async () => {
    const { deps, repo, calls, logs } = setup({ replies: [{ status: 401, body: http401 }] });
    const res = await run(deps, post(KW_BODY));
    expect(res.status).toBe(502);
    expect(repo.finishCalls[0]).toMatchObject({ status: 'failed', errorCode: 'http_401', keywords: [], serp: [] });
    expect(calls).toHaveLength(1);
    const basic = Buffer.from(`${LOGIN}:${PASSWORD}`).toString('base64');
    expect(calls[0].headers.Authorization).toBe(`Basic ${basic}`);
    const everything = res.text + JSON.stringify(logs);
    for (const secret of [LOGIN, PASSWORD, basic]) expect(everything).not.toContain(secret);
  });

  it('Persistenz scheitert → 502 persist_failed, keine Daten ausgeliefert', async () => {
    const { deps, repo } = setup({ replies: [{ status: 200, body: keywordsOk }] });
    repo.finishFails = true;
    const res = await run(deps, post(KW_BODY));
    expect(res.status).toBe(502);
    expect(res.json).toEqual({ status: 'error', code: 'persist_failed', runId: 'run-1' });
  });

  it('kein Retry: 5xx kostet höchstens einen Request', async () => {
    const { deps, calls, repo } = setup({ replies: [{ status: 503, body: null }, { status: 200, body: keywordsOk }] });
    const res = await run(deps, post(KW_BODY));
    expect(res.status).toBe(502);
    expect(calls).toHaveLength(1);
    expect(repo.finishCalls[0]).toMatchObject({ status: 'failed', errorCode: 'http_503', costBasis: 'reservation_fallback', costUsd: 0.09 });
  });
});

describe('Body-Validierung', () => {
  it.each([
    [{}, 'op'],
    [{ op: 'keywords', keywords: [], location: { code: 1 } }, 'keywords'],
    [{ op: 'keywords', keywords: ['a', 'A'], location: { code: 1 } }, 'doppelt'],
    [{ op: 'keywords', keywords: ['a'], location: { code: 1, name: 'x' } }, 'location'],
    [{ op: 'keywords', keywords: ['a'], location: { code: 1 }, language: 'en' }, 'language'],
    [{ op: 'serp', keyword: 'site:example.org a', location: { code: 1 }, device: 'desktop' }, 'Suchoperatoren'],
    [{ op: 'serp', keyword: 'a', location: { code: 1 }, device: 'tablet' }, 'device'],
    [{ op: 'serp', keyword: 'a', location: { code: 1 }, device: 'desktop', depth: 701 }, 'depth'],
  ])('%j → invalid (%s)', (body, hint) => {
    const v = validateBody(body);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.issues.join(' ')).toContain(hint);
  });

  it('ungültiger Body → 400 ohne Reservierung', async () => {
    const { deps, repo } = setup();
    expect((await run(deps, post({ op: 'serp' }))).status).toBe(400);
    expect(repo.reserveCalls).toHaveLength(0);
  });
});

describe('RPC-Mapping und statische Leitplanken', () => {
  it('mapReserveRow ist fail-closed', () => {
    expect(mapReserveRow({ outcome: 'reserved', run_id: 'r', month_spent_usd: '0.5' })).toEqual({ outcome: 'reserved', runId: 'r', monthSpentUsd: 0.5 });
    expect(() => mapReserveRow({ outcome: 'reserved', month_spent_usd: 0 })).toThrow();
    expect(() => mapReserveRow({ outcome: 'allow', month_spent_usd: 0 })).toThrow();
    expect(() => mapReserveRow({ outcome: 'rate_limited', month_spent_usd: null })).toThrow();
    expect(() => mapReserveRow(null)).toThrow();
  });

  it('verify_jwt = true, Handler liest kein tenant_id aus dem Body, Adapter wird geteilt statt kopiert', () => {
    const root = resolve(__dirname, '../..');
    const toml = readFileSync(resolve(root, 'supabase/config.toml'), 'utf8');
    expect(toml).toMatch(/\[functions\.local-growth-provider\]\s*\nverify_jwt = true/);
    const handler = readFileSync(resolve(root, 'supabase/functions/local-growth-provider/handler.ts'), 'utf8');
    expect(handler).not.toMatch(/\bb\.tenant_?[iI]d\b|body\.tenant/);
    expect(handler).toContain("from '../../../src/lib/local-growth/providers/dataforseo.ts'");
    const index = readFileSync(resolve(root, 'supabase/functions/local-growth-provider/index.ts'), 'utf8');
    expect(index).not.toMatch(/console\.(log|error)\([^)]*(LOGIN|PASSWORD|env)/);
  });
});
