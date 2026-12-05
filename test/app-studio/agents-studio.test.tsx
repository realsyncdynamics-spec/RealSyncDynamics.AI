/**
 * Agenten im App Studio (ADR 0012, Phase 3).
 *
 * Geprüft wird:
 *   - der Lauf geht mit Sitzungs-Mandant, gewähltem Agenten und Formular-Payload an runAgent
 *   - Ergebnis und Fehler werden angezeigt, nichts wird erfunden
 *   - der Verlauf kommt aus dem Sitzungs-Workspace; ein früherer Lauf lässt sich öffnen
 *   - ohne Läufe / bei Fehler im Verlauf: ehrlicher Hinweis
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('../../src/lib/supabase', () => ({ getSupabase: () => ({}) }));
// Das echte Formular lädt Freigaben über das Netz; hier zählt nur, dass sein Payload ankommt.
vi.mock('../../src/features/governance/agents/AgentRunForm', () => ({
  AgentRunForm: ({ onSubmit }: { onSubmit: (p: Record<string, unknown>) => void }) => (
    <button type="button" onClick={() => onSubmit({ sources: ['ChatGPT im Vertrieb'] })}>
      Formular absenden
    </button>
  ),
}));

import { AgentsStudio, type AgentsStudioProps } from '../../src/features/app-studio/apps/AgentsStudio';
import { AGENTS_APP, getStudioApp } from '../../src/features/app-studio/registry';
import type { AgentRunResult, AgentRunRow } from '../../src/features/governance/agents/agentsApi';

const okResult: AgentRunResult = {
  agentId: 'ai-discovery-agent',
  status: 'success',
  summary: '1 KI-System erkannt',
  findings: [],
  recommendations: [],
  auditEvents: [],
  metadata: {},
  run_id: 'run-1',
  persist_error: null,
};
const pastRow: AgentRunRow = {
  id: 'run-0', tenant_id: 'tenant-session', agent_id: 'risk-classification-agent', actor: 'x',
  status: 'success', summary: 'Früherer Lauf: Risiko begrenzt', created_at: '2026-12-01T10:00:00Z',
};

type RunFn = NonNullable<AgentsStudioProps['run']>;
type LoadRunsFn = NonNullable<AgentsStudioProps['loadRuns']>;

function renderStudio(opts: { run?: RunFn; loadRuns?: LoadRunsFn } = {}) {
  const run = vi.fn<RunFn>(opts.run ?? (async () => ({ ok: true, result: okResult })));
  const loadRuns = vi.fn<LoadRunsFn>(opts.loadRuns ?? (async () => [pastRow]));
  render(
    <MemoryRouter>
      <AgentsStudio header={<div />} tenantId="tenant-session" run={run} loadRuns={loadRuns} />
    </MemoryRouter>,
  );
  return { run, loadRuns };
}

beforeEach(() => vi.clearAllMocks());

describe('Agenten-Manifest', () => {
  it('ist registriert, ohne eigenes Freigabe-Gate wie /app/agents', () => {
    expect(getStudioApp('agents')).toBe(AGENTS_APP);
    expect(AGENTS_APP.entitlements).toEqual([]);
    expect(AGENTS_APP.assistant.engine.kind).toBe('agent-runtime');
  });
});

describe('AgentsStudio', () => {
  it('startet den Lauf mit Sitzungs-Mandant, Agent und Payload und zeigt das Ergebnis', async () => {
    const { run } = renderStudio();
    fireEvent.click(await screen.findByRole('button', { name: 'Formular absenden' }));
    expect(await screen.findByTestId('studio-agent-result')).toHaveTextContent('1 KI-System erkannt');
    expect(run).toHaveBeenCalledWith({
      agentId: 'ai-discovery-agent',
      tenantId: 'tenant-session',
      actor: 'app-studio',
      payload: { sources: ['ChatGPT im Vertrieb'] },
    });
  });

  it('zeigt einen Fehler ohne erfundenes Ergebnis', async () => {
    renderStudio({ run: async () => ({ ok: false, error: 'Kontingent erschöpft' }) });
    fireEvent.click(await screen.findByRole('button', { name: 'Formular absenden' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Kontingent erschöpft');
    expect(screen.getByTestId('studio-preview-empty')).toBeInTheDocument();
  });

  it('lädt den Verlauf aus dem Sitzungs-Workspace und öffnet einen früheren Lauf', async () => {
    const { loadRuns } = renderStudio();
    expect(loadRuns).toHaveBeenCalledWith('tenant-session');
    fireEvent.click(await screen.findByText('Früherer Lauf: Risiko begrenzt'));
    expect(screen.getByTestId('studio-agent-result')).toHaveTextContent('Früherer Lauf: Risiko begrenzt');
  });

  it('sagt ehrlich, wenn es keine Läufe gibt oder der Verlauf fehlt', async () => {
    renderStudio({ loadRuns: async () => [] });
    expect(await screen.findByTestId('studio-agent-runs-empty')).toHaveTextContent('Noch keine Läufe');
  });

  it('nennt den Verlaufsfehler statt eine leere Liste vorzutäuschen', async () => {
    renderStudio({ loadRuns: async () => { throw new Error('permission denied'); } });
    await waitFor(() => expect(screen.getByTestId('studio-agent-runs-empty')).toHaveTextContent('permission denied'));
  });
});
