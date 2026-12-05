/**
 * Agenten im App Studio (ADR 0012, Phase 3).
 *
 * Links: Agent wählen und starten — Formular aus `AGENT_INPUT_SCHEMAS`
 * (gleiches `AgentRunForm` wie das Agent Center), darunter die letzten Läufe.
 * Rechts: Ergebnis des Laufs (`AgentRunOutput`: Status, Zusammenfassung,
 * Befunde, Empfehlungen).
 *
 * Ausführung über die produktive Edge Function `enterprise-ai-os-agents-run`
 * (`runAgent`): JWT Pflicht, der Mandant im Body ist nur ein Anspruch und wird
 * serverseitig gegen die Mitgliedschaft geprüft; jeder Lauf zählt zu
 * `limit.agent_runs_monthly`.
 *
 * Verlauf: direkt aus `enterprise_agent_runs` mit der Sitzung des Nutzers
 * (RLS `is_tenant_member`). Bewusst NICHT über `fetchAgentRuns` — der ruft die
 * Liste mit dem Anon-Key ab, den die RLS-Policy (nur `authenticated`) ablehnt;
 * dort bleibt der Verlauf leer.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Bot as BotIcon, History, Loader2, Play } from 'lucide-react';
import { getSupabase } from '../../../lib/supabase';
import {
  AUTONOMY_LABELS,
  enterpriseAgents,
  runAgent,
  runRowToResult,
  type AgentId,
  type AgentRunResult,
  type AgentRunRow,
} from '../../governance/agents/agentsApi';
import { AGENT_INPUT_SCHEMAS } from '../../governance/agents/agentInputSchemas';
import { AgentRunForm } from '../../governance/agents/AgentRunForm';
import { AgentRunOutput } from '../../governance/agents/AgentRunOutput';
import { AppStudioLayout } from '../AppStudioLayout';

/** Letzte Läufe des Mandanten — RLS beschränkt auf Mitglieder. */
export async function loadRecentAgentRuns(tenantId: string, limit = 10): Promise<AgentRunRow[]> {
  const { data, error } = await getSupabase()
    .from('enterprise_agent_runs')
    .select('id, tenant_id, agent_id, actor, status, summary, created_at, findings, recommendations, metadata')
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return (data ?? []) as AgentRunRow[];
}

const RUNNABLE_AGENTS = enterpriseAgents.filter((agent) => agent.status !== 'inactive');

export interface AgentsStudioProps {
  header: ReactNode;
  tenantId: string;
  compact?: boolean;
  /** Für Tests ersetzbar. */
  run?: typeof runAgent;
  loadRuns?: typeof loadRecentAgentRuns;
}

export function AgentsStudio({
  header,
  tenantId,
  compact = false,
  run = runAgent,
  loadRuns = loadRecentAgentRuns,
}: AgentsStudioProps) {
  const [agentId, setAgentId] = useState<AgentId>(RUNNABLE_AGENTS[0]?.id as AgentId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<AgentRunResult | null>(null);
  const [runs, setRuns] = useState<AgentRunRow[] | null>(null);
  const [runsError, setRunsError] = useState('');

  const agent = useMemo(() => RUNNABLE_AGENTS.find((a) => a.id === agentId) ?? null, [agentId]);
  const fields = AGENT_INPUT_SCHEMAS[agentId] ?? [];

  const refreshRuns = useCallback(() => {
    loadRuns(tenantId)
      .then((rows) => {
        setRuns(rows);
        setRunsError('');
      })
      .catch((cause) => {
        setRuns([]);
        setRunsError(cause instanceof Error ? cause.message : 'Verlauf nicht verfügbar.');
      });
  }, [loadRuns, tenantId]);

  useEffect(() => {
    refreshRuns();
  }, [refreshRuns]);

  const start = async (payload: Record<string, unknown>) => {
    setBusy(true);
    setError('');
    try {
      const outcome = await run({ agentId, tenantId, actor: 'app-studio', payload });
      if (outcome.result) setResult(outcome.result);
      if (!outcome.ok) setError(outcome.error ?? 'Agent-Lauf fehlgeschlagen.');
      refreshRuns();
    } finally {
      setBusy(false);
    }
  };

  const assistant = (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-4 sm:p-5">
      <div className="flex items-center gap-2 text-sm font-bold">
        <BotIcon size={16} className="text-carbon" /> Agent starten
      </div>

      <label className="text-[11px] text-titanium-500">
        Agent
        <select
          value={agentId}
          onChange={(event) => {
            setAgentId(event.target.value as AgentId);
            setResult(null);
            setError('');
          }}
          className="mt-1 block w-full border border-titanium-700 bg-obsidian-800 p-2 text-xs text-titanium-50"
        >
          {RUNNABLE_AGENTS.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
              {a.status === 'experimental' ? ' · experimentell' : ''}
            </option>
          ))}
        </select>
      </label>

      {agent && (
        <div className="text-[11px] leading-5 text-titanium-400" data-testid="studio-agent-info">
          <p>{agent.description}</p>
          <p className="mt-1 font-mono text-[10px] text-titanium-500">
            {AUTONOMY_LABELS[agent.autonomyLevel]}
            {agent.humanApprovalRequired ? ' · Freigabe durch Menschen nötig' : ''}
          </p>
        </div>
      )}

      {fields.length > 0 ? (
        <AgentRunForm
          key={agentId}
          fields={fields}
          busy={busy}
          onSubmit={(payload) => void start(payload)}
          tenantId={tenantId}
          agentId={agentId}
        />
      ) : (
        <button
          type="button"
          onClick={() => void start({})}
          disabled={busy}
          className="inline-flex items-center justify-center gap-2 border border-titanium-700 bg-titanium-800 px-3 py-2.5 text-xs font-bold text-titanium-50 disabled:opacity-40"
        >
          {busy ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />} Lauf starten
        </button>
      )}

      {error && (
        <p className="text-xs text-amber-700" role="alert">
          {error}
        </p>
      )}

      <div className="border-t border-titanium-800 pt-3">
        <div className="flex items-center gap-2 text-[11px] font-bold text-titanium-300">
          <History size={13} /> Letzte Läufe
        </div>
        {runs === null ? (
          <p className="mt-2 text-[11px] text-titanium-500">wird geladen …</p>
        ) : runs.length === 0 ? (
          <p className="mt-2 text-[11px] text-titanium-500" data-testid="studio-agent-runs-empty">
            {runsError || 'Noch keine Läufe in diesem Workspace.'}
          </p>
        ) : (
          <ul className="mt-2 space-y-1" data-testid="studio-agent-runs">
            {runs.map((row) => (
              <li key={row.id}>
                <button
                  type="button"
                  onClick={() => setResult(runRowToResult(row))}
                  className="w-full border border-titanium-800 px-2 py-1.5 text-left text-[11px] text-titanium-300 hover:border-titanium-600"
                >
                  <span className="font-mono text-[10px] text-titanium-500">
                    {new Date(row.created_at).toLocaleString('de-DE')} · {row.status}
                  </span>
                  <span className="block truncate">{row.summary || row.agent_id}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );

  const preview = (
    <>
      <div className="mb-3 font-mono text-[10px] uppercase tracking-widest text-titanium-500">
        Ergebnis · gespeichert im Prüfpfad des Workspace
      </div>
      {result ? (
        <div className="flex-1 overflow-auto border border-titanium-800 bg-obsidian-900 p-4" data-testid="studio-agent-result">
          <AgentRunOutput result={result} />
        </div>
      ) : (
        <div
          className="flex min-h-[50vh] flex-1 items-center justify-center border border-titanium-800 bg-obsidian-900 p-6 text-center text-xs text-titanium-500"
          data-testid="studio-preview-empty"
        >
          {busy ? (
            <span className="inline-flex items-center gap-2">
              <Loader2 size={13} className="animate-spin" /> Agent läuft …
            </span>
          ) : (
            'Noch kein Ergebnis. Starten Sie links einen Agenten oder öffnen Sie einen früheren Lauf.'
          )}
        </div>
      )}
      <p className="mt-3 text-[11px] leading-5 text-titanium-400" data-testid="studio-agent-quota-note">
        Jeder Lauf zählt zum Monatskontingent für Agenten-Läufe.
      </p>
    </>
  );

  return (
    <AppStudioLayout header={header} assistant={assistant} preview={preview} compact={compact} testId="studio-app-agents" />
  );
}
