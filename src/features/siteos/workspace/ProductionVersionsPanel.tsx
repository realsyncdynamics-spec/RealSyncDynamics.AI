// Production-Versionen mit „Zur Version zurückkehren" (P1-04).
//
// Die Liste kommt vom Server (`siteos/publish-history`), die Rückkehr läuft
// ausschließlich serverseitig (`siteos/publish-rollback`). Die Oberfläche
// leitet weder Rechte noch Freigaben selbst ab: `can_rollback` und
// `current` liefert der Server.

import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { Loader2, RotateCcw } from 'lucide-react';
import {
  listProductionVersions,
  rollbackProductionVersion,
  type ProductionHistoryResponse,
  type ProductionRollbackResponse,
} from '../siteOsApi';
import { SECTION_LABEL } from './panels';

const MONO = 'font-mono text-[10px] text-black/50';

type LoadState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'ready'; data: ProductionHistoryResponse }
  | { kind: 'error'; message: string };

export interface ProductionVersionsPanelProps {
  tenantId: string;
  blueprintId: string;
  /** Ändert sich nach jeder Veröffentlichung → Liste neu laden. */
  refreshKey?: string | null;
  onRolledBack?: (result: ProductionRollbackResponse) => void;
  /** Für Tests ersetzbar; Standard ist `window.confirm`. */
  confirm?: (message: string) => boolean;
}

function formatTime(iso: string): string {
  return iso.slice(0, 16).replace('T', ' ');
}

export function ProductionVersionsPanel(props: ProductionVersionsPanelProps): ReactElement {
  const { tenantId, blueprintId, refreshKey, onRolledBack } = props;
  const confirmFn = props.confirm ?? ((message: string) => window.confirm(message));
  const [state, setState] = useState<LoadState>({ kind: 'idle' });
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  const [actionInfo, setActionInfo] = useState('');

  const load = useCallback(async () => {
    setState({ kind: 'loading' });
    const result = await listProductionVersions({ tenant_id: tenantId, blueprint_id: blueprintId });
    if (result.kind === 'ok') {
      setState({ kind: 'ready', data: result.data });
    } else if (result.code === 'PROJECT_REQUIRED') {
      // Noch kein gebundenes Projekt = noch keine Production-Version.
      setState({
        kind: 'ready',
        data: { ok: true, project_id: '', current_deployment_id: null, can_rollback: false, versions: [] },
      });
    } else {
      setState({ kind: 'error', message: result.message });
    }
  }, [tenantId, blueprintId]);

  useEffect(() => { void load(); }, [load, refreshKey]);

  const rollback = async (deploymentId: string, label: string) => {
    if (pendingId) return; // Doppelklick: der Server ist zusätzlich idempotent.
    const ok = confirmFn(
      `Production auf ${label} zurücksetzen? Die aktuell veröffentlichte Version bleibt in der Liste und kann wieder aktiviert werden.`,
    );
    if (!ok) return;
    setPendingId(deploymentId);
    setActionError('');
    setActionInfo('');
    const result = await rollbackProductionVersion({
      tenant_id: tenantId,
      blueprint_id: blueprintId,
      target_deployment_id: deploymentId,
      confirm_rollback: true,
    });
    setPendingId(null);
    if (result.kind !== 'ok') {
      setActionError(`Zurücksetzen fehlgeschlagen: ${result.message}`);
      void load();
      return;
    }
    const { production, already_current } = result.data;
    if (already_current) {
      setActionInfo(`${label} ist bereits live.`);
    } else if (!production.recording_complete) {
      setActionInfo(`${label} ist live; Nachweis unvollständig: ${production.recording_warnings.join(' · ')}`);
    } else {
      setActionInfo(`${label} ist wieder live.`);
    }
    onRolledBack?.(result.data);
    void load();
  };

  return (
    <div className="text-[11px] leading-5" data-testid="production-versions">
      <div className={SECTION_LABEL}>Production-Versionen</div>
      {(state.kind === 'idle' || state.kind === 'loading') && (
        <p className="flex items-center gap-2 text-black/45" role="status">
          <Loader2 size={12} className="animate-spin" aria-hidden /> Versionen werden geladen …
        </p>
      )}
      {state.kind === 'error' && (
        <div role="alert" className="space-y-1">
          <p className="text-red-700">Versionen konnten nicht geladen werden: {state.message}</p>
          <button type="button" onClick={() => void load()} className="border border-black/15 px-2 py-1 hover:bg-black/[.03]">
            Erneut laden
          </button>
        </div>
      )}
      {state.kind === 'ready' && state.data.versions.length === 0 && (
        <p className="text-black/45">Noch keine Production-Veröffentlichung.</p>
      )}
      {state.kind === 'ready' && state.data.versions.length > 0 && (
        <ul className="space-y-2">
          {state.data.versions.map((version) => {
            const label = version.blueprint_version !== null
              ? `Version v${version.blueprint_version}`
              : `Version ${version.artifact_sha256.slice(0, 12)}`;
            const busy = pendingId === version.deployment_id;
            return (
              <li key={version.deployment_id} className="border border-black/10 p-2">
                <div className="flex flex-wrap items-center gap-x-2">
                  <span className="font-semibold">{label}</span>
                  {version.current && (
                    <span className="border border-emerald-700/40 px-1 text-[10px] uppercase tracking-wide text-emerald-800">live</span>
                  )}
                  <span className={MONO}>{version.artifact_sha256.slice(0, 12)}…</span>
                </div>
                <div className="text-black/50">
                  veröffentlicht {formatTime(version.deployed_at)}
                  {version.trigger === 'rollback' ? ` · zurückgekehrt ${formatTime(version.activated_at)}` : ''}
                </div>
                {!version.current && state.data.can_rollback && (
                  <button
                    type="button"
                    onClick={() => void rollback(version.deployment_id, label)}
                    disabled={pendingId !== null}
                    className="mt-1 inline-flex items-center gap-1 border border-black/15 px-2 py-1 hover:bg-black/[.03] disabled:opacity-50"
                  >
                    {busy ? <Loader2 size={12} className="animate-spin" aria-hidden /> : <RotateCcw size={12} aria-hidden />}
                    {busy ? 'Wird zurückgesetzt …' : 'Zur Version zurückkehren'}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {state.kind === 'ready' && !state.data.can_rollback && state.data.versions.length > 1 && (
        <p className="mt-2 text-black/45">Zurückkehren dürfen nur Inhaber und Admins.</p>
      )}
      {actionError && <p role="alert" className="mt-2 text-red-700">{actionError}</p>}
      {actionInfo && <p role="status" className="mt-2 text-black/60">{actionInfo}</p>}
    </div>
  );
}
