// M1 CP-01: Kontingentsperre im ai-gateway VOR Evidence-Reservierung und
// Provider-Aufruf. Vorher wurde nur nach dem Aufruf gebucht (recordUsage),
// ein Mandant über seinem Monatskontingent bekam weiter Antworten.
//
// Geprüft:
//   - überschritten → 402 QUOTA_EXCEEDED, kein Provider, keine Buchung,
//     Evidence nur `ai:call_blocked` (kein `ai:call_started`)
//   - Prüffehler / unklare Antwort → 503 QUOTA_CHECK_UNAVAILABLE (fail-closed)
//   - Mandant der Prüfung kommt aus dem Principal, nie aus dem Body
//   - Service-Pfad ohne Mandant: keine Prüfung (wie keine Buchung)
//   - beide Routen und der Stream-Pfad
//   - index.ts verdrahtet die Prüfung; assertWithinQuota (usage.ts) setzt
//     dieselbe Regel wie consumeUsage um (reine Regel in _shared/quotaRule.ts;
//     usage.ts selbst importiert `jsr:` und bleibt ausserhalb des TS-Programms).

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
import { quotaViolation } from '../../supabase/functions/_shared/quotaRule.ts';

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

describe('ai-gateway — Kontingentsperre (M1 CP-01)', () => {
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

describe('ai-gateway index.ts verdrahtet die Kontingentsperre', () => {
  const gwIndex = readFileSync(resolve(__dirname, '../../supabase/functions/ai-gateway/index.ts'), 'utf8');

  it('übergibt checkQuota an den Handler', () => {
    expect(gwIndex).toMatch(/checkQuota:\s*checkGatewayQuota/);
  });

  it('prüft Aufrufe und Tokens über assertWithinQuota und meldet 402', () => {
    expect(gwIndex).toContain(`from '../_shared/usage.ts'`);
    expect(gwIndex).toMatch(/assertWithinQuota\(admin,\s*q\.tenantId,\s*'limit\.ai_calls_monthly',\s*1\)/);
    expect(gwIndex).toMatch(/assertWithinQuota\(admin,\s*q\.tenantId,\s*'limit\.ai_tokens_monthly',\s*1\)/);
    expect(gwIndex).toMatch(/status:\s*402/);
  });

  it('ohne Admin-Client wirft die Prüfung (→ 503 im Handler), statt durchzulassen', () => {
    expect(gwIndex).toMatch(/quota admin client not configured/);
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

  it('-1 = unbegrenzt, null (kein Eintrag) = kein Kontingent', () => {
    expect(quotaViolation({ entitlementKey: KEY, current: 1e9, delta: 1, planLimit: -1, hardLimit: null })).toBeNull();
    expect(quotaViolation({ entitlementKey: KEY, current: 1e9, delta: 1, planLimit: null, hardLimit: null })).toBeNull();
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
