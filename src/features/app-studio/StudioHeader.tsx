/**
 * Kopfzeile einer Studio-App: Name, Status (aus der Status-SSoT), Workspace,
 * KI-Verbrauch und nötige Freigaben.
 *
 * KI-Verbrauch: gemessene Kosten des laufenden Monats aus derselben Quelle
 * wie `/app/costs` (`token_usage_monthly`). Bewusst KEIN „Guthaben“ und
 * keine „Credits“ — Runtime Credits sind laut `shared/pricing.ts` nicht
 * verkäuflich, und ein Restbetrag wäre ohne geprüfte Einheit des Deckels eine
 * Behauptung (ADR 0012, Frage F5).
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, ShieldCheck } from 'lucide-react';
import { STATUS_LABEL, getImplementation } from '../../product/implementation-status';
import { fetchTenantTokenMonthly } from '../governance/costApi';
import type { StudioAppManifest } from './contract';

type UsageState =
  | { kind: 'loading' }
  | { kind: 'ok'; costUsd: number }
  | { kind: 'unavailable' };

function useMonthlyAiCost(tenantId: string): UsageState {
  const [state, setState] = useState<UsageState>({ kind: 'loading' });
  useEffect(() => {
    let alive = true;
    setState({ kind: 'loading' });
    fetchTenantTokenMonthly(tenantId, 1)
      .then((rows) => {
        if (!alive) return;
        const thisMonth = new Date().toISOString().slice(0, 7);
        const costUsd = rows
          .filter((row) => row.month.startsWith(thisMonth))
          .reduce((sum, row) => sum + (row.total_cost_usd ?? 0), 0);
        setState({ kind: 'ok', costUsd });
      })
      .catch(() => {
        if (alive) setState({ kind: 'unavailable' });
      });
    return () => {
      alive = false;
    };
  }, [tenantId]);
  return state;
}

const APPROVER_LABEL: Record<StudioAppManifest['approvals'][number]['by'], string> = {
  owner_admin: 'Owner/Admin',
  policy: 'Richtlinie',
  none: 'keine Freigabe nötig',
};

function engineLabel(engine: StudioAppManifest['assistant']['engine']): string {
  switch (engine.kind) {
    case 'siteos-refine':
      return 'regelbasiert (SiteOS) · kein KI-Modell';
    case 'ai-gateway':
      return `AI Gateway · Profil ${engine.defaultProfile}`;
    case 'bot-runtime':
      return 'Bot-Laufzeit · Regelprüfung vor jeder Antwort';
    case 'agent-runtime':
      return 'Agenten-Laufzeit · jeder Lauf im Prüfpfad';
    case 'report':
      return 'Berichtserzeugung · kein KI-Modell';
    case 'evidence-chain':
      return 'Hash-Kette · Prüfung im Browser · kein KI-Modell';
  }
}

export function StudioHeader({
  app,
  tenantId,
  workspaceName,
}: {
  app: StudioAppManifest;
  tenantId: string;
  workspaceName: string | null;
}) {
  const status = getImplementation(app.statusRef)?.status;
  const usage = useMonthlyAiCost(tenantId);
  const engine = engineLabel(app.assistant.engine);

  return (
    <header
      className="flex flex-wrap items-start justify-between gap-3 border-b border-titanium-900 bg-obsidian-950/90 px-4 py-3"
      data-testid="studio-header"
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="truncate text-sm font-bold text-titanium-50">{app.name}</h2>
          <span
            className="border border-titanium-700 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-titanium-400"
            data-testid="studio-status"
          >
            {status ? STATUS_LABEL[status] : 'STATUS UNBEKANNT'}
          </span>
        </div>
        <p className="mt-1 text-xs text-titanium-400">{app.summary}</p>
        <p className="mt-1 font-mono text-[10px] text-titanium-500">Assistent: {engine}</p>
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] sm:grid-cols-3">
        <div>
          <dt className="text-titanium-500">Workspace</dt>
          <dd className="truncate text-titanium-200" data-testid="studio-workspace">
            {workspaceName ?? '—'}
          </dd>
        </div>
        <div>
          <dt className="text-titanium-500">KI-Verbrauch diesen Monat</dt>
          <dd className="font-mono text-titanium-200" data-testid="studio-usage">
            {usage.kind === 'loading' && '…'}
            {usage.kind === 'unavailable' && 'nicht verfügbar'}
            {usage.kind === 'ok' && (
              <Link to="/app/costs" className="underline underline-offset-4 hover:text-titanium-50">
                ${usage.costUsd.toFixed(2)} gemessen
              </Link>
            )}
          </dd>
        </div>
        <div className="col-span-2 sm:col-span-1">
          <dt className="flex items-center gap-1 text-titanium-500">
            <ShieldCheck size={11} className="text-carbon" /> Freigaben
          </dt>
          <dd>
            <ul className="text-titanium-300" data-testid="studio-approvals">
              {app.approvals.map((approval) => (
                <li key={approval.label}>
                  {approval.label}: <span className="text-titanium-500">{APPROVER_LABEL[approval.by]}</span>
                </li>
              ))}
            </ul>
          </dd>
        </div>
      </dl>

      {app.fullViewHref && (
        <Link
          to={app.fullViewHref}
          className="inline-flex items-center gap-1 text-xs text-titanium-400 underline underline-offset-4 hover:text-titanium-100"
        >
          Vollansicht <ExternalLink size={12} />
        </Link>
      )}
    </header>
  );
}
