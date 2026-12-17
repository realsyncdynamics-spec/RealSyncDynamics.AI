/**
 * Verlauf im Agent Center: `fetchAgentRuns` liest mit der Sitzung (RLS),
 * nicht mehr über die Anon-Function. Vorher blieb der Verlauf leer, weil die
 * Policy auf `enterprise_agent_runs` nur `authenticated` lesen lässt.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: Array<{ method: string; args: unknown[] }> = [];
let response: { data: unknown; error: { message: string } | null } = { data: [], error: null };

function builder() {
  const chain: Record<string, (...args: unknown[]) => unknown> = {};
  for (const method of ['select', 'eq', 'order']) {
    chain[method] = (...args: unknown[]) => {
      calls.push({ method, args });
      return chain;
    };
  }
  chain.limit = (...args: unknown[]) => {
    calls.push({ method: 'limit', args });
    return Promise.resolve(response);
  };
  return chain;
}

const fetchSpy = vi.fn();
vi.mock('../../../src/lib/supabase', () => ({
  getSupabase: () => ({
    from: (table: string) => {
      calls.push({ method: 'from', args: [table] });
      return builder();
    },
  }),
}));

import { fetchAgentRuns } from '../../../src/features/governance/agents/agentsApi';

beforeEach(() => {
  calls.length = 0;
  response = { data: [], error: null };
  fetchSpy.mockReset();
  vi.stubGlobal('fetch', fetchSpy);
});

describe('fetchAgentRuns', () => {
  it('liest enterprise_agent_runs mit der Sitzung, gefiltert auf den Mandanten', async () => {
    response = { data: [{ id: 'r1' }], error: null };
    const rows = await fetchAgentRuns('tenant-1', 100);
    expect(rows).toEqual([{ id: 'r1' }]);
    expect(calls[0]).toEqual({ method: 'from', args: ['enterprise_agent_runs'] });
    expect(calls).toContainEqual({ method: 'eq', args: ['tenant_id', 'tenant-1'] });
    expect(calls).toContainEqual({ method: 'order', args: ['created_at', { ascending: false }] });
    expect(calls).toContainEqual({ method: 'limit', args: [100] });
  });

  it('ruft die Anon-Function nicht mehr auf', async () => {
    await fetchAgentRuns('tenant-1');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('begrenzt das Limit auf 1 bis 100', async () => {
    await fetchAgentRuns('tenant-1', 5000);
    expect(calls).toContainEqual({ method: 'limit', args: [100] });
  });

  it('gibt einen Datenbankfehler weiter, statt eine leere Liste vorzutäuschen', async () => {
    response = { data: null, error: { message: 'permission denied' } };
    await expect(fetchAgentRuns('tenant-1')).rejects.toThrow('permission denied');
  });
});
