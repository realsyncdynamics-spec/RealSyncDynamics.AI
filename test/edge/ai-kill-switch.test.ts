/**
 * S3 (docs/architecture/runtime-security-plan-2026-12.md) — KI-Kill-Switch.
 * Bewiesen: fail-closed bei Fehler/Timeout/unklarer Antwort; Mandanten- und
 * globaler Schalter blockieren runAiTool VOR Budgetreservierung und
 * Anbieteraufruf; ai-gateway blockiert VOR PDP, Evidence und Provider.
 * NICHT bewiesen: SQL-Funktion ai_execution_allowed (braucht Datenbank;
 * Migration ist vorbereitet, nicht ausgeführt).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkAiExecutionAllowed, killSwitchErrorOf } from '../../supabase/functions/_shared/ai-kill-switch.ts';
import {
  createAiGatewayHandler,
  type GatewayHandlerDeps,
  type GatewayLike,
  type VerifiedAuth,
} from '../../supabase/functions/ai-gateway/handler.ts';

const callProvider = vi.fn();
// S10: runAiTool fragt jetzt den PDP (aiToolPep.ts). Hier eine erlaubende
// Entscheidung, damit diese Tests weiter nur ihr eigenes Thema prüfen.
vi.mock('../../supabase/functions/_shared/pdp/decide.ts', () => ({
  decide: async () => ({ decision: 'allow', reasons: [], matched_policy_ids: [], primary_policy_id: null, snapshot_version: 'test' }),
}));
vi.mock('../../supabase/functions/_shared/providers.ts', () => {
  class ProviderError extends Error {
    code: string;
    constructor(message: string, code = 'PROVIDER_ERROR') { super(message); this.code = code; }
  }
  return { callProvider: (...a: unknown[]) => callProvider(...a), ProviderError };
});
vi.mock('../../supabase/functions/_shared/entitlements.ts', () => ({
  gateFeature: vi.fn(async () => undefined),
  EntitlementError: class extends Error { code = 'X'; },
}));
vi.mock('../../supabase/functions/_shared/providerCost.ts', () => ({
  NO_USAGE: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  providerCostUsd: (_p: string, _m: string, u: { input: number; output: number }) => (u.input + u.output) / 1000,
}));
vi.mock('../../supabase/functions/_shared/residencyGuard.ts', () => ({
  requireVerifiedAiResidency: () => 'cloud',
}));

const AI_MODULE = '../../supabase/functions/_shared/ai.ts';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type RunAiTool = (...args: any[]) => Promise<any>;
const runAiTool: RunAiTool = async (...args) =>
  ((await import(/* @vite-ignore */ AI_MODULE)) as { runAiTool: RunAiTool }).runAiTool(...args);

const rpc = (r: { data?: unknown; error?: { message: string } | null }) =>
  ({ rpc: vi.fn(async () => ({ data: r.data ?? null, error: r.error ?? null })) });

describe('checkAiExecutionAllowed', () => {
  it('erlaubt nur bei allowed:true', async () => {
    await expect(checkAiExecutionAllowed(rpc({ data: [{ allowed: true }] }), 't1')).resolves.toEqual({ allowed: true });
  });
  it('Mandant pausiert → scope tenant', async () => {
    await expect(checkAiExecutionAllowed(rpc({ data: [{ allowed: false, scope: 'tenant', reason: 'Vorfall' }] }), 't1'))
      .resolves.toEqual({ allowed: false, scope: 'tenant', reason: 'Vorfall' });
  });
  it('global pausiert → scope global', async () => {
    await expect(checkAiExecutionAllowed(rpc({ data: { allowed: false, scope: 'global', reason: null } }), null))
      .resolves.toMatchObject({ allowed: false, scope: 'global' });
  });
  it.each([
    ['RPC-Fehler', rpc({ error: { message: 'function does not exist' } })],
    ['leere Antwort', rpc({ data: [] })],
    ['unklare Antwort', rpc({ data: [{ allowed: 'yes' }] })],
    ['Timeout/Ausnahme', { rpc: vi.fn(async () => { throw new Error('timeout'); }) }],
  ])('fail-closed: %s → unavailable', async (_n, admin) => {
    await expect(checkAiExecutionAllowed(admin, 't1')).resolves.toMatchObject({ allowed: false, scope: 'unavailable' });
  });
  it('hängende Prüfung → nach Timeout unavailable (deny)', async () => {
    const admin = { rpc: vi.fn(() => new Promise<never>(() => undefined)) };
    await expect(checkAiExecutionAllowed(admin, 't1', { timeoutMs: 20 }))
      .resolves.toEqual({ allowed: false, scope: 'unavailable', reason: 'timeout' });
  });
  it('HTTP-Abbildung', () => {
    expect(killSwitchErrorOf({ allowed: false, scope: 'tenant', reason: null })).toMatchObject({ status: 423, code: 'AI_PAUSED' });
    expect(killSwitchErrorOf({ allowed: false, scope: 'unavailable', reason: 'x' })).toMatchObject({ status: 503, code: 'KILL_SWITCH_UNAVAILABLE' });
  });
});

const tool = {
  id: 'tool1', key: 'vps_status', model_provider: 'anthropic', model_id: 'm', ollama_model_id: null,
  system_prompt: 'sys', max_tokens: 500, temperature: 0, required_entitlement_key: null, enabled: true,
};

function aiAdmin(killSwitch: { data?: unknown; error?: { message: string } | null }) {
  const calls: string[] = [];
  const chain = {
    select: () => chain, eq: () => chain,
    maybeSingle: async () => ({ data: tool, error: null }),
    single: async () => ({ data: { id: 'run1' }, error: null }),
    insert: () => chain,
    then: (r: (v: unknown) => unknown) => r({ data: null, error: null }),
  };
  return {
    calls,
    admin: {
      from: () => chain,
      rpc: async (fn: string) => {
        calls.push(fn);
        if (fn === 'ai_execution_allowed') return { data: killSwitch.data ?? null, error: killSwitch.error ?? null };
        if (fn === 'tenant_entitlements') return { data: [], error: null };
        if (fn === 'resolve_ai_residency') return { data: 'cloud', error: null };
        if (fn === 'cost_check_and_reserve') return { data: [{ decision: 'allow', reservation_id: 'r1', cap_remaining: 1, cap_used: 0, cap_total: 1 }], error: null };
        return { data: 1, error: null };
      },
    },
  };
}

describe('S3 — runAiTool', () => {
  let errSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => { callProvider.mockReset(); errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined); });
  afterEach(() => errSpy.mockRestore());

  it('Mandant pausiert → 423 AI_PAUSED, keine Reservierung, kein Anbieteraufruf', async () => {
    const m = aiAdmin({ data: [{ allowed: false, scope: 'tenant', reason: null }] });
    await expect(runAiTool(m.admin as never, 't1', 'u1', 'vps_status', 'hi')).rejects.toMatchObject({ code: 'AI_PAUSED', status: 423 });
    expect(m.calls).not.toContain('cost_check_and_reserve');
    expect(callProvider).not.toHaveBeenCalled();
  });

  it('Prüfung nicht verfügbar → 503, keine Reservierung, kein Anbieteraufruf', async () => {
    const m = aiAdmin({ error: { message: 'function ai_execution_allowed does not exist' } });
    await expect(runAiTool(m.admin as never, 't1', 'u1', 'vps_status', 'hi')).rejects.toMatchObject({ code: 'KILL_SWITCH_UNAVAILABLE', status: 503 });
    expect(m.calls).not.toContain('cost_check_and_reserve');
    expect(callProvider).not.toHaveBeenCalled();
  });

  it('erlaubt → normaler Ablauf mit Reservierung und Anbieteraufruf', async () => {
    const m = aiAdmin({ data: [{ allowed: true }] });
    callProvider.mockResolvedValue({ text: 'ok', inputTokens: 1, outputTokens: 1, cachedTokens: 0, pricedUsage: { input: 1, output: 1 } });
    const r = await runAiTool(m.admin as never, 't1', 'u1', 'vps_status', 'hi');
    expect(r.output).toBe('ok');
    expect(m.calls.indexOf('ai_execution_allowed')).toBeLessThan(m.calls.indexOf('cost_check_and_reserve'));
  });
});

describe('S3 — ai-gateway', () => {
  const T1 = '11111111-1111-4111-8111-111111111111';
  const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.user-u1.sig';
  async function fakeAuth(req: Request, tenant: string | null | undefined): Promise<VerifiedAuth | Response> {
    if (req.headers.get('Authorization') !== `Bearer ${TOKEN}`) return new Response('{}', { status: 401 });
    return { user: { id: 'u1' }, tenantId: tenant as string, admin: {} };
  }
  function harness(verdict: Awaited<ReturnType<NonNullable<GatewayHandlerDeps['aiExecutionAllowed']>>>) {
    const seen = { pdp: 0, evidence: 0, provider: 0 };
    const gateway: GatewayLike = {
      health: async () => ({ ok: true }),
      generate: async () => { seen.provider += 1; return { provider: 'mock', model: 'm', output: 'ok', usage: {} }; },
      extractJson: async () => ({ provider: 'mock', model: 'm', output: {}, usage: {} }),
      embed: async () => ({ provider: 'mock', model: 'm', output: [0], usage: {} }),
      async *generateStream() { yield { event: 'done', usage: {} }; },
    } as unknown as GatewayLike;
    const deps: GatewayHandlerDeps = {
      env: () => undefined,
      requireAuthAndTenant: fakeAuth,
      gateBuilder: async () => null,
      buildGateway: async () => gateway,
      pdpCheck: async () => { seen.pdp += 1; return null; },
      anonAuditLog: async () => null,
      recordEvidence: async () => { seen.evidence += 1; },
      aiExecutionAllowed: async () => verdict,
      log: () => undefined,
    };
    return { handler: createAiGatewayHandler(deps), seen };
  }
  const req = () => new Request('https://x.supabase.co/functions/v1/ai-gateway', {
    method: 'POST',
    headers: { 'content-type': 'application/json', Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ op: 'generate', tenant_id: T1, feature: 'governance_ai_workspace', task_type: 'chat', model_profile: 'fast-local', input: 'Hallo' }),
  });

  it('pausiert → 423, weder PDP noch Evidence noch Provider', async () => {
    const h = harness({ allowed: false, scope: 'global', reason: null });
    const res = await h.handler(req());
    expect(res.status).toBe(423);
    expect(h.seen).toEqual({ pdp: 0, evidence: 0, provider: 0 });
  });

  it('Prüfung nicht verfügbar → 503, kein Provider', async () => {
    const h = harness({ allowed: false, scope: 'unavailable', reason: 'rpc_error' });
    const res = await h.handler(req());
    expect(res.status).toBe(503);
    expect(h.seen.provider).toBe(0);
  });

  it('Prüfkomponente fehlt → 503, kein Provider', async () => {
    const h = harness({ allowed: true });
    const deps = { aiExecutionAllowed: undefined } as unknown as Partial<GatewayHandlerDeps>;
    const seen = { provider: 0 };
    const gw = {
      health: async () => ({ ok: true }),
      generate: async () => { seen.provider += 1; return { provider: 'mock', model: 'm', output: 'ok', usage: {} }; },
    } as unknown as GatewayLike;
    const handler = createAiGatewayHandler({
      env: () => undefined, requireAuthAndTenant: fakeAuth, gateBuilder: async () => null,
      buildGateway: async () => gw, pdpCheck: async () => null, anonAuditLog: async () => null,
      recordEvidence: async () => undefined, log: () => undefined, ...deps,
    } as GatewayHandlerDeps);
    const res = await handler(req());
    expect(res.status).toBe(503);
    expect(seen.provider).toBe(0);
    expect(h.seen.provider).toBe(0);
  });

  it('Prüfkomponente wirft → 503, kein Provider', async () => {
    const seen = { provider: 0 };
    const gw = {
      health: async () => ({ ok: true }),
      generate: async () => { seen.provider += 1; return { provider: 'mock', model: 'm', output: 'ok', usage: {} }; },
    } as unknown as GatewayLike;
    const handler = createAiGatewayHandler({
      env: () => undefined, requireAuthAndTenant: fakeAuth, gateBuilder: async () => null,
      buildGateway: async () => gw, pdpCheck: async () => null, anonAuditLog: async () => null,
      recordEvidence: async () => undefined, log: () => undefined,
      aiExecutionAllowed: async () => { throw new Error('boom'); },
    });
    const res = await handler(req());
    expect(res.status).toBe(503);
    expect(seen.provider).toBe(0);
  });

  it('erlaubt → Provider wird aufgerufen', async () => {
    const h = harness({ allowed: true });
    const res = await h.handler(req());
    expect(res.status).toBe(200);
    expect(h.seen.provider).toBe(1);
  });
});
