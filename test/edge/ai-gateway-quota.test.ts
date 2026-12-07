// M1 CP-01 + D2: Kontingent-Reservierung im ai-gateway VOR Evidence-
// Reservierung und Provider-Aufruf; settle nach Erfolg, release bei Fehler.
// Die atomare, idempotente Reservierung selbst liegt in der DB
// (20261205120000_ai_quota_reservations.sql) und wird gegen echtes Postgres
// in test/runtime/db/ai-quota-reservations.db.test.ts geprüft (parallele
// Aufrufe, Idempotenz, settle/release, RLS).
//
// Hier geprüft (Verdrahtung, ohne DB):
//   - überschritten → 402 QUOTA_EXCEEDED, kein Provider, keine Buchung,
//     Evidence nur `ai:call_blocked` (kein `ai:call_started`)
//   - Request-ID bereits reserviert → 409, kein Provider, KEIN release der
//     fremden Reservierung
//   - Prüffehler / unklare Antwort → 503 QUOTA_CHECK_UNAVAILABLE (fail-closed)
//   - Mandant der Reservierung kommt aus dem Principal, nie aus dem Body
//   - Reservierungsmenge: +1 Aufruf, Tokens = Schätzung + geklemmtes max_tokens
//   - Erfolg → settle mit echtem Verbrauch (statt recordUsage); Provider-
//     Fehler, Evidence-Ausfall, kein Provider, Stream-Abbruch → release
//   - beide Routen und der Stream-Pfad
//   - index.ts verdrahtet reserve/settle/release (ai-gateway/quota.ts);
//     quota.ts übersetzt die RPC-Antworten fail-closed
//   - Kontingentregel (_shared/quotaRule.ts) und assertWithinQuota (usage.ts)
//     bleiben für andere Aufrufer unverändert geprüft.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  createAiGatewayHandler,
  type AiEvidenceEventInsert,
  type GatewayHandlerDeps,
  type GatewayLike,
  type QuotaCheck,
  type QuotaDecision,
  type QuotaRelease,
  type QuotaSettlement,
  type UsageBooking,
  type VerifiedAuth,
  DEFAULT_MAX_OUTPUT_TOKENS,
  estimateReservedTokens,
  RESERVATION_OVERHEAD_TOKENS,
} from '../../supabase/functions/ai-gateway/handler.ts';
import { mintTenantAssertion, TENANT_ASSERTION_HEADER } from '../../supabase/functions/_shared/aiGateway/serviceTenant.ts';
import {
  hardLimitFromConfig,
  planLimitFromResolver,
  QuotaConfigError,
  quotaViolation,
} from '../../supabase/functions/_shared/quotaRule.ts';
import { createGatewayQuotaReservation, GATEWAY_QUOTA_KEYS, RESERVATION_TTL_SECONDS } from '../../supabase/functions/ai-gateway/quota.ts';

const USER_TOKEN = 'eyJhbGciOiJIUzI1NiJ9.user-u1.sig';
const INTERNAL_KEY = 'k'.repeat(48);
const TENANT_SIGNING_KEY = 's'.repeat(48);
const T1 = '11111111-1111-4111-8111-111111111111';
const T2 = '22222222-2222-4222-8222-222222222222';
const URL_OP = 'https://x.supabase.co/functions/v1/ai-gateway';
const URL_CHAT = 'https://x.supabase.co/functions/v1/ai-gateway/v1/chat/completions';

function jsonErr(status: number, code: string, message: string): Response {
  return new Response(JSON.stringify({ ok: false, error: { code, message } }), { status });
}

async function fakeAuth(req: Request, tenant: string | null | undefined): Promise<VerifiedAuth | Response> {
  if (req.headers.get('Authorization') !== `Bearer ${USER_TOKEN}`) return jsonErr(401, 'UNAUTHORIZED', 'no user');
  if (!tenant) return jsonErr(400, 'BAD_REQUEST', 'tenant_id is required');
  if (tenant !== T1) return jsonErr(403, 'FORBIDDEN', 'not a member');
  return { user: { id: 'u1' }, tenantId: tenant, admin: {} };
}

const EXCEEDED: QuotaDecision = {
  ok: false,
  status: 402,
  code: 'QUOTA_EXCEEDED',
  message: 'Kontingent aufgebraucht',
  details: { entitlementKey: 'limit.ai_calls_monthly', limit: 2000 },
};

type QuotaMode = 'ok' | 'exceeded' | 'duplicate' | 'throws' | 'invalid' | 'absent';

const DUPLICATE: QuotaDecision = { ok: false, status: 409, code: 'DUPLICATE_REQUEST_ID', message: 'belegt' };

interface HarnessOpts {
  providerThrows?: boolean;
  evidenceStartFails?: boolean;
  gatewayUnavailable?: boolean;
  streamBreaks?: boolean;
  settleThrows?: boolean;
}

function harness(mode: QuotaMode = 'ok', opts: HarnessOpts = {}) {
  const checks: QuotaCheck[] = [];
  const settlements: QuotaSettlement[] = [];
  const releases: QuotaRelease[] = [];
  const bookings: UsageBooking[] = [];
  const evidence: AiEvidenceEventInsert[] = [];
  const order: string[] = [];
  let providerCalls = 0;
  const reply = async () => {
    providerCalls += 1;
    order.push('provider');
    if (opts.providerThrows) throw new Error('model exploded');
    return { provider: 'ollama', model: 'm', output: 'ok', usage: { input_tokens: 3, output_tokens: 4 } };
  };
  const gateway: GatewayLike = {
    health: async () => ({ ok: true }),
    generate: reply,
    extractJson: async () => ({ ...(await reply()), output: { ok: true } }),
    embed: async () => ({ ...(await reply()), output: [0.1] }),
    async *generateStream() {
      providerCalls += 1;
      order.push('provider');
      yield { event: 'delta', text: 'ok' };
      if (opts.streamBreaks) throw new Error('stream broke');
      yield { event: 'done', usage: { total_tokens: 7 } };
    },
  };
  const deps: GatewayHandlerDeps = {
    env: (n) => (n === 'AI_GATEWAY_INTERNAL_KEY' ? INTERNAL_KEY : n === 'AI_GATEWAY_TENANT_SIGNING_KEY' ? TENANT_SIGNING_KEY : undefined),
    requireAuthAndTenant: fakeAuth,
    gateBuilder: async () => null,
    buildGateway: async () => (opts.gatewayUnavailable ? jsonErr(503, 'PROVIDER_UNAVAILABLE', 'down') : gateway),
    pdpCheck: async () => { order.push('pdp'); return null; },
    providerTarget: () => ({ provider: 'ollama', localRegion: 'eu' }),
    anonAuditLog: async () => null,
    log: () => {},
    recordEvidence: async (e) => {
      if (opts.evidenceStartFails && e.event_type === 'ai:call_started') throw new Error('evidence down');
      order.push(e.event_type);
      evidence.push(e);
    },
    recordUsage: async (b) => { bookings.push(b); },
    settleQuota: async (st) => {
      order.push('settle');
      if (opts.settleThrows) throw new Error('settle down');
      settlements.push(st);
    },
    releaseQuota: async (r) => { order.push('release'); releases.push(r); },
    ...(mode === 'absent' ? {} : {
      checkQuota: async (q: QuotaCheck): Promise<QuotaDecision> => {
        order.push('quota');
        checks.push(q);
        if (mode === 'throws') throw new Error('db down');
        if (mode === 'invalid') return undefined as unknown as QuotaDecision;
        if (mode === 'duplicate') return DUPLICATE;
        return mode === 'exceeded' ? EXCEEDED : { ok: true };
      },
    }),
  };
  return {
    handler: createAiGatewayHandler(deps),
    checks,
    settlements,
    releases,
    bookings,
    evidence,
    order,
    providerCalls: () => providerCalls,
  };
}

function opReq(body: Record<string, unknown>, headers: Record<string, string>): Request {
  return new Request(URL_OP, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
}

function chatReq(extra: Record<string, unknown> = {}): Request {
  return new Request(URL_CHAT, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...user },
    body: JSON.stringify({ model: 'fast-local', messages: [{ role: 'user', content: 'hi' }], tenant_id: T1, ...extra }),
  });
}

const base = { op: 'generate', tenant_id: T1, feature: 'governance_ai_workspace', task_type: 'chat', model_profile: 'fast-local', input: 'Hallo' };
const user = { Authorization: `Bearer ${USER_TOKEN}` };
const internal = { 'x-internal-key': INTERNAL_KEY, 'x-internal-caller': 'governance-agent' };

describe('ai-gateway — Vorab-Kontingentprüfung (M1 CP-01)', () => {
  it('innerhalb des Kontingents: 200, settle mit echtem Verbrauch statt recordUsage, Evidence started+call', async () => {
    const h = harness('ok');
    const res = await h.handler(opReq(base, user));
    expect(res.status).toBe(200);
    expect(h.providerCalls()).toBe(1);
    expect(h.settlements).toHaveLength(1);
    expect(h.settlements[0]).toMatchObject({ tenantId: T1, calls: 1, tokens: 7, requestId: h.checks[0]!.requestId, route: '/' });
    expect(h.bookings).toHaveLength(0); // keine Doppelbuchung
    expect(h.releases).toHaveLength(0);
    expect(h.evidence.map((e) => e.event_type)).toEqual(['ai:call_started', 'ai:call']);
  });

  it('Reihenfolge: PDP → Reservierung → Evidence-Reservierung → Provider → settle', async () => {
    const h = harness('ok');
    await h.handler(opReq(base, user));
    expect(h.order.slice(0, 5)).toEqual(['pdp', 'quota', 'ai:call_started', 'provider', 'settle']);
  });

  it('Mandant der Reservierung kommt aus der Auth, nicht aus Body-Feldern', async () => {
    const h = harness('ok');
    await h.handler(opReq({ ...base, user_id: 'spoofed', tenant: T2 }, user));
    expect(h.checks).toHaveLength(1);
    expect(h.checks[0]).toMatchObject({
      tenantId: T1, path: 'user', userId: 'u1', internalCaller: null,
      feature: 'governance_ai_workspace', route: '/', calls: 1,
    });
  });

  it('Reservierungsmenge: +1 Aufruf, Tokens = Schätzung + geklemmtes max_tokens', async () => {
    const h = harness('ok');
    await h.handler(opReq({ ...base, max_tokens: 99999 }, user));
    const q = h.checks[0]!;
    expect(q.calls).toBe(1);
    // Nutzerpfad klemmt auf USER_MAX_TOKENS_CAP (2048); die Reservierung nutzt den geklemmten Wert.
    expect(q.tokens).toBeGreaterThan(2048);
    expect(q.tokens).toBeLessThan(2048 + 200);
  });

  it('Request-ID der Reservierung = Request-ID des Prüfpfads (Evidence)', async () => {
    const h = harness('ok');
    await h.handler(opReq({ ...base, trace_id: 'trace-abc' }, user));
    expect(h.checks[0]!.requestId).toBe('trace-abc');
    expect(h.settlements[0]!.requestId).toBe('trace-abc');
  });

  it('Request-ID schon reserviert → 409, kein Provider, kein release der fremden Reservierung', async () => {
    const h = harness('duplicate');
    const res = await h.handler(opReq({ ...base, trace_id: 'trace-abc' }, user));
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('DUPLICATE_REQUEST_ID');
    expect(h.providerCalls()).toBe(0);
    expect(h.releases).toHaveLength(0);
    expect(h.settlements).toHaveLength(0);
    expect(h.evidence.map((e) => e.event_type)).toEqual(['ai:call_blocked']);
  });

  it('Provider-Fehler → release, keine Buchung', async () => {
    const h = harness('ok', { providerThrows: true });
    const res = await h.handler(opReq(base, user));
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(h.releases).toHaveLength(1);
    expect(h.releases[0]).toMatchObject({ tenantId: T1, requestId: h.checks[0]!.requestId });
    expect(h.settlements).toHaveLength(0);
    expect(h.bookings).toHaveLength(0);
  });

  it('chat/completions Provider-Fehler → release', async () => {
    const h = harness('ok', { providerThrows: true });
    await h.handler(chatReq());
    expect(h.releases).toHaveLength(1);
    expect(h.settlements).toHaveLength(0);
  });

  it('Evidence-Reservierung scheitert → 503, kein Provider, release', async () => {
    const h = harness('ok', { evidenceStartFails: true });
    const res = await h.handler(opReq(base, user));
    expect(res.status).toBe(503);
    expect(h.providerCalls()).toBe(0);
    expect(h.releases).toEqual([{ tenantId: T1, requestId: h.checks[0]!.requestId, reason: 'EVIDENCE_UNAVAILABLE' }]);
  });

  it('kein Provider verfügbar → release', async () => {
    const h = harness('ok', { gatewayUnavailable: true });
    const res = await h.handler(opReq(base, user));
    expect(res.status).toBe(503);
    expect(h.releases).toHaveLength(1);
    expect(h.releases[0]!.reason).toBe('PROVIDER_UNAVAILABLE');
  });

  it('Stream erfolgreich → settle; Stream bricht ab → release', async () => {
    const ok = harness('ok');
    await (await ok.handler(opReq({ ...base, op: 'stream' }, user))).text();
    expect(ok.settlements).toHaveLength(1);
    expect(ok.settlements[0]!.tokens).toBe(7);
    const broken = harness('ok', { streamBreaks: true });
    await (await broken.handler(opReq({ ...base, op: 'stream' }, user))).text();
    expect(broken.settlements).toHaveLength(0);
    expect(broken.releases).toHaveLength(1);
  });

  it('chat/completions Stream → settle', async () => {
    const h = harness('ok');
    await (await h.handler(chatReq({ stream: true }))).text();
    expect(h.settlements).toHaveLength(1);
  });

  it('settle scheitert → Antwort bleibt 200, keine Ersatzbuchung (Reservierung verfällt)', async () => {
    const h = harness('ok', { settleThrows: true });
    const res = await h.handler(opReq(base, user));
    expect(res.status).toBe(200);
    expect(h.bookings).toHaveLength(0);
  });

  it('überschritten: 402 QUOTA_EXCEEDED, kein Provider, keine Buchung, nur ai:call_blocked', async () => {
    const h = harness('exceeded');
    const res = await h.handler(opReq(base, user));
    expect(res.status).toBe(402);
    const j = await res.json() as { ok: boolean; error: { code: string; details?: unknown } };
    expect(j.ok).toBe(false);
    expect(j.error.code).toBe('QUOTA_EXCEEDED');
    expect(j.error.details).toMatchObject({ entitlementKey: 'limit.ai_calls_monthly' });
    expect(h.providerCalls()).toBe(0);
    expect(h.bookings).toHaveLength(0);
    expect(h.evidence.map((e) => e.event_type)).toEqual(['ai:call_blocked']);
  });

  it('Prüfung wirft: 503 QUOTA_CHECK_UNAVAILABLE, kein Provider (fail-closed)', async () => {
    const h = harness('throws');
    const res = await h.handler(opReq(base, user));
    expect(res.status).toBe(503);
    const j = await res.json() as { error: { code: string } };
    expect(j.error.code).toBe('QUOTA_CHECK_UNAVAILABLE');
    expect(h.providerCalls()).toBe(0);
    expect(h.bookings).toHaveLength(0);
    expect(h.evidence.map((e) => e.event_type)).toEqual(['ai:call_blocked']);
  });

  it('unklare Antwort der Prüfung gilt als Fehler, nicht als Freigabe (503)', async () => {
    const h = harness('invalid');
    const res = await h.handler(opReq(base, user));
    expect(res.status).toBe(503);
    expect(h.providerCalls()).toBe(0);
  });

  it('Stream: überschritten → 402 vor jedem Provider-Chunk', async () => {
    const h = harness('exceeded');
    const res = await h.handler(opReq({ ...base, op: 'stream' }, user));
    expect(res.status).toBe(402);
    expect(h.providerCalls()).toBe(0);
  });

  it('chat/completions: überschritten → 402, kein Provider', async () => {
    const h = harness('exceeded');
    const res = await h.handler(chatReq());
    expect(res.status).toBe(402);
    expect(h.providerCalls()).toBe(0);
    expect(h.checks[0]).toMatchObject({ tenantId: T1, route: '/v1/chat/completions', feature: 'openai_compat' });
  });

  it('chat/completions Stream: überschritten → 402, kein Provider', async () => {
    const h = harness('exceeded');
    const res = await h.handler(chatReq({ stream: true }));
    expect(res.status).toBe(402);
    expect(h.providerCalls()).toBe(0);
  });

  it('Service-Pfad mit Mandant: Prüfung mit internem Aufrufer, überschritten → 402', async () => {
    const h = harness('exceeded');
    const assertion = await mintTenantAssertion({ caller: 'governance-agent', tenantId: T1, signingKey: TENANT_SIGNING_KEY });
    const res = await h.handler(opReq(base, { ...internal, [TENANT_ASSERTION_HEADER]: assertion }));
    expect(res.status).toBe(402);
    expect(h.checks[0]).toMatchObject({ tenantId: T1, path: 'service', userId: null, internalCaller: 'governance-agent' });
    expect(h.providerCalls()).toBe(0);
  });

  it('Service-Pfad ohne Mandant: keine Prüfung (kein Mandant, auf den gebucht würde)', async () => {
    const h = harness('exceeded');
    const b: Record<string, unknown> = { ...base };
    delete b.tenant_id;
    const res = await h.handler(opReq(b, internal));
    expect(res.status).toBe(200);
    expect(h.checks).toHaveLength(0);
  });

  it('fremder Mandant: 403 vor der Prüfung', async () => {
    const h = harness('ok');
    const res = await h.handler(opReq({ ...base, tenant_id: T2 }, user));
    expect(res.status).toBe(403);
    expect(h.checks).toHaveLength(0);
  });

  it('health prüft kein Kontingent', async () => {
    const h = harness('exceeded');
    const res = await h.handler(opReq({ op: 'health', tenant_id: T1 }, user));
    expect(res.status).toBe(200);
    expect(h.checks).toHaveLength(0);
  });
});

describe('ai-gateway index.ts verdrahtet die Kontingent-Reservierung (D2)', () => {
  const gwIndex = readFileSync(resolve(__dirname, '../../supabase/functions/ai-gateway/index.ts'), 'utf8');

  it('übergibt reserve, settle und release an den Handler', () => {
    expect(gwIndex).toMatch(/checkQuota:\s*gatewayQuota\.checkQuota/);
    expect(gwIndex).toMatch(/settleQuota:\s*gatewayQuota\.settleQuota/);
    expect(gwIndex).toMatch(/releaseQuota:\s*gatewayQuota\.releaseQuota/);
  });

  it('nutzt createGatewayQuotaReservation mit dem service_role-Admin-Client', () => {
    expect(gwIndex).toContain(`from './quota.ts'`);
    expect(gwIndex).toMatch(/createGatewayQuotaReservation\(\{\s*getAdmin:\s*getPdpAdmin\s*\}\)/);
  });

  it('nennt die Bereitstellungsreihenfolge (Migration vor Function)', () => {
    expect(gwIndex).toMatch(/Migration muss VOR dieser Function bereitgestellt sein/);
  });
});

describe('Router-Default für max_tokens stimmt mit der Schätzung überein', () => {
  it('DEFAULT_MAX_OUTPUT_TOKENS == router.ts DEFAULTS.maxTokens', () => {
    const router = readFileSync(resolve(__dirname, '../../supabase/functions/_shared/aiGateway/router.ts'), 'utf8');
    const m = router.match(/maxTokens:\s*(\d+)/);
    expect(Number(m?.[1])).toBe(DEFAULT_MAX_OUTPUT_TOKENS);
  });
});

describe('estimateReservedTokens', () => {
  const r = (extra: Record<string, unknown> = {}) => ({
    feature: 'f', task_type: 'chat', model_profile: 'fast-local', input: 'x'.repeat(300), ...extra,
  }) as unknown as Parameters<typeof estimateReservedTokens>[0];

  it('Eingabe (Bytes/3, aufgerundet) + Zuschlag + max_tokens', () => {
    // 300 + 2 Trennzeichen = 302 Bytes → 101 Tokens
    expect(estimateReservedTokens(r({ max_tokens: 500 }), 'generate')).toBe(101 + RESERVATION_OVERHEAD_TOKENS + 500);
  });

  it('ohne max_tokens: Router-Default', () => {
    expect(estimateReservedTokens(r(), 'generate')).toBe(101 + RESERVATION_OVERHEAD_TOKENS + DEFAULT_MAX_OUTPUT_TOKENS);
  });

  it('embed: keine Ausgabe-Tokens', () => {
    expect(estimateReservedTokens(r({ max_tokens: 500 }), 'embed')).toBe(101 + RESERVATION_OVERHEAD_TOKENS);
  });

  it('Mehrbyte-Zeichen zählen nach UTF-8-Bytes (konservativ)', () => {
    const ascii = estimateReservedTokens(r({ input: 'a'.repeat(30), max_tokens: 1 }), 'generate');
    const umlaut = estimateReservedTokens(r({ input: 'ä'.repeat(30), max_tokens: 1 }), 'generate');
    expect(umlaut).toBeGreaterThan(ascii);
  });
});

// ── Kontingentregel (_shared/quotaRule.ts) und ihre Nutzung in usage.ts ──

const KEY = 'limit.ai_calls_monthly';

describe('quotaViolation (_shared/quotaRule.ts)', () => {
  it('unter dem Plan-Limit: keine Verletzung', () => {
    expect(quotaViolation({ entitlementKey: KEY, current: 10, delta: 1, planLimit: 2000, hardLimit: null })).toBeNull();
  });

  it('Plan-Limit erreicht: Verletzung mit Quelle plan', () => {
    expect(quotaViolation({ entitlementKey: KEY, current: 2000, delta: 1, planLimit: 2000, hardLimit: null }))
      .toMatchObject({ details: { entitlementKey: KEY, current: 2000, requested: 1, limit: 2000, source: 'plan' } });
  });

  it('-1 = unbegrenzt: keine Planprüfung', () => {
    expect(quotaViolation({ entitlementKey: KEY, current: 1e9, delta: 1, planLimit: -1, hardLimit: null })).toBeNull();
  });

  it('fehlender Schlüssel (null) = keine Plan-Prüfung (bewusst, D1=A, 05.12.2026)', () => {
    // Bewusst festgehalten: null heißt hier NICHT „kein Kontingent/gesperrt".
    expect(quotaViolation({ entitlementKey: KEY, current: 1e9, delta: 1, planLimit: null, hardLimit: null })).toBeNull();
  });

  it('fehlender Schlüssel = keine Plan-Prüfung (D1=A), globale hard_limit greift trotzdem', () => {
    expect(quotaViolation({ entitlementKey: KEY, current: 10, delta: 1, planLimit: null, hardLimit: 10 }))
      .toMatchObject({ details: { source: 'global', limit: 10 } });
  });

  it('0 = kein Kontingent: jede Buchung > 0 wird abgelehnt', () => {
    expect(quotaViolation({ entitlementKey: KEY, current: 0, delta: 1, planLimit: 0, hardLimit: null }))
      .toMatchObject({ details: { source: 'plan', limit: 0, current: 0, requested: 1 } });
  });

  it('unbrauchbare Zahlen → QuotaConfigError (fail-closed, nie „passt")', () => {
    const base = { entitlementKey: KEY, current: 0, delta: 1, planLimit: 10, hardLimit: null };
    for (const bad of [
      { current: Number.NaN },
      { current: -1 },
      { delta: Number.NaN },
      { planLimit: -5 },
      { planLimit: 1.5 },
      { planLimit: Number.NaN },
      { hardLimit: -1 },
      { hardLimit: Number.POSITIVE_INFINITY },
    ]) {
      expect(() => quotaViolation({ ...base, ...bad })).toThrow(QuotaConfigError);
    }
  });

  it('globale hard_limit greift unabhängig vom Plan', () => {
    expect(quotaViolation({ entitlementKey: KEY, current: 50, delta: 1, planLimit: -1, hardLimit: 50 }))
      .toMatchObject({ details: { source: 'global', limit: 50 } });
  });

  it('delta <= 0 wird nie gesperrt', () => {
    expect(quotaViolation({ entitlementKey: KEY, current: 5000, delta: 0, planLimit: 10, hardLimit: 10 })).toBeNull();
    expect(quotaViolation({ entitlementKey: KEY, current: 5000, delta: -3, planLimit: 10, hardLimit: 10 })).toBeNull();
  });
});

describe('usage.ts nutzt die Regel für Prüfung ohne Buchung und für consumeUsage', () => {
  const usage = readFileSync(resolve(__dirname, '../../supabase/functions/_shared/usage.ts'), 'utf8');

  it('assertWithinQuota wertet quotaViolation aus und wirft QUOTA_EXCEEDED', () => {
    const fn = usage.slice(usage.indexOf('export async function assertWithinQuota'), usage.indexOf('export async function consumeUsage'));
    expect(fn).toContain('quotaViolation(');
    expect(fn).toMatch(/throw new UsageError\(violation\.message,\s*'QUOTA_EXCEEDED'/);
    // Reine Prüfung: kein Insert in usage_events.
    expect(fn).not.toContain('usage_events');
  });

  it('consumeUsage prüft über assertWithinQuota VOR dem Insert', () => {
    const fn = usage.slice(usage.indexOf('export async function consumeUsage'));
    const check = fn.indexOf('assertWithinQuota(');
    const insert = fn.indexOf(".from('usage_events').insert");
    expect(check).toBeGreaterThan(-1);
    expect(insert).toBeGreaterThan(check);
  });
});

// ── Semantik-Tabelle: Antwort von tenant_entitlements() → Plan-Limit ──────

describe('planLimitFromResolver / hardLimitFromConfig', () => {
  const rows = [
    { key: 'limit.ai_calls_monthly', kind: 'limit', value: 2000 },
    { key: 'limit.ai_tokens_monthly', kind: 'limit', value: -1 },
    { key: 'limit.bots', kind: 'limit', value: 0 },
  ];

  it('n, -1, 0 werden unverändert geliefert', () => {
    expect(planLimitFromResolver(rows, 'limit.ai_calls_monthly')).toBe(2000);
    expect(planLimitFromResolver(rows, 'limit.ai_tokens_monthly')).toBe(-1);
    expect(planLimitFromResolver(rows, 'limit.bots')).toBe(0);
  });

  it('fehlender Schlüssel → null = keine Plan-Prüfung (bewusst, D1=A, 05.12.2026)', () => {
    expect(planLimitFromResolver(rows, 'limit.api_calls_monthly')).toBeNull();
    expect(planLimitFromResolver([], 'limit.ai_calls_monthly')).toBeNull();
  });

  it('unbrauchbare Antwort → QuotaConfigError', () => {
    expect(() => planLimitFromResolver(null, KEY)).toThrow(QuotaConfigError);
    expect(() => planLimitFromResolver({ key: KEY, value: 1 }, KEY)).toThrow(QuotaConfigError);
    expect(() => planLimitFromResolver([{ key: KEY, value: '2000' }], KEY)).toThrow(QuotaConfigError);
    expect(() => planLimitFromResolver([{ key: KEY, value: null }], KEY)).toThrow(QuotaConfigError);
    expect(() => planLimitFromResolver([{ key: KEY, value: -2 }], KEY)).toThrow(QuotaConfigError);
    expect(() => planLimitFromResolver([{ key: KEY, value: 1 }, { key: KEY, value: 2 }], KEY)).toThrow(QuotaConfigError);
  });

  it('hard_limit: keine Zeile/NULL → null, n >= 0 → n, sonst Fehler', () => {
    expect(hardLimitFromConfig(null)).toBeNull();
    expect(hardLimitFromConfig({ hard_limit: null })).toBeNull();
    expect(hardLimitFromConfig({ hard_limit: 0 })).toBe(0);
    expect(hardLimitFromConfig({ hard_limit: 50 })).toBe(50);
    expect(() => hardLimitFromConfig({ hard_limit: -1 })).toThrow(QuotaConfigError);
    expect(() => hardLimitFromConfig({ hard_limit: '50' })).toThrow(QuotaConfigError);
    expect(() => hardLimitFromConfig('x')).toThrow(QuotaConfigError);
  });
});

// ── usage.ts zur Laufzeit gegen eine Fake-DB ─────────────────────────────

// Laufzeit-Import über Pfad-Variable (Hausregel: usage.ts zieht einen
// jsr:-Typ-Import; zur Laufzeit ist er entfernt).
const USAGE_MODULE = '../../supabase/functions/_shared/usage.ts';
type UsageMod = {
  assertWithinQuota: (admin: unknown, tenantId: string, key: string, delta?: number) => Promise<unknown>;
  recordUsage: (admin: unknown, tenantId: string, key: string, delta?: number, meta?: Record<string, unknown>) => Promise<void>;
  UsageError: new (...a: unknown[]) => Error & { code: string; details?: Record<string, unknown> };
};
const usageMod = async () => (await import(/* @vite-ignore */ USAGE_MODULE)) as UsageMod;

interface FakeDbOpts {
  totals?: Record<string, number>;
  entitlements?: unknown;
  config?: Record<string, unknown>;
  failTotals?: boolean;
  failRpc?: boolean;
  failConfig?: boolean;
  failInsert?: boolean;
  /** Verzögert jede Lesung (für Parallelität). */
  readDelayMs?: number;
}

function fakeDb(o: FakeDbOpts) {
  const totals: Record<string, number> = { ...(o.totals ?? {}) };
  const inserts: Array<{ entitlement_key: string; delta: number }> = [];
  const delay = () => new Promise((r) => setTimeout(r, o.readDelayMs ?? 0));
  const err = (m: string) => ({ data: null, error: { message: m } });
  const admin = {
    rpc: async (name: string) => {
      await delay();
      if (name !== 'tenant_entitlements') return err('unknown rpc');
      if (o.failRpc) return err('resolver down');
      return { data: o.entitlements === undefined ? [] : o.entitlements, error: null };
    },
    from: (table: string) => {
      const filters: Record<string, unknown> = {};
      const chain = {
        select: () => chain,
        eq: (col: string, val: unknown) => { filters[col] = val; return chain; },
        maybeSingle: async () => {
          await delay();
          if (table === 'usage_totals') {
            if (o.failTotals) return err('totals down');
            const t = totals[String(filters.entitlement_key)];
            return { data: t === undefined ? null : { total: t }, error: null };
          }
          if (table === 'usage_limits_config') {
            if (o.failConfig) return err('config down');
            const c = o.config?.[String(filters.entitlement_key)];
            return { data: c ?? null, error: null };
          }
          return err('unknown table');
        },
        insert: async (row: { entitlement_key: string; delta: number }) => {
          if (o.failInsert) return { error: { message: 'insert down' } };
          inserts.push(row);
          totals[row.entitlement_key] = (totals[row.entitlement_key] ?? 0) + row.delta;
          return { error: null };
        },
      };
      return chain;
    },
  };
  return { admin, totals, inserts };
}

const ENT = (calls: number | null, tokens: number | null) => [
  ...(calls === null ? [] : [{ key: 'limit.ai_calls_monthly', kind: 'limit', value: calls }]),
  ...(tokens === null ? [] : [{ key: 'limit.ai_tokens_monthly', kind: 'limit', value: tokens }]),
];

describe('assertWithinQuota (usage.ts) — Semantik und Fail-closed', () => {
  it('innerhalb des Limits: kein Fehler', async () => {
    const { assertWithinQuota } = await usageMod();
    const db = fakeDb({ totals: { [KEY]: 5 }, entitlements: ENT(10, 100) });
    await expect(assertWithinQuota(db.admin, T1, KEY, 1)).resolves.toBeTruthy();
  });

  it('Limit erreicht → UsageError QUOTA_EXCEEDED', async () => {
    const { assertWithinQuota } = await usageMod();
    const db = fakeDb({ totals: { [KEY]: 10 }, entitlements: ENT(10, 100) });
    await expect(assertWithinQuota(db.admin, T1, KEY, 1)).rejects.toMatchObject({ code: 'QUOTA_EXCEEDED' });
  });

  it('0 → QUOTA_EXCEEDED schon beim ersten Aufruf', async () => {
    const { assertWithinQuota } = await usageMod();
    const db = fakeDb({ entitlements: ENT(0, 0) });
    await expect(assertWithinQuota(db.admin, T1, KEY, 1)).rejects.toMatchObject({ code: 'QUOTA_EXCEEDED' });
  });

  it('fehlender Schlüssel = keine Plan-Prüfung (bewusst, D1=A, 05.12.2026)', async () => {
    const { assertWithinQuota } = await usageMod();
    const db = fakeDb({ totals: { [KEY]: 1e6 }, entitlements: ENT(null, null) });
    await expect(assertWithinQuota(db.admin, T1, KEY, 1)).resolves.toBeTruthy();
  });

  it.each([
    ['usage_totals-Fehler', { failTotals: true }],
    ['tenant_entitlements-Fehler', { failRpc: true }],
    ['usage_limits_config-Fehler', { failConfig: true }],
    ['Resolver liefert keine Zeilenmenge', { entitlements: null }],
    ['Resolver liefert ungültigen Wert', { entitlements: [{ key: KEY, kind: 'limit', value: 'viel' }] }],
    ['ungültige hard_limit', { entitlements: ENT(10, 10), config: { [KEY]: { hard_limit: -3 } } }],
  ] as Array<[string, FakeDbOpts]>)('%s → UsageError INTERNAL (fail-closed)', async (_label: string, opts: FakeDbOpts) => {
    const { assertWithinQuota } = await usageMod();
    const db = fakeDb(opts);
    await expect(assertWithinQuota(db.admin, T1, KEY, 1)).rejects.toMatchObject({ code: 'INTERNAL' });
  });
});

// ── createGatewayQuotaReservation (ai-gateway/quota.ts) ──────────────────

interface RpcCall { fn: string; args: Record<string, unknown> }

function fakeRpc(answer: (c: RpcCall) => { data: unknown; error: { message: string } | null }) {
  const calls: RpcCall[] = [];
  const admin = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      const c = { fn, args };
      calls.push(c);
      return answer(c);
    },
  };
  return { admin, calls };
}

const Q: QuotaCheck = {
  tenantId: T1, path: 'user', userId: 'u1', internalCaller: null, feature: 'f', route: '/',
  requestId: 'req-1', calls: 1, tokens: 500,
};
const S: QuotaSettlement = {
  tenantId: T1, path: 'user', userId: 'u1', internalCaller: null, feature: 'f', route: '/',
  requestId: 'req-1', calls: 1, tokens: 321,
};

describe('createGatewayQuotaReservation', () => {
  it('Metriken bleiben limit.ai_calls_monthly und limit.ai_tokens_monthly', () => {
    expect([...GATEWAY_QUOTA_KEYS]).toEqual(['limit.ai_calls_monthly', 'limit.ai_tokens_monthly']);
  });

  it('reserve ruft ai_quota_reserve mit Mandant, Request-ID, Mengen und Ablaufzeit', async () => {
    const db = fakeRpc(() => ({ data: [{ decision: 'allow' }], error: null }));
    const q = createGatewayQuotaReservation({ getAdmin: async () => db.admin });
    await expect(q.checkQuota(Q)).resolves.toEqual({ ok: true });
    expect(db.calls).toHaveLength(1);
    expect(db.calls[0]).toMatchObject({
      fn: 'ai_quota_reserve',
      args: {
        p_tenant_id: T1, p_request_id: 'req-1', p_calls: 1, p_tokens: 500,
        p_ttl_seconds: RESERVATION_TTL_SECONDS,
        p_metadata: { source: 'ai-gateway', route: '/', feature: 'f', path: 'user', user_id: 'u1' },
      },
    });
  });

  it('deny → 402 QUOTA_EXCEEDED mit Details', async () => {
    const db = fakeRpc(() => ({
      data: [{ decision: 'deny', reason: 'plan', metric: 'limit.ai_tokens_monthly', current_total: 900, open_reserved: 50, requested: 500, limit_value: 1000, limit_source: 'plan' }],
      error: null,
    }));
    const q = createGatewayQuotaReservation({ getAdmin: async () => db.admin });
    await expect(q.checkQuota(Q)).resolves.toMatchObject({
      ok: false, status: 402, code: 'QUOTA_EXCEEDED',
      details: { entitlementKey: 'limit.ai_tokens_monthly', current: 900, reserved: 50, requested: 500, limit: 1000, source: 'plan' },
    });
  });

  it('existing → 409 DUPLICATE_REQUEST_ID', async () => {
    const db = fakeRpc(() => ({ data: [{ decision: 'existing', reason: 'settled' }], error: null }));
    const q = createGatewayQuotaReservation({ getAdmin: async () => db.admin });
    await expect(q.checkQuota(Q)).resolves.toMatchObject({ ok: false, status: 409, code: 'DUPLICATE_REQUEST_ID' });
  });

  it.each([
    ['DB-Fehler', () => ({ data: null, error: { message: 'connection refused' } })],
    ['keine Zeile', () => ({ data: [], error: null })],
    ['unbekannte Entscheidung', () => ({ data: [{ decision: 'maybe' }], error: null })],
    ['Konfigurationsfehler (RAISE in der RPC)', () => ({ data: null, error: { message: 'ai_quota_reserve: invalid plan limit' } })],
  ] as Array<[string, () => { data: unknown; error: { message: string } | null }]>)('%s → wirft (Handler: 503), nie ok', async (_l: string, answer: () => { data: unknown; error: { message: string } | null }) => {
    const db = fakeRpc(answer);
    const q = createGatewayQuotaReservation({ getAdmin: async () => db.admin });
    await expect(q.checkQuota(Q)).rejects.toThrow();
  });

  it('kein Admin-Client → wirft', async () => {
    const q = createGatewayQuotaReservation({ getAdmin: async () => null });
    await expect(q.checkQuota(Q)).rejects.toThrow(/quota admin client not configured/);
  });

  it('ohne Mandant, ohne Request-ID oder mit ungültiger Menge → wirft, ohne RPC', async () => {
    const db = fakeRpc(() => ({ data: [{ decision: 'allow' }], error: null }));
    const q = createGatewayQuotaReservation({ getAdmin: async () => db.admin });
    await expect(q.checkQuota({ ...Q, tenantId: '' })).rejects.toThrow(/without tenant/);
    await expect(q.checkQuota({ ...Q, requestId: '' })).rejects.toThrow(/request id/);
    await expect(q.checkQuota({ ...Q, tokens: -1 })).rejects.toThrow(/invalid amounts/);
    await expect(q.checkQuota({ ...Q, tokens: 1.5 })).rejects.toThrow(/invalid amounts/);
    await expect(q.checkQuota({ ...Q, tokens: 2 ** 31 })).rejects.toThrow(/invalid amounts/);
    expect(db.calls).toHaveLength(0);
  });

  it('settle ruft ai_quota_settle mit echtem Verbrauch; already_settled ist ok', async () => {
    let decision = 'settled';
    const db = fakeRpc(() => ({ data: [{ decision, booked_calls: 1, booked_tokens: 321 }], error: null }));
    const q = createGatewayQuotaReservation({ getAdmin: async () => db.admin });
    await q.settleQuota(S);
    expect(db.calls[0]).toMatchObject({ fn: 'ai_quota_settle', args: { p_tenant_id: T1, p_request_id: 'req-1', p_calls: 1, p_tokens: 321 } });
    decision = 'already_settled';
    await expect(q.settleQuota(S)).resolves.toBeUndefined();
    decision = 'released';
    await expect(q.settleQuota(S)).rejects.toThrow(/released/);
    decision = 'not_found';
    await expect(q.settleQuota(S)).rejects.toThrow(/not_found/);
  });

  it('release ruft ai_quota_release; already_released ist ok, sonst Alarm', async () => {
    let decision = 'released';
    const db = fakeRpc(() => ({ data: [{ decision }], error: null }));
    const q = createGatewayQuotaReservation({ getAdmin: async () => db.admin });
    await q.releaseQuota({ tenantId: T1, requestId: 'req-1', reason: 'MODEL_ERROR' });
    expect(db.calls[0]).toMatchObject({ fn: 'ai_quota_release', args: { p_tenant_id: T1, p_request_id: 'req-1', p_reason: 'MODEL_ERROR' } });
    decision = 'already_released';
    await expect(q.releaseQuota({ tenantId: T1, requestId: 'req-1', reason: 'x' })).resolves.toBeUndefined();
    decision = 'already_settled';
    await expect(q.releaseQuota({ tenantId: T1, requestId: 'req-1', reason: 'x' })).rejects.toThrow(/already_settled/);
  });
});

// ── Ende-zu-Ende: Handler + echte quota.ts + Fake-RPC ────────────────────
//
// Die Fake-RPC bildet die SQL-Entscheidung nach (serialisiert wie unter
// pg_advisory_xact_lock). Sie beweist die Verdrahtung, nicht die Sperre —
// die beweist ai-quota-reservations.db.test.ts gegen echtes Postgres.

function serializedQuotaDb(o: { callsLimit: number; callsUsed: number; fail?: boolean }) {
  const rows = new Map<string, { status: string; calls: number }>();
  const rpcCalls: string[] = [];
  let used = o.callsUsed;
  let chain: Promise<unknown> = Promise.resolve();
  const admin = {
    rpc: (fn: string, a: Record<string, unknown>) => {
      rpcCalls.push(fn);
      const run = async () => {
        await new Promise((r) => setTimeout(r, 1));
        if (o.fail) return { data: null, error: { message: 'db down' } };
        const id = String(a.p_request_id);
        if (fn === 'ai_quota_reserve') {
          if (rows.has(id)) return { data: [{ decision: 'existing', reason: rows.get(id)!.status }], error: null };
          const open = [...rows.values()].filter((r) => r.status === 'reserved').reduce((n, r) => n + r.calls, 0);
          if (used + open + Number(a.p_calls) > o.callsLimit) {
            return { data: [{ decision: 'deny', metric: 'limit.ai_calls_monthly', current_total: used, open_reserved: open, requested: a.p_calls, limit_value: o.callsLimit, limit_source: 'plan' }], error: null };
          }
          rows.set(id, { status: 'reserved', calls: Number(a.p_calls) });
          return { data: [{ decision: 'allow' }], error: null };
        }
        const r = rows.get(id);
        if (fn === 'ai_quota_settle') {
          if (!r) return { data: [{ decision: 'not_found' }], error: null };
          if (r.status !== 'reserved') return { data: [{ decision: r.status === 'settled' ? 'already_settled' : 'released' }], error: null };
          r.status = 'settled';
          used += Number(a.p_calls);
          return { data: [{ decision: 'settled' }], error: null };
        }
        if (fn === 'ai_quota_release') {
          if (!r) return { data: [{ decision: 'not_found' }], error: null };
          if (r.status !== 'reserved') return { data: [{ decision: r.status === 'settled' ? 'already_settled' : 'already_released' }], error: null };
          r.status = 'released';
          return { data: [{ decision: 'released' }], error: null };
        }
        return { data: null, error: { message: 'unknown rpc' } };
      };
      const p = chain.then(run);
      chain = p.catch(() => {});
      return p;
    },
  };
  return { admin, rows, rpcCalls, used: () => used };
}

function e2e(db: ReturnType<typeof serializedQuotaDb> | null, killSwitch?: () => Promise<'active' | 'disabled'>) {
  let providerCalls = 0;
  const evidence: string[] = [];
  const bookings: UsageBooking[] = [];
  const gateway: GatewayLike = {
    health: async () => ({ ok: true }),
    generate: async () => {
      providerCalls += 1;
      await new Promise((r) => setTimeout(r, 5));
      return { provider: 'ollama', model: 'm', output: 'ok', usage: { input_tokens: 3, output_tokens: 4 } };
    },
    extractJson: async () => ({ output: {} }),
    embed: async () => ({ output: [] }),
    async *generateStream() { yield { event: 'done' }; },
  };
  const q = createGatewayQuotaReservation({ getAdmin: async () => (db ? db.admin : null) });
  const handler = createAiGatewayHandler({
    env: () => undefined,
    requireAuthAndTenant: fakeAuth,
    gateBuilder: async () => null,
    buildGateway: async () => gateway,
    pdpCheck: async () => null,
    providerTarget: () => ({ provider: 'ollama', localRegion: 'eu' }),
    anonAuditLog: async () => null,
    log: () => {},
    recordEvidence: async (e) => { evidence.push(e.event_type); },
    recordUsage: async (b) => { bookings.push(b); },
    ...(killSwitch ? { checkKillSwitch: killSwitch } : {}),
    checkQuota: q.checkQuota,
    settleQuota: q.settleQuota,
    releaseQuota: q.releaseQuota,
  });
  return { handler, providerCalls: () => providerCalls, evidence, bookings };
}

describe('Ende-zu-Ende: keine Provider-Ausführung bei Ablehnung', () => {
  it('DB-Fehler in der Reservierung → 503 QUOTA_CHECK_UNAVAILABLE, kein Provider, nur ai:call_blocked', async () => {
    const t = e2e(serializedQuotaDb({ callsLimit: 10, callsUsed: 0, fail: true }));
    const res = await t.handler(opReq(base, user));
    expect(res.status).toBe(503);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('QUOTA_CHECK_UNAVAILABLE');
    expect(t.providerCalls()).toBe(0);
    expect(t.evidence).toEqual(['ai:call_blocked']);
  });

  it('kein Admin-Client → 503, kein Provider', async () => {
    const t = e2e(null);
    const res = await t.handler(opReq(base, user));
    expect(res.status).toBe(503);
    expect(t.providerCalls()).toBe(0);
  });

  it('Kontingent erschöpft → 402, kein Provider, keine Buchung', async () => {
    const db = serializedQuotaDb({ callsLimit: 10, callsUsed: 10 });
    const t = e2e(db);
    const res = await t.handler(opReq(base, user));
    expect(res.status).toBe(402);
    expect(t.providerCalls()).toBe(0);
    expect(db.used()).toBe(10);
  });

  it('Not-Aus (CP-02) greift VOR ai_quota_reserve: gesperrt → 403 ohne Reservierung und Provider', async () => {
    const db = serializedQuotaDb({ callsLimit: 10, callsUsed: 0 });
    const t = e2e(db, async () => 'disabled');
    const res = await t.handler(opReq(base, user));
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('AGENT_DISABLED');
    expect(db.rpcCalls).toEqual([]);
    expect(db.rows.size).toBe(0);
    expect(t.providerCalls()).toBe(0);
    expect(t.evidence).toEqual(['ai:call_blocked']);
  });

  it('Not-Aus nicht lesbar → 503 ohne Reservierung (fail-closed)', async () => {
    const db = serializedQuotaDb({ callsLimit: 10, callsUsed: 0 });
    const t = e2e(db, async () => { throw new Error('db down'); });
    const res = await t.handler(opReq(base, user));
    expect(res.status).toBe(503);
    expect(db.rpcCalls).toEqual([]);
    expect(t.providerCalls()).toBe(0);
  });

  it('Not-Aus aktiv → Reservierung und settle wie gehabt', async () => {
    const db = serializedQuotaDb({ callsLimit: 10, callsUsed: 0 });
    const t = e2e(db, async () => 'active');
    const res = await t.handler(opReq(base, user));
    expect(res.status).toBe(200);
    expect(db.rpcCalls).toEqual(['ai_quota_reserve', 'ai_quota_settle']);
  });

  it('parallele Aufrufe bei Rest 1: genau einer läuft, die anderen 402 ohne Provider', async () => {
    const db = serializedQuotaDb({ callsLimit: 10, callsUsed: 9 });
    const t = e2e(db);
    const results = await Promise.all(Array.from({ length: 8 }, () => t.handler(opReq(base, user))));
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 402, 402, 402, 402, 402, 402, 402]);
    expect(t.providerCalls()).toBe(1);
    expect(db.used()).toBe(10);
    expect(t.bookings).toHaveLength(0); // gebucht hat settle, nicht recordUsage
  });

  it('gleiche Request-ID zweimal: eine Reservierung, zweiter Aufruf 409 ohne Provider', async () => {
    const db = serializedQuotaDb({ callsLimit: 10, callsUsed: 0 });
    const t = e2e(db);
    const first = await t.handler(opReq({ ...base, trace_id: 'same' }, user));
    const second = await t.handler(opReq({ ...base, trace_id: 'same' }, user));
    expect(first.status).toBe(200);
    expect(second.status).toBe(409);
    expect(t.providerCalls()).toBe(1);
    expect(db.rows.size).toBe(1);
    expect(db.used()).toBe(1);
  });
});
