/**
 * SupabaseApprovalGateService unit tests. The Supabase client is fully mocked,
 * so these run without a Postgres instance. Die Durchsetzung in der Datenbank
 * (S2) prüft test/runtime/db/runtime-approval-gates-s2.db.test.ts.
 */
import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  ApprovalGateDecisionError,
  SupabaseApprovalGateService,
  classifyDecisionError,
} from '../../../../src/core/runtime/supabase';

interface GateRowFixture {
  id: string;
  execution_id: string;
  reason: string;
  risk_level: 'low' | 'medium' | 'high' | 'critical';
  requested_action: string;
  status: 'pending' | 'granted' | 'denied' | 'expired';
  created_at: string;
  decided_at: string | null;
}

const sampleRow: GateRowFixture = {
  id: 'gate-1',
  execution_id: 'exec-1',
  reason: 'Skill "shopify.consent_inject" requested',
  risk_level: 'medium',
  requested_action: 'shopify.consent_inject',
  status: 'pending',
  created_at: '2026-05-14T00:00:00.000Z',
  decided_at: null,
};

// -------- Mock helpers ------------------------------------------------------

function insertChain(result: { data: GateRowFixture | null; error: { message: string } | null }) {
  const single = vi.fn(() => Promise.resolve(result));
  const select = vi.fn(() => ({ single }));
  const insert = vi.fn(() => ({ select }));
  return { insert, select, single };
}

function selectChain(result: { data: GateRowFixture | null; error: { message: string } | null }) {
  const maybeSingle = vi.fn(() => Promise.resolve(result));
  const eq = vi.fn(() => ({ maybeSingle }));
  const select = vi.fn(() => ({ eq }));
  return { select, eq, maybeSingle };
}

// -------- Tests -------------------------------------------------------------

describe('SupabaseApprovalGateService.open', () => {
  it('inserts a pending gate and returns the row', async () => {
    const ins = insertChain({ data: sampleRow, error: null });
    const sb = {
      from: vi.fn((t: string) => {
        expect(t).toBe('runtime_approval_gates');
        return { insert: ins.insert };
      }),
    } as unknown as SupabaseClient;

    const svc = new SupabaseApprovalGateService(sb);
    const row = await svc.open({
      execution_id: 'exec-1',
      reason: 'Skill "shopify.consent_inject" requested',
      risk_level: 'medium',
      requested_action: 'shopify.consent_inject',
    });

    expect(ins.insert).toHaveBeenCalledWith({
      execution_id: 'exec-1',
      reason: 'Skill "shopify.consent_inject" requested',
      risk_level: 'medium',
      requested_action: 'shopify.consent_inject',
      status: 'pending',
    });
    expect(row.id).toBe('gate-1');
    expect(row.status).toBe('pending');
    expect(row.decided_at).toBeNull();
  });

  it('throws when insert fails', async () => {
    const ins = insertChain({ data: null, error: { message: 'fk_violation' } });
    const sb = { from: () => ({ insert: ins.insert }) } as unknown as SupabaseClient;
    const svc = new SupabaseApprovalGateService(sb);

    await expect(
      svc.open({
        execution_id: 'exec-1',
        reason: 'r',
        risk_level: 'low',
        requested_action: 'a',
      }),
    ).rejects.toThrow(/fk_violation/);
  });
});

describe('SupabaseApprovalGateService.get', () => {
  it('returns the mapped row when found', async () => {
    const sel = selectChain({ data: sampleRow, error: null });
    const sb = { from: () => ({ select: sel.select }) } as unknown as SupabaseClient;
    const svc = new SupabaseApprovalGateService(sb);

    const row = await svc.get('gate-1');
    expect(row?.id).toBe('gate-1');
    expect(sel.eq).toHaveBeenCalledWith('id', 'gate-1');
  });

  it('returns undefined when not found', async () => {
    const sel = selectChain({ data: null, error: null });
    const sb = { from: () => ({ select: sel.select }) } as unknown as SupabaseClient;
    const svc = new SupabaseApprovalGateService(sb);

    await expect(svc.get('nope')).resolves.toBeUndefined();
  });
});

describe('SupabaseApprovalGateService.decide (S2 → RPC decide_approval_gate)', () => {
  function rpcClient(result: { data: unknown; error: { message: string } | null }) {
    const rpc = vi.fn((_fn: string, _args: Record<string, unknown>) => Promise.resolve(result));
    const from = vi.fn(() => {
      throw new Error('decide() darf nicht direkt auf runtime_approval_gates schreiben');
    });
    return { sb: { rpc, from } as unknown as SupabaseClient, rpc, from };
  }

  it('ruft den RPC mit Gate, Entscheidung und Begründung auf und liefert die Zeile', async () => {
    const decided = { ...sampleRow, status: 'granted', decided_at: '2026-12-06T10:00:00.000Z', decided_by: 'approver-1', requested_by: 'requester-1' };
    const { sb, rpc, from } = rpcClient({ data: decided, error: null });
    const svc = new SupabaseApprovalGateService(sb);

    const row = await svc.decide({ id: 'gate-1', status: 'granted', reason: 'geprüft' });

    expect(rpc).toHaveBeenCalledWith('decide_approval_gate', {
      p_gate_id: 'gate-1',
      p_decision: 'granted',
      p_reason: 'geprüft',
    });
    expect(from).not.toHaveBeenCalled();
    expect(row.status).toBe('granted');
    expect(row.decided_by).toBe('approver-1');
    expect(row.requested_by).toBe('requester-1');
  });

  it('überträgt decided_by nie an den Server (Entscheider = auth.uid())', async () => {
    const { sb, rpc } = rpcClient({ data: { ...sampleRow, status: 'denied', decided_at: 't', decided_by: 'srv' }, error: null });
    const svc = new SupabaseApprovalGateService(sb);

    await svc.decide({ id: 'gate-1', status: 'denied', decided_by: 'spoofed-user' });

    const args = rpc.mock.calls[0][1];
    expect(args).not.toHaveProperty('decided_by');
    expect(JSON.stringify(args)).not.toContain('spoofed-user');
    expect(args.p_reason).toBeNull();
  });

  it('akzeptiert eine Array-Antwort (setof-Form) und nimmt die erste Zeile', async () => {
    const { sb } = rpcClient({ data: [{ ...sampleRow, status: 'granted', decided_at: 't', decided_by: 'a' }], error: null });
    const row = await new SupabaseApprovalGateService(sb).decide({ id: 'gate-1', status: 'granted' });
    expect(row.status).toBe('granted');
  });

  it('wirft not_pending, wenn der RPC keine Zeile liefert', async () => {
    const { sb } = rpcClient({ data: null, error: null });
    await expect(
      new SupabaseApprovalGateService(sb).decide({ id: 'gate-1', status: 'denied' }),
    ).rejects.toMatchObject({ name: 'ApprovalGateDecisionError', code: 'not_pending' });
  });

  const cases: Array<[string, string]> = [
    ['approval_gate_self_approval', 'self_approval'],
    ['approval_gate_forbidden_role', 'forbidden_role'],
    ['approval_gate_not_found', 'not_found'],
    ['approval_gate_not_pending', 'not_pending'],
    ['approval_gate_unauthenticated', 'unauthenticated'],
    ['approval_gate_invalid_decision', 'invalid_input'],
    ['approval_gate_reason_too_long', 'invalid_input'],
    ['connection reset', 'unknown'],
  ];
  for (const [message, code] of cases) {
    it(`bildet „${message}“ auf den Code ${code} ab`, async () => {
      const { sb } = rpcClient({ data: null, error: { message } });
      await expect(
        new SupabaseApprovalGateService(sb).decide({ id: 'gate-1', status: 'granted' }),
      ).rejects.toMatchObject({ code });
    });
  }

  it('classifyDecisionError ist für unbekannte Meldungen fail-safe (unknown)', () => {
    expect(classifyDecisionError('')).toBe('unknown');
    expect(classifyDecisionError('ERROR: approval_gate_self_approval')).toBe('self_approval');
  });

  it('ApprovalGateDecisionError ist ein Error', () => {
    const err = new ApprovalGateDecisionError('self_approval', 'x');
    expect(err).toBeInstanceOf(Error);
  });
});
