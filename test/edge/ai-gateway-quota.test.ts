// M1 CP-01: Vorab-Kontingentprüfung im ai-gateway VOR Evidence-Reservierung
// und Provider-Aufruf. Vorher wurde nur nach dem Aufruf gebucht (recordUsage),
// ein Mandant über seinem Monatskontingent bekam weiter Antworten.
//
// KEINE harte Budgetgarantie: Prüfung und Buchung sind nicht atomar, es gibt
// keine Reservierung und keinen Idempotenzschlüssel. Der Test „parallele
// Aufrufe" unten hält diese Grenze ausdrücklich fest (Entscheidung D2).
//
// Geprüft:
//   - überschritten → 402 QUOTA_EXCEEDED, kein Provider, keine Buchung,
//     Evidence nur `ai:call_blocked` (kein `ai:call_started`)
//   - Prüffehler / unklare Antwort → 503 QUOTA_CHECK_UNAVAILABLE (fail-closed)
//   - Mandant der Prüfung kommt aus dem Principal, nie aus dem Body
//   - Service-Pfad ohne Mandant: keine Prüfung (wie keine Buchung)
//   - beide Routen und der Stream-Pfad
//   - index.ts verdrahtet die Prüfung (ai-gateway/quota.ts); assertWithinQuota
//     (usage.ts) setzt dieselbe Regel wie consumeUsage um (reine Regel in
//     _shared/quotaRule.ts). usage.ts importiert `jsr:` (nur als Typ) und wird
//     deshalb zur Laufzeit über eine Pfad-Variable geladen (Hausregel, vgl.
//     ai-cost-ledger-fail-closed.test.ts), nicht ins TS-Programm gezogen.
//   - Semantik fehlender Schlüssel / -1 / 0 / n und Fail-closed bei DB-/
//     Konfigurationsfehlern bis zur 503-Antwort ohne Provider-Aufruf.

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
  type UsageBooking,
  type VerifiedAuth,
} from '../../supabase/functions/ai-gateway/handler.ts';
import { mintTenantAssertion, TENANT_ASSERTION_HEADER } from '../../supabase/functions/_shared/aiGateway/serviceTenant.ts';
import {
  hardLimitFromConfig,
  planLimitFromResolver,
  QuotaConfigError,
  quotaViolation,
} from '../../supabase/functions/_shared/quotaRule.ts';
import { createGatewayQuotaCheck, GATEWAY_QUOTA_KEYS } from '../../supabase/functions/ai-gateway/quota.ts';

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

type QuotaMode = 'ok' | 'exceeded' | 'throws' | 'invalid' | 'absent';

function harness(mode: QuotaMode = 'ok') {
  const checks: QuotaCheck[] = [];
  const bookings: UsageBooking[] = [];
  const evidence: AiEvidenceEventInsert[] = [];
  const order: string[] = [];
  let providerCalls = 0;
  const reply = async () => {
    providerCalls += 1;
    order.push('provider');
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
      yield { event: 'done', usage: { total_tokens: 7 } };
    },
  };
  const deps: GatewayHandlerDeps = {
    env: (n) => (n === 'AI_GATEWAY_INTERNAL_KEY' ? INTERNAL_KEY : n === 'AI_GATEWAY_TENANT_SIGNING_KEY' ? TENANT_SIGNING_KEY : undefined),
    requireAuthAndTenant: fakeAuth,
    gateBuilder: async () => null,
    buildGateway: async () => gateway,
    pdpCheck: async () => { order.push('pdp'); return null; },
    providerTarget: () => ({ provider: 'ollama', localRegion: 'eu' }),
    anonAuditLog: async () => null,
    log: () => {},
    recordEvidence: async (e) => { order.push(e.event_type); evidence.push(e); },
    recordUsage: async (b) => { bookings.push(b); },
    ...(mode === 'absent' ? {} : {
      checkQuota: async (q: QuotaCheck): Promise<QuotaDecision> => {
        order.push('quota');
        checks.push(q);
        if (mode === 'throws') throw new Error('db down');
        if (mode === 'invalid') return undefined as unknown as QuotaDecision;
        return mode === 'exceeded' ? EXCEEDED : { ok: true };
      },
    }),
  };
  return {
    handler: createAiGatewayHandler(deps),
    checks,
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
  it('innerhalb des Kontingents: Verhalten unverändert (200, Buchung, Evidence started+call)', async () => {
    const h = harness('ok');
    const res = await h.handler(opReq(base, user));
    expect(res.status).toBe(200);
    expect(h.providerCalls()).toBe(1);
    expect(h.bookings).toHaveLength(1);
    expect(h.evidence.map((e) => e.event_type)).toEqual(['ai:call_started', 'ai:call']);
  });

  it('Reihenfolge: PDP → Kontingent → Evidence-Reservierung → Provider', async () => {
    const h = harness('ok');
    await h.handler(opReq(base, user));
    expect(h.order.slice(0, 4)).toEqual(['pdp', 'quota', 'ai:call_started', 'provider']);
  });

  it('Mandant der Prüfung kommt aus der Auth, nicht aus Body-Feldern', async () => {
    const h = harness('ok');
    await h.handler(opReq({ ...base, user_id: 'spoofed', tenant: T2 }, user));
    expect(h.checks).toEqual([{
      tenantId: T1, path: 'user', userId: 'u1', internalCaller: null,
      feature: 'governance_ai_workspace', route: '/',
    }]);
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

describe('ai-gateway index.ts verdrahtet die Vorab-Kontingentprüfung', () => {
  const gwIndex = readFileSync(resolve(__dirname, '../../supabase/functions/ai-gateway/index.ts'), 'utf8');

  it('übergibt checkQuota an den Handler', () => {
    expect(gwIndex).toMatch(/checkQuota:\s*checkGatewayQuota/);
  });

  it('nutzt createGatewayQuotaCheck mit assertWithinQuota und echter QUOTA_EXCEEDED-Erkennung', () => {
    expect(gwIndex).toContain(`from '../_shared/usage.ts'`);
    expect(gwIndex).toContain(`from './quota.ts'`);
    expect(gwIndex).toMatch(/createGatewayQuotaCheck\(\{\s*getAdmin:\s*getPdpAdmin,\s*assertWithinQuota,/);
    expect(gwIndex).toMatch(/e instanceof UsageError && e\.code === 'QUOTA_EXCEEDED'/);
  });

  it('Kommentar behauptet keine harte Budgetgarantie', () => {
    expect(gwIndex).toMatch(/KEINE harte Budgetgarantie/);
    expect(gwIndex).not.toMatch(/Kontingentsperre/);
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

// ── createGatewayQuotaCheck (ai-gateway/quota.ts) ────────────────────────

async function realQuotaCheck(db: ReturnType<typeof fakeDb> | null) {
  const { assertWithinQuota, UsageError } = await usageMod();
  return createGatewayQuotaCheck({
    getAdmin: async () => (db ? db.admin : null),
    assertWithinQuota,
    isQuotaExceeded: (e): e is { details?: Record<string, unknown> } =>
      e instanceof UsageError && (e as { code?: string }).code === 'QUOTA_EXCEEDED',
  });
}

const Q: QuotaCheck = { tenantId: T1, path: 'user', userId: 'u1', internalCaller: null, feature: 'f', route: '/' };

describe('createGatewayQuotaCheck', () => {
  it('prüft genau limit.ai_calls_monthly und limit.ai_tokens_monthly', () => {
    expect([...GATEWAY_QUOTA_KEYS]).toEqual(['limit.ai_calls_monthly', 'limit.ai_tokens_monthly']);
  });

  it('beide passen → ok', async () => {
    const check = await realQuotaCheck(fakeDb({ totals: { 'limit.ai_calls_monthly': 1, 'limit.ai_tokens_monthly': 10 }, entitlements: ENT(10, 100) }));
    await expect(check(Q)).resolves.toEqual({ ok: true });
  });

  it('Aufrufe erschöpft → 402 QUOTA_EXCEEDED mit Details', async () => {
    const check = await realQuotaCheck(fakeDb({ totals: { 'limit.ai_calls_monthly': 10 }, entitlements: ENT(10, 100) }));
    await expect(check(Q)).resolves.toMatchObject({
      ok: false, status: 402, code: 'QUOTA_EXCEEDED',
      details: { entitlementKey: 'limit.ai_calls_monthly', limit: 10, source: 'plan' },
    });
  });

  it('Tokens erschöpft → 402 QUOTA_EXCEEDED', async () => {
    const check = await realQuotaCheck(fakeDb({ totals: { 'limit.ai_tokens_monthly': 100 }, entitlements: ENT(10, 100) }));
    await expect(check(Q)).resolves.toMatchObject({ ok: false, status: 402, details: { entitlementKey: 'limit.ai_tokens_monthly' } });
  });

  it('DB-Fehler → wirft (Handler: 503), nie ok', async () => {
    const check = await realQuotaCheck(fakeDb({ failRpc: true }));
    await expect(check(Q)).rejects.toMatchObject({ code: 'INTERNAL' });
  });

  it('kein Admin-Client → wirft', async () => {
    const check = await realQuotaCheck(null);
    await expect(check(Q)).rejects.toThrow(/quota admin client not configured/);
  });

  it('ohne Mandant → wirft (statt still durchzulassen)', async () => {
    const check = await realQuotaCheck(fakeDb({ entitlements: ENT(10, 10) }));
    await expect(check({ ...Q, tenantId: '' })).rejects.toThrow(/without tenant/);
  });
});

// ── Ende-zu-Ende: Handler + echte Prüfung + Fake-DB ──────────────────────

function e2e(db: ReturnType<typeof fakeDb> | null, check?: (q: QuotaCheck) => Promise<QuotaDecision>) {
  let providerCalls = 0;
  const evidence: string[] = [];
  const gateway: GatewayLike = {
    health: async () => ({ ok: true }),
    generate: async () => {
      providerCalls += 1;
      return { provider: 'ollama', model: 'm', output: 'ok', usage: { input_tokens: 3, output_tokens: 4 } };
    },
    extractJson: async () => ({ output: {} }),
    embed: async () => ({ output: [] }),
    async *generateStream() { yield { event: 'done' }; },
  };
  const handlerP = (async () => createAiGatewayHandler({
    env: () => undefined,
    requireAuthAndTenant: fakeAuth,
    gateBuilder: async () => null,
    buildGateway: async () => gateway,
    pdpCheck: async () => null,
    providerTarget: () => ({ provider: 'ollama', localRegion: 'eu' }),
    anonAuditLog: async () => null,
    log: () => {},
    recordEvidence: async (e) => { evidence.push(e.event_type); },
    recordUsage: async (b) => {
      if (!db) return;
      const { recordUsage } = await usageMod();
      await recordUsage(db.admin, b.tenantId, 'limit.ai_calls_monthly', 1);
      if (b.tokens > 0) await recordUsage(db.admin, b.tenantId, 'limit.ai_tokens_monthly', b.tokens);
    },
    checkQuota: check ?? (await realQuotaCheck(db)),
  }))();
  return { handlerP, providerCalls: () => providerCalls, evidence };
}

describe('Ende-zu-Ende: keine Provider-Ausführung bei Ablehnung', () => {
  it('DB-Fehler in der Prüfung → 503 QUOTA_CHECK_UNAVAILABLE, kein Provider, nur ai:call_blocked', async () => {
    const t = e2e(fakeDb({ failTotals: true }));
    const res = await (await t.handlerP)(opReq(base, user));
    expect(res.status).toBe(503);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('QUOTA_CHECK_UNAVAILABLE');
    expect(t.providerCalls()).toBe(0);
    expect(t.evidence).toEqual(['ai:call_blocked']);
  });

  it('Konfigurationsfehler (ungültiger Plan-Wert) → 503, kein Provider', async () => {
    const t = e2e(fakeDb({ entitlements: [{ key: 'limit.ai_calls_monthly', kind: 'limit', value: -7 }] }));
    const res = await (await t.handlerP)(opReq(base, user));
    expect(res.status).toBe(503);
    expect(t.providerCalls()).toBe(0);
  });

  it('kein Admin-Client → 503, kein Provider', async () => {
    const t = e2e(null);
    const res = await (await t.handlerP)(opReq(base, user));
    expect(res.status).toBe(503);
    expect(t.providerCalls()).toBe(0);
  });

  it('Kontingent erschöpft → 402, kein Provider, keine Buchung', async () => {
    const db = fakeDb({ totals: { 'limit.ai_calls_monthly': 10 }, entitlements: ENT(10, 1000) });
    const t = e2e(db);
    const res = await (await t.handlerP)(opReq(base, user));
    expect(res.status).toBe(402);
    expect(t.providerCalls()).toBe(0);
    expect(db.inserts).toHaveLength(0);
  });

  it('Plan 0 (kein Kontingent) → 402, kein Provider', async () => {
    const t = e2e(fakeDb({ entitlements: ENT(0, 0) }));
    const res = await (await t.handlerP)(opReq(base, user));
    expect(res.status).toBe(402);
    expect(t.providerCalls()).toBe(0);
  });

  it('fehlender Schlüssel = keine Plan-Prüfung (bewusst, D1=A, 05.12.2026): Plan starter → Aufruf läuft und wird gebucht', async () => {
    const db = fakeDb({ entitlements: [] });
    const t = e2e(db);
    const res = await (await t.handlerP)(opReq(base, user));
    expect(res.status).toBe(200);
    expect(t.providerCalls()).toBe(1);
    expect(db.totals['limit.ai_calls_monthly']).toBe(1);
    expect(db.totals['limit.ai_tokens_monthly']).toBe(7);
  });
});

describe('Dokumentierte Grenze: keine harte Budgetgarantie (Entscheidung D2)', () => {
  // Charakterisierungstest: hält das Ist fest, damit niemand die Vorab-
  // Prüfung für eine Reservierung hält. Mit einer atomaren Reservierungs-
  // RPC (D2) muss dieser Test umgedreht werden: dann darf bei Rest 1 genau
  // EIN Aufruf durchgehen.
  it('parallele Aufrufe bei Rest 1: alle bestehen die Prüfung, das Limit wird überschritten', async () => {
    const db = fakeDb({ totals: { 'limit.ai_calls_monthly': 9 }, entitlements: ENT(10, -1), readDelayMs: 5 });
    const t = e2e(db);
    const handler = await t.handlerP;
    const results = await Promise.all(Array.from({ length: 5 }, () => handler(opReq(base, user))));
    expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    expect(t.providerCalls()).toBe(5);
    expect(db.totals['limit.ai_calls_monthly']).toBe(14); // > 10: Überschreitung
  });

  it('Token-Limit: Prüfung mit +1 lässt einen Aufruf zu, dessen Verbrauch das Limit überschreitet', async () => {
    const db = fakeDb({ totals: { 'limit.ai_tokens_monthly': 99 }, entitlements: ENT(-1, 100) });
    const t = e2e(db);
    const res = await (await t.handlerP)(opReq(base, user));
    expect(res.status).toBe(200);
    expect(db.totals['limit.ai_tokens_monthly']).toBe(106); // 99 + 7 > 100
  });
});
