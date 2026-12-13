/**
 * W7.9 — Token-Verbrauch über ai-invoke genau einmal buchen.
 *
 * Befund: runAiTool (_shared/ai.ts) bucht limit.ai_tokens_monthly bereits
 * selbst über recordUsage. ai-invoke buchte danach dieselben Token ein
 * zweites Mal. recordUsage ist ein einfacher Insert in usage_events ohne
 * Duplikatprüfung, also wurde doppelt gezählt.
 *
 * Prüft:
 *   1. Ein erfolgreicher runAiTool-Aufruf erzeugt genau EINEN usage_events-
 *      Eintrag für limit.ai_tokens_monthly mit input + output Token.
 *   2. ai-invoke/index.ts bucht keinen Verbrauch mehr selbst.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const callProvider = vi.fn();
const reserveLlmBudget = vi.fn();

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
vi.mock('../../supabase/functions/_shared/cost-cap.ts', () => {
  class CostCapError extends Error {
    capUsed = 10; capTotal = 10; capRemaining = 0;
  }
  return {
    reserveLlmBudget: (...a: unknown[]) => reserveLlmBudget(...a),
    settleLlmBudget: vi.fn(async () => ({ ledgerRowId: 1 })),
    CostCapError,
  };
});

// Laufzeit-Import über Pfad-Variable (Hausregel: ai.ts zieht jsr:/npm:-Specifier).
const AI_MODULE = '../../supabase/functions/_shared/ai.ts';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type RunAiTool = (...args: any[]) => Promise<any>;
const runAiTool: RunAiTool = async (...args) =>
  ((await import(/* @vite-ignore */ AI_MODULE)) as { runAiTool: RunAiTool }).runAiTool(...args);

const repoFile = (p: string) => resolve(__dirname, '../..', p);

const tool = {
  id: 'tool1', key: 'vps_status', model_provider: 'anthropic', model_id: 'm', ollama_model_id: null,
  system_prompt: 'sys', max_tokens: 500, temperature: 0, required_entitlement_key: null, enabled: true,
};

const inserts: Array<{ table: string; row: Record<string, unknown> }> = [];

function admin() {
  let current = '';
  const chain = {
    select: () => chain, eq: () => chain,
    maybeSingle: async () => ({ data: tool, error: null }),
    single: async () => ({ data: { id: 'run1' }, error: null }),
    insert: (row: Record<string, unknown>) => { inserts.push({ table: current, row }); return chain; },
    then: (r: (v: unknown) => unknown) => r({ data: null, error: null }),
  };
  return {
    from: (t: string) => { current = t; return chain; },
    rpc: async (fn: string) => {
      if (fn === 'tenant_entitlements') return { data: [], error: null };
      if (fn === 'resolve_ai_residency') return { data: 'cloud', error: null };
      return { data: null, error: null };
    },
  };
}

const okProvider = { text: 'ok', inputTokens: 10, outputTokens: 20, cachedTokens: 0, pricedUsage: { input: 10, output: 20 } };

describe('W7.9 — ai-invoke bucht Token genau einmal', () => {
  let errSpy: ReturnType<typeof vi.spyOn>;
  let warnSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    callProvider.mockReset();
    reserveLlmBudget.mockReset();
    inserts.length = 0;
    errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => { errSpy.mockRestore(); warnSpy.mockRestore(); });

  it('runAiTool schreibt genau einen usage_events-Eintrag für limit.ai_tokens_monthly', async () => {
    reserveLlmBudget.mockResolvedValue({ decision: 'allow', reservationId: 'r1' });
    callProvider.mockResolvedValue(okProvider);

    await runAiTool(admin() as never, 't1', 'u1', 'vps_status', 'hi');

    const tokenRows = inserts.filter(
      (i) => i.table === 'usage_events' && i.row.entitlement_key === 'limit.ai_tokens_monthly',
    );
    expect(tokenRows).toHaveLength(1);
    expect(tokenRows[0].row.delta).toBe(30);
  });

  it('ai-invoke/index.ts bucht keinen Verbrauch selbst (Buchung liegt allein in runAiTool)', () => {
    const src = readFileSync(repoFile('supabase/functions/ai-invoke/index.ts'), 'utf8');
    expect(src).toContain('runAiTool(');
    expect(src).not.toMatch(/\brecordUsage\b/);
    expect(src).not.toContain("'limit.ai_tokens_monthly'");
  });
});
