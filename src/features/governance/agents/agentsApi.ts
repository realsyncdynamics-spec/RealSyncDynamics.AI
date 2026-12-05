// Frontend wrapper around the Enterprise AI OS agent Edge Functions.
//
// - Run:   POST enterprise-ai-os-agents-run         (public, via functions.invoke)
// - Runs:  PostgREST enterprise_agent_runs           (Sitzung, RLS is_tenant_member)
//
// Die Agenten-Definitionen kommen aus der lokalen Registry
// (src/lib/enterprise-ai-os/agents/registry.ts) — kein Netzwerk nötig.

import { getSupabase } from '../../../lib/supabase';
import { enterpriseAgents } from '../../../lib/enterprise-ai-os/agents/registry';
import type {
  AgentId,
  AgentAutonomyLevel,
  AgentStatus,
} from '../../../lib/enterprise-ai-os/agents/types';

export { enterpriseAgents };
export type { AgentId };

export interface AgentRunResult {
  agentId: AgentId;
  status: 'success' | 'blocked' | 'requires_approval' | 'error';
  summary: string;
  findings: Array<Record<string, unknown>>;
  recommendations: Array<Record<string, unknown>>;
  auditEvents: Array<Record<string, unknown>>;
  metadata: Record<string, unknown>;
  run_id: string | null;
  persist_error: string | null;
}

export interface AgentRunRow {
  id: string;
  tenant_id: string | null;
  agent_id: string;
  actor: string;
  status: string;
  summary: string;
  created_at: string;
  // Full run detail (returned by enterprise-ai-os-agent-runs-list). Optional so
  // older cached responses without these fields still typecheck.
  findings?: Array<Record<string, unknown>>;
  recommendations?: Array<Record<string, unknown>>;
  metadata?: Record<string, unknown>;
}

/**
 * Counts runs created in the same UTC month as `now`. Agent runs are metered
 * per calendar month (entitlement limit.agent_runs_monthly), so this is the
 * billable count the Agent Center surfaces. Rows with an unparseable
 * created_at are ignored.
 */
export function countRunsThisMonth(rows: AgentRunRow[], now: Date = new Date()): number {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  let count = 0;
  for (const r of rows) {
    const t = new Date(r.created_at);
    if (!Number.isNaN(t.getTime()) && t.getUTCFullYear() === y && t.getUTCMonth() === m) count++;
  }
  return count;
}

export const AUTONOMY_LABELS: Record<AgentAutonomyLevel, string> = {
  observe_only: 'Nur Beobachten',
  recommend_only: 'Nur Empfehlen',
  human_approval_required: 'Freigabe erforderlich',
  limited_execution: 'Begrenzte Ausführung',
};

export const AGENT_STATUS_LABELS: Record<AgentStatus, string> = {
  active: 'Aktiv',
  inactive: 'Inaktiv',
  experimental: 'Experimentell',
  requires_configuration: 'Konfiguration nötig',
};

/**
 * Adapts a stored history row into the AgentRunResult shape rendered by
 * AgentRunOutput, so a past run can be re-opened from the history list.
 * Missing detail fields (older rows) degrade to empty lists.
 */
export function runRowToResult(row: AgentRunRow): AgentRunResult {
  return {
    agentId: row.agent_id as AgentId,
    status: (row.status as AgentRunResult['status']) ?? 'success',
    summary: row.summary ?? '',
    findings: row.findings ?? [],
    recommendations: row.recommendations ?? [],
    auditEvents: [],
    metadata: row.metadata ?? {},
    run_id: row.id,
    persist_error: null,
  };
}

/** Calls `enterprise-ai-os-agents-run`. */
export async function runAgent(input: {
  agentId: AgentId;
  tenantId?: string;
  actor?: string;
  payload?: Record<string, unknown>;
}): Promise<{ ok: boolean; error?: string; result?: AgentRunResult }> {
  const sb = getSupabase();
  const { data, error } = await sb.functions.invoke('enterprise-ai-os-agents-run', {
    body: {
      agentId: input.agentId,
      tenantId: input.tenantId,
      actor: input.actor ?? 'dashboard-user',
      payload: input.payload ?? {},
    },
  });
  if (error) return { ok: false, error: error.message };
  const result = data as AgentRunResult;
  if (result.status === 'error') {
    return { ok: false, error: result.summary || 'Agent-Lauf fehlgeschlagen', result };
  }
  return { ok: true, result };
}

/**
 * Letzte Läufe, neueste zuerst — direkt aus `enterprise_agent_runs` mit der
 * Sitzung des Nutzers.
 *
 * Warum nicht mehr über `enterprise-ai-os-agent-runs-list`: Der Aufruf ging
 * mit dem Anon-Key, und die Function liest mit dem Anon-Client. Die
 * RLS-Policy erlaubt SELECT aber nur `TO authenticated` mit
 * `is_tenant_member(tenant_id)` (Migration 20260723000001) — der Verlauf im
 * Agent Center blieb dadurch immer leer. Mit der Sitzung greift dieselbe
 * Policy und liefert genau die Läufe der eigenen Mandanten.
 */
export async function fetchAgentRuns(tenantId?: string, limit = 25): Promise<AgentRunRow[]> {
  let query = getSupabase()
    .from('enterprise_agent_runs')
    .select('id, tenant_id, agent_id, actor, status, summary, created_at, findings, recommendations, metadata');
  if (tenantId) query = query.eq('tenant_id', tenantId);
  const { data, error } = await query
    .order('created_at', { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 100));
  if (error) throw new Error(error.message);
  return (data ?? []) as AgentRunRow[];
}
