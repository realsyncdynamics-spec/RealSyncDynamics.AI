import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  ApprovalGateRecord,
  ApprovalStatus,
  RiskLevel,
} from '../types';
import type {
  ApprovalGateService,
  DecideGateInput,
  OpenGateInput,
} from '../approvals';

/**
 * Postgres-backed ApprovalGateService. Writes to
 * `public.runtime_approval_gates` (Phase-0 migration). open() inserts a
 * pending gate (the requester is stamped server-side from `auth.uid()`);
 * decide() goes through the `decide_approval_gate` RPC (S2), which
 * transitions a gate exactly once and refuses self-approval.
 */
export class SupabaseApprovalGateService implements ApprovalGateService {
  constructor(private readonly sb: SupabaseClient) {}

  async open(input: OpenGateInput): Promise<ApprovalGateRecord> {
    const { data, error } = await this.sb
      .from('runtime_approval_gates')
      .insert({
        execution_id: input.execution_id,
        reason: input.reason,
        risk_level: input.risk_level,
        requested_action: input.requested_action,
        status: 'pending',
      })
      .select('*')
      .single();
    if (error || !data) {
      throw new Error(
        `runtime_approval_gates.insert failed: ${error?.message ?? 'no row'}`,
      );
    }
    return mapRow(data);
  }

  async get(id: string): Promise<ApprovalGateRecord | undefined> {
    const { data, error } = await this.sb
      .from('runtime_approval_gates')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) {
      throw new Error(`runtime_approval_gates.select failed: ${error.message}`);
    }
    return data ? mapRow(data) : undefined;
  }

  /**
   * S2: Entscheidung ausschließlich über `public.decide_approval_gate`
   * (SECURITY DEFINER). Direktes UPDATE ist für Mitglieder entzogen. Die
   * Funktion prüft Rolle (owner/admin/dpo), Mandant, „nicht Antragsteller“
   * und den atomaren Übergang aus `pending`. Entscheider ist immer
   * `auth.uid()` – `input.decided_by` wird bewusst nicht übertragen.
   */
  async decide(input: DecideGateInput): Promise<ApprovalGateRecord> {
    const { data, error } = await this.sb.rpc('decide_approval_gate', {
      p_gate_id: input.id,
      p_decision: input.status,
      p_reason: input.reason ?? null,
    });
    if (error) {
      throw new ApprovalGateDecisionError(
        classifyDecisionError(error.message),
        `decide_approval_gate failed for gate ${input.id}: ${error.message}`,
      );
    }
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) {
      throw new ApprovalGateDecisionError(
        'not_pending',
        `decide_approval_gate: gate ${input.id} is not pending or does not exist`,
      );
    }
    return mapRow(row as GateRow);
  }
}

export type ApprovalGateDecisionErrorCode =
  | 'unauthenticated'
  | 'not_found'
  | 'forbidden_role'
  | 'self_approval'
  | 'not_pending'
  | 'invalid_input'
  | 'unknown';

/** Fehler des Entscheidungswegs mit stabilem Code für UI und Tests. */
export class ApprovalGateDecisionError extends Error {
  constructor(
    readonly code: ApprovalGateDecisionErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ApprovalGateDecisionError';
  }
}

const ERROR_MARKERS: ReadonlyArray<[string, ApprovalGateDecisionErrorCode]> = [
  ['approval_gate_unauthenticated', 'unauthenticated'],
  ['approval_gate_not_found', 'not_found'],
  ['approval_gate_forbidden_role', 'forbidden_role'],
  ['approval_gate_self_approval', 'self_approval'],
  ['approval_gate_not_pending', 'not_pending'],
  ['approval_gate_invalid_decision', 'invalid_input'],
  ['approval_gate_reason_too_long', 'invalid_input'],
];

export function classifyDecisionError(message: string): ApprovalGateDecisionErrorCode {
  for (const [marker, code] of ERROR_MARKERS) {
    if (message.includes(marker)) return code;
  }
  return 'unknown';
}

interface GateRow {
  id: string;
  tenant_id: string;
  execution_id: string;
  reason: string;
  risk_level: RiskLevel;
  requested_action: string;
  status: ApprovalStatus;
  created_at: string;
  decided_at: string | null;
  decided_by: string | null;
  requested_by?: string | null;
}

function mapRow(row: GateRow): ApprovalGateRecord {
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    execution_id: row.execution_id,
    reason: row.reason,
    risk_level: row.risk_level,
    requested_action: row.requested_action,
    status: row.status,
    created_at: row.created_at,
    decided_at: row.decided_at,
    decided_by: row.decided_by,
    requested_by: row.requested_by ?? null,
  };
}
