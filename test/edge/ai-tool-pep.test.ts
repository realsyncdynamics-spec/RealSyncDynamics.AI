/**
 * S10 — PDP vor runAiTool (supabase/functions/_shared/aiToolPep.ts).
 *
 * Befund (Prüfbericht 06.12.2026, origin/main @ 0f1caa87): runAiTool rief
 * Anbieter ohne PDP auf (bot-chat, whatsapp-webhook, bot-voice-webhook,
 * browser-execute-Planung, kodee-*, ai-invoke). Bewiesen hier:
 *   - derselbe Kontrollvertrag wie im ai-gateway: off | shadow | enforce,
 *     fail-closed bei Fehler, Timeout und unklarer Antwort (auch in shadow),
 *   - Ablehnung VOR Budgetreservierung und Anbieteraufruf, mit Fehlerzeile,
 *   - die Entscheidungsanfrage enthält keinen Eingabetext.
 * NICHT bewiesen: Verhalten echter Mandanten-Policies (braucht Datenbank)
 * und der produktive Wert von AI_GATEWAY_ENFORCEMENT.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildAiToolDecisionRequest,
  checkAiToolPolicy,
  type AiToolPolicyContext,
} from '../../supabase/functions/_shared/aiToolPep.ts';

const decideMock = vi.fn();
vi.mock('../../supabase/functions/_shared/pdp/decide.ts', () => ({
  decide: (...a: unknown[]) => decideMock(...a),
}));
const callProvider = vi.fn();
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

const ctx: AiToolPolicyContext = {
  tenantId: 't1', userId: 'u1', toolKey: 'bot_chat', provider: 'anthropic', modelId: 'm', residency: 'cloud',
};
const allow = { decision: 'allow', reasons: [], matched_policy_ids: [], primary_policy_id: null, snapshot_version: 's' };
const block = { decision: 'block', reasons: [{ text_de: 'Anbieter gesperrt', policy_id: 'p1' }], matched_policy_ids: ['p1'], primary_policy_id: 'p1', snapshot_version: 's' };
const approval = { ...block, decision: 'require_approval', reasons: [{ text_de: 'Freigabe nötig', policy_id: 'p1' }] };
const quiet = () => undefined;

describe('checkAiToolPolicy', () => {
  it('off → erlaubt ohne PDP-Aufruf', async () => {
    const decide = vi.fn();
    await expect(checkAiToolPolicy({ mode: 'off', decide, log: quiet }, ctx)).resolves.toMatchObject({ allowed: true, mode: 'off' });
    expect(decide).not.toHaveBeenCalled();
  });

  it('shadow + allow → erlaubt', async () => {
    await expect(checkAiToolPolicy({ mode: 'shadow', decide: async () => allow as never, log: quiet }, ctx))
      .resolves.toMatchObject({ allowed: true, mode: 'shadow' });
  });

  it('shadow + block → erlaubt (beobachtet nur), Entscheidung bleibt erhalten', async () => {
    const r = await checkAiToolPolicy({ mode: 'shadow', decide: async () => block as never, log: quiet }, ctx);
    expect(r).toMatchObject({ allowed: true });
    expect(r.allowed && r.decision?.decision).toBe('block');
  });

  it('enforce + block → 403 POLICY_BLOCKED', async () => {
    await expect(checkAiToolPolicy({ mode: 'enforce', decide: async () => block as never, log: quiet }, ctx))
      .resolves.toMatchObject({ allowed: false, status: 403, code: 'POLICY_BLOCKED', message: 'Anbieter gesperrt' });
  });

  it('enforce + require_approval → 403 APPROVAL_REQUIRED', async () => {
    await expect(checkAiToolPolicy({ mode: 'enforce', decide: async () => approval as never, log: quiet }, ctx))
      .resolves.toMatchObject({ allowed: false, status: 403, code: 'APPROVAL_REQUIRED' });
  });

  it.each(['shadow', 'enforce'] as const)('%s: PDP-Fehler → 503 POLICY_UNAVAILABLE (fail-closed)', async (mode) => {
    const decide = async () => { throw new Error('db down'); };
    await expect(checkAiToolPolicy({ mode, decide, log: quiet }, ctx))
      .resolves.toMatchObject({ allowed: false, status: 503, code: 'POLICY_UNAVAILABLE' });
  });

  it('PDP hängt → 503 POLICY_TIMEOUT', async () => {
    const decide = () => new Promise<never>(() => undefined);
    await expect(checkAiToolPolicy({ mode: 'shadow', decide, timeoutMs: 20, log: quiet }, ctx))
      .resolves.toMatchObject({ allowed: false, status: 503, code: 'POLICY_TIMEOUT' });
  });

  it('unklare Antwort → 503 POLICY_UNCLEAR', async () => {
    await expect(checkAiToolPolicy({ mode: 'shadow', decide: async () => ({ decision: 'maybe' }) as never, log: quiet }, ctx))
      .resolves.toMatchObject({ allowed: false, status: 503, code: 'POLICY_UNCLEAR' });
  });

  it('ohne Mandant → 403, kein PDP-Aufruf', async () => {
    const decide = vi.fn();
    await expect(checkAiToolPolicy({ mode: 'shadow', decide, log: quiet }, { ...ctx, tenantId: '' }))
      .resolves.toMatchObject({ allowed: false, status: 403, code: 'TENANT_REQUIRED' });
    expect(decide).not.toHaveBeenCalled();
  });

  it('Entscheidungsanfrage: gleiche Aktionsform wie ai-gateway, kein Eingabetext', () => {
    const req = buildAiToolDecisionRequest(ctx);
    expect(req.action).toEqual({ verb: 'invoke', channel: 'ai_gateway', event_type: 'prompt_sent' });
    expect(req.tenant_id).toBe('t1');
    expect(req.principal).toEqual({ type: 'user', id: 'u1' });
    expect(req.payload).toEqual({ path: 'ai_tool', residency: 'cloud', tool_key: 'bot_chat' });
    expect(JSON.stringify(req)).not.toMatch(/input|prompt_text|messages/);
  });

  it('ohne Nutzer → Service-Principal', () => {
    expect(buildAiToolDecisionRequest({ ...ctx, userId: null }).principal).toEqual({ type: 'service' });
  });
});

// ── runAiTool Ende-zu-Ende mit Fakes ─────────────────────────────────

const AI_MODULE = '../../supabase/functions/_shared/ai.ts';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type RunAiTool = (...args: any[]) => Promise<any>;
const runAiTool: RunAiTool = async (...args) =>
  ((await import(/* @vite-ignore */ AI_MODULE)) as { runAiTool: RunAiTool }).runAiTool(...args);

const tool = {
  id: 'tool1', key: 'bot_chat', model_provider: 'anthropic', model_id: 'm', ollama_model_id: null,
  system_prompt: 'sys', max_tokens: 500, temperature: 0, required_entitlement_key: null, enabled: true,
};

function aiAdmin() {
  const calls: string[] = [];
  const inserts: Array<Record<string, unknown>> = [];
  const chain = {
    select: () => chain, eq: () => chain,
    maybeSingle: async () => ({ data: tool, error: null }),
    single: async () => ({ data: { id: 'run1' }, error: null }),
    insert: (row: Record<string, unknown>) => { inserts.push(row); return chain; },
    then: (r: (v: unknown) => unknown) => r({ data: null, error: null }),
  };
  return {
    calls,
    inserts,
    admin: {
      from: () => chain,
      rpc: async (fn: string) => {
        calls.push(fn);
        if (fn === 'ai_execution_allowed') return { data: [{ allowed: true }], error: null };
        if (fn === 'tenant_entitlements') return { data: [], error: null };
        if (fn === 'resolve_ai_residency') return { data: 'cloud', error: null };
        if (fn === 'cost_check_and_reserve') return { data: [{ decision: 'allow', reservation_id: 'r1', cap_remaining: 1, cap_used: 0, cap_total: 1 }], error: null };
        return { data: 1, error: null };
      },
    },
  };
}

function setEnforcement(mode: string | undefined) {
  // deno-lint-ignore no-explicit-any
  (globalThis as any).Deno = { env: { get: (n: string) => (n === 'AI_GATEWAY_ENFORCEMENT' ? mode : undefined) } };
}

describe('S10 — runAiTool mit PDP', () => {
  let errSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    callProvider.mockReset();
    decideMock.mockReset();
    errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    errSpy.mockRestore();
    // deno-lint-ignore no-explicit-any
    delete (globalThis as any).Deno;
  });

  it('PDP nicht verfügbar (Standard shadow) → 503, Fehlerzeile, keine Reservierung, kein Anbieteraufruf', async () => {
    decideMock.mockRejectedValue(new Error('pdp down'));
    const m = aiAdmin();
    await expect(runAiTool(m.admin as never, 't1', 'u1', 'bot_chat', 'hi')).rejects.toMatchObject({ code: 'POLICY_UNAVAILABLE', status: 503 });
    expect(m.calls).not.toContain('cost_check_and_reserve');
    expect(callProvider).not.toHaveBeenCalled();
    expect(m.inserts.some((r) => r.error_code === 'POLICY_UNAVAILABLE' && r.status === 'error')).toBe(true);
  });

  it('enforce + block → 403, kein Anbieteraufruf', async () => {
    setEnforcement('enforce');
    decideMock.mockResolvedValue(block);
    const m = aiAdmin();
    await expect(runAiTool(m.admin as never, 't1', 'u1', 'bot_chat', 'hi')).rejects.toMatchObject({ code: 'POLICY_BLOCKED', status: 403 });
    expect(callProvider).not.toHaveBeenCalled();
    expect(m.calls).not.toContain('cost_check_and_reserve');
  });

  it('PDP läuft nach dem Kill-Switch und vor der Budgetreservierung; Eingabetext erreicht den PDP nicht', async () => {
    decideMock.mockResolvedValue(allow);
    callProvider.mockResolvedValue({ text: 'ok', inputTokens: 1, outputTokens: 1, cachedTokens: 0, pricedUsage: { input: 1, output: 1 } });
    const m = aiAdmin();
    const r = await runAiTool(m.admin as never, 't1', 'u1', 'bot_chat', 'GEHEIMER-EINGABETEXT');
    expect(r.output).toBe('ok');
    expect(decideMock).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(decideMock.mock.calls[0][1])).not.toContain('GEHEIMER-EINGABETEXT');
    expect(m.calls.indexOf('ai_execution_allowed')).toBeLessThan(m.calls.indexOf('cost_check_and_reserve'));
    const success = m.inserts.find((row) => row.status === 'success') as { metadata?: Record<string, unknown> } | undefined;
    expect(success?.metadata).toMatchObject({ policy_mode: 'shadow', policy_decision: 'allow' });
  });
});
