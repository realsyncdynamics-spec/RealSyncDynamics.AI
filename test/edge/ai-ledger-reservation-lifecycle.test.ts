/**
 * S1 (docs/architecture/runtime-security-plan-2026-12.md) — Lebenszyklus der
 * Ledger-Reservierung in runAiTool. Echtes cost-cap.ts, nur die RPCs sind
 * gemockt, damit die tatsächlichen cost_writer_settle-Aufrufe sichtbar sind.
 *
 * Bewiesen:
 *   - Fehler nachweislich vor dem Senden → Freigabe (Settle auf 0)
 *   - Fehler nach kostenpflichtiger Anbieterantwort → gemessene Kosten
 *   - unbekannter Verbrauch (Timeout) → keine Storno, offen für den Sweep
 *   - genau ein Abschluss je Reservierung, auch wenn danach etwas scheitert
 *   - Settle-Fehler → strukturiertes Event, Ergebnis bleibt erhalten
 *   - parallele Aufrufe umgehen den Deckel nicht (TS-Seite)
 *   - Erfolgspfad unverändert, auch mit 0 Tokens
 *
 * NICHT bewiesen (DB-Integration, hier ohne Datenbank):
 *   - Atomarität von cost_check_and_reserve (pg_advisory_xact_lock),
 *     siehe test/runtime/db/cost-caps.db.test.ts
 *   - Verhalten von cost_sweep_expired_reservations
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
const PROVIDERS_MODULE = '../../supabase/functions/_shared/providers.ts';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type RunAiTool = (...args: any[]) => Promise<any>;
const runAiTool: RunAiTool = async (...args) =>
  ((await import(/* @vite-ignore */ AI_MODULE)) as { runAiTool: RunAiTool }).runAiTool(...args);
async function providerError(message: string, code: string): Promise<Error> {
  const { ProviderError } = (await import(/* @vite-ignore */ PROVIDERS_MODULE)) as {
    ProviderError: new (m: string, c: string) => Error;
  };
  return new ProviderError(message, code);
}

const tool = {
  id: 'tool1', key: 'vps_status', model_provider: 'anthropic', model_id: 'm', ollama_model_id: null,
  system_prompt: 'sys', max_tokens: 500, temperature: 0, required_entitlement_key: null, enabled: true,
};

type RpcCall = { fn: string; args: Record<string, unknown> };

interface AdminOpts {
  reserveDecisions?: Array<'allow' | 'throttle'>;
  settleError?: string | null;
  runInsertThrows?: boolean;
}

function makeAdmin(o: AdminOpts = {}) {
  const calls: RpcCall[] = [];
  const decisions = [...(o.reserveDecisions ?? ['allow'])];
  let n = 0;
  const chain = {
    select: () => chain, eq: () => chain,
    maybeSingle: async () => ({ data: tool, error: null }),
    single: async () => ({ data: { id: 'run1' }, error: null }),
    insert: (row: Record<string, unknown>) => {
      if (o.runInsertThrows && row.status === 'success') throw new Error('db down');
      return chain;
    },
    then: (r: (v: unknown) => unknown) => r({ data: null, error: null }),
  };
  const admin = {
    from: () => chain,
    rpc: async (fn: string, args: Record<string, unknown> = {}) => {
      calls.push({ fn, args });
      if (fn === 'tenant_entitlements') return { data: [], error: null };
      if (fn === 'resolve_ai_residency') return { data: 'cloud', error: null };
      if (fn === 'ai_execution_allowed') return { data: [{ allowed: true, scope: null, reason: null }], error: null };
      if (fn === 'cost_check_and_reserve') {
        const d = decisions.shift() ?? 'allow';
        n += 1;
        return {
          data: [{
            decision: d, reservation_id: d === 'throttle' ? null : `res-${n}`,
            cap_remaining: d === 'throttle' ? '0' : '10', cap_used: '0', cap_total: '10',
          }],
          error: null,
        };
      }
      if (fn === 'cost_writer_settle') {
        if (o.settleError) return { data: null, error: { message: o.settleError } };
        return { data: 42, error: null };
      }
      return { data: null, error: null };
    },
  };
  const settles = () => calls.filter((c) => c.fn === 'cost_writer_settle');
  return { admin, calls, settles };
}

const okProvider = { text: 'ok', inputTokens: 10, outputTokens: 20, cachedTokens: 0, pricedUsage: { input: 10, output: 20 } };

describe('S1 — Ledger-Reservierung in runAiTool', () => {
  let errSpy: ReturnType<typeof vi.spyOn>;
  let warnSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    callProvider.mockReset();
    errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => { errSpy.mockRestore(); warnSpy.mockRestore(); });

  it('Fehler vor dem Senden (Anbieter nicht konfiguriert) → Reservierung freigegeben (Settle auf 0)', async () => {
    const m = makeAdmin();
    callProvider.mockRejectedValue(await providerError('no key', 'PROVIDER_NOT_CONFIGURED'));
    await expect(runAiTool(m.admin as never, 't1', 'u1', 'vps_status', 'hi'))
      .rejects.toMatchObject({ code: 'PROVIDER_NOT_CONFIGURED' });
    expect(m.settles()).toHaveLength(1);
    expect(m.settles()[0].args).toMatchObject({ p_reservation_id: 'res-1', p_units_actual: 0, p_unit_price_usd: 0 });
  });

  it('Fehler nachweislich ohne Anbieterverbrauch (nicht implementiert) → ebenfalls freigegeben', async () => {
    const m = makeAdmin();
    callProvider.mockRejectedValue(await providerError('n/a', 'PROVIDER_NOT_IMPLEMENTED'));
    await expect(runAiTool(m.admin as never, 't1', 'u1', 'vps_status', 'hi')).rejects.toBeTruthy();
    expect(m.settles()).toHaveLength(1);
    expect(m.settles()[0].args.p_units_actual).toBe(0);
  });

  it('Fehler nach kostenpflichtiger Anbieterantwort → gemessene Kosten werden verbucht', async () => {
    const m = makeAdmin({ runInsertThrows: true });
    callProvider.mockResolvedValue(okProvider);
    await expect(runAiTool(m.admin as never, 't1', 'u1', 'vps_status', 'hi')).rejects.toBeTruthy();
    expect(m.settles()).toHaveLength(1);
    const a = m.settles()[0].args as { p_units_actual: number; p_unit_price_usd: number };
    expect(a.p_units_actual).toBe(30);
    expect(a.p_units_actual * a.p_unit_price_usd).toBeCloseTo(0.03, 10);
  });

  it('Timeout mit unbekanntem Verbrauch → keine Storno, Reservierung bleibt für den Sweep', async () => {
    const m = makeAdmin();
    callProvider.mockRejectedValue(await providerError('timeout after send', 'PROVIDER_ERROR'));
    await expect(runAiTool(m.admin as never, 't1', 'u1', 'vps_status', 'hi')).rejects.toBeTruthy();
    expect(m.settles()).toHaveLength(0);
    expect(warnSpy.mock.calls.some((c: unknown[]) => String(c[0]).includes('cost_cap_reservation_left_for_sweep'))).toBe(true);
  });

  it.each(['PROVIDER_UNPAID_TIER_BLOCKED', 'PROVIDER_UNSUPPORTED'])(
    'nicht gesendet (%s) → Reservierung freigegeben (Settle auf 0)',
    async (code) => {
      const m = makeAdmin();
      callProvider.mockRejectedValue(await providerError('blocked before send', code));
      await expect(runAiTool(m.admin as never, 't1', 'u1', 'vps_status', 'hi')).rejects.toMatchObject({ code });
      expect(m.settles()).toHaveLength(1);
      expect(m.settles()[0].args).toMatchObject({ p_units_actual: 0, p_unit_price_usd: 0 });
    },
  );

  it('fremde Ausnahme (kein ProviderError, z. B. SDK/Netz) → Verbrauch unbekannt, keine Freigabe', async () => {
    const m = makeAdmin();
    callProvider.mockRejectedValue(new TypeError('fetch failed'));
    await expect(runAiTool(m.admin as never, 't1', 'u1', 'vps_status', 'hi')).rejects.toBeTruthy();
    expect(m.settles()).toHaveLength(0);
    expect(warnSpy.mock.calls.some((c: unknown[]) => String(c[0]).includes('cost_cap_reservation_left_for_sweep'))).toBe(true);
  });

  it('Settle-Fehler im Fehlerpfad → Event, ursprünglicher Fehler bleibt, kein Prompt im Log', async () => {
    const m = makeAdmin({ settleError: 'db unavailable' });
    callProvider.mockRejectedValue(await providerError('no key', 'PROVIDER_NOT_CONFIGURED'));
    await expect(runAiTool(m.admin as never, 't1', 'u1', 'vps_status', 'GEHEIM'))
      .rejects.toMatchObject({ code: 'PROVIDER_NOT_CONFIGURED' });
    expect(m.settles()).toHaveLength(1);
    const ev = errSpy.mock.calls.map((c: unknown[]) => String(c[0])).find((l: string) => l.includes('cost_cap_settle_failed'));
    expect(JSON.parse(ev as string)).toMatchObject({ reservation_id: 'res-1', outcome: 'not_sent' });
    expect(JSON.stringify(errSpy.mock.calls)).not.toContain('GEHEIM');
  });

  it('genau ein Abschluss: scheitert danach das Bot-Budget, wird nicht erneut settled', async () => {
    const m = makeAdmin();
    callProvider.mockResolvedValue(okProvider);
    const budget = {
      reserve: vi.fn(async () => 'bot-1'),
      settleMeasured: vi.fn()
        .mockRejectedValueOnce(new Error('bot ledger down'))
        .mockResolvedValue(undefined),
      settleUnknown: vi.fn(async () => undefined),
      release: vi.fn(async () => undefined),
    };
    await expect(runAiTool(m.admin as never, 't1', null, 'vps_status', 'hi', { budget })).rejects.toBeTruthy();
    expect(m.settles()).toHaveLength(1);
  });

  it('Settle-Fehler → strukturiertes Event, Ergebnis wird trotzdem geliefert', async () => {
    const m = makeAdmin({ settleError: 'reservation res-1 not found or already settled' });
    callProvider.mockResolvedValue(okProvider);
    const r = await runAiTool(m.admin as never, 't1', 'u1', 'vps_status', 'GEHEIM');
    expect(r.output).toBe('ok');
    const logged = errSpy.mock.calls.map((c: unknown[]) => String(c[0]));
    const ev = logged.find((l: string) => l.includes('cost_cap_settle_failed'));
    expect(ev).toBeTruthy();
    expect(JSON.parse(ev as string)).toMatchObject({ reservation_id: 'res-1', outcome: 'measured' });
    expect(JSON.stringify(errSpy.mock.calls)).not.toContain('GEHEIM');
  });

  it('parallele Aufrufe: zweite Reservierung abgelehnt → kein zweiter Anbieteraufruf (Ablehnung gemockt; Atomarität belegt der DB-Test cost-ledger-atomic-reserve)', async () => {
    const m = makeAdmin({ reserveDecisions: ['allow', 'throttle'] });
    callProvider.mockResolvedValue(okProvider);
    const results = await Promise.allSettled([
      runAiTool(m.admin as never, 't1', 'u1', 'vps_status', 'a'),
      runAiTool(m.admin as never, 't1', 'u1', 'vps_status', 'b'),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ code: 'COST_LIMIT_EXCEEDED' });
    expect(callProvider).toHaveBeenCalledTimes(1);
    expect(m.settles()).toHaveLength(1);
  });

  it('Erfolg unverändert: gemessener Settle mit Tokens und Preis', async () => {
    const m = makeAdmin();
    callProvider.mockResolvedValue(okProvider);
    const r = await runAiTool(m.admin as never, 't1', 'u1', 'vps_status', 'hi');
    expect(r.output).toBe('ok');
    expect(m.settles()).toHaveLength(1);
    expect(m.settles()[0].args).toMatchObject({ p_reservation_id: 'res-1', p_cost_kind: 'llm_input', p_units_actual: 30 });
  });

  it('Erfolg mit 0 Tokens → Reservierung wird trotzdem abgeschlossen (bisher offen)', async () => {
    const m = makeAdmin();
    callProvider.mockResolvedValue({ ...okProvider, inputTokens: 0, outputTokens: 0, pricedUsage: { input: 0, output: 0 } });
    await runAiTool(m.admin as never, 't1', 'u1', 'vps_status', 'hi');
    expect(m.settles()).toHaveLength(1);
    expect(m.settles()[0].args).toMatchObject({ p_units_actual: 0, p_unit_price_usd: 0 });
  });
});
