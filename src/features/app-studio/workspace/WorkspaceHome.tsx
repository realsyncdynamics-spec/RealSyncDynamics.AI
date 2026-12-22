/**
 * `/app/workspace` — Sync.AI Workspace: Startfläche nach dem Login.
 *
 * Vorlage: Claude-Design „Sync.AI Workspace – Dashboard und Module“.
 * Links die Apps in Gruppen, in der Mitte „Was möchtest du heute erledigen?“
 * mit Aufgaben-Eingabe und Modus-Wahl, darunter alle Apps als Kacheln.
 *
 * Eigene Fläche ohne `GovernanceBrowserShell`: Die Shell bringt eine zweite
 * Seitenleiste und den globalen Chat mit — hier gibt es genau eine
 * App-Navigation und keinen zweiten Assistenten (ADR 0012, Frage F2).
 * Die bisherige Governance-Übersicht bleibt unter `/governance/dashboard` erreichbar.
 *
 * Ehrlichkeit (AGENTS.md):
 *   - Status je App nur aus `implementation-status.ts`.
 *   - Kein „Guthaben“; Kosten stehen unter `/app/costs` (F5).
 *   - Die Aufgaben-Eingabe täuscht keine Antwort vor: „Build“ öffnet den
 *     Landingpage Builder, die anderen Modi melden, dass sie noch nicht an
 *     das AI Gateway angebunden sind.
 *   - Mandant nur aus der Sitzung (`useTenant`), nie aus der URL.
 */
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowUp, LayoutGrid, Plus } from 'lucide-react';
import { useTenant } from '../../../core/access/TenantProvider';
import { studioTenantFromSession } from '../contract';
import { useSupabaseAuth } from '../../supabase/SupabaseAuthContext';
import { createBuildHandoff } from './buildHandoff';
import { BetaAppBanner } from '../../../components/governance-os/BetaAppBanner';
import { PaymentGraceBanner } from '../../../components/governance-os/PaymentGraceBanner';
import {
  WORKSPACE_PRODUCTS,
  WORKSPACE_GROUPS,
  WORKSPACE_MODES,
  isWorkspaceAppOpenable,
  resolveWorkspaceTask,
  workspaceStatusLabel,
  type WorkspaceApp,
  type WorkspaceMode,
} from './workspaceApps';

const ACCENT = '#2563eb';

export default function WorkspaceHome() {
  const tenant = useTenant();
  const tenantId = studioTenantFromSession(tenant);
  const { user } = useSupabaseAuth();
  const userId = user?.id ?? '';
  const draftScope = JSON.stringify([userId, tenantId]);
  const workspaceName = tenant.tenants.find((t) => t.tenantId === tenantId)?.name ?? null;
  const navigate = useNavigate();
  const [mode, setMode] = useState<WorkspaceMode>('build');
  const [draftState, setDraftState] = useState({ scope: draftScope, text: '' });
  const draft = draftState.scope === draftScope ? draftState.text : '';
  const [notice, setNotice] = useState<string | null>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const result = resolveWorkspaceTask(mode, draft);
    if (result.kind === 'empty') return;
    if (result.kind === 'navigate') {
      if (tenant.loading || !tenantId || !userId) {
        setNotice('Kein aktiver Workspace. Bitte melden Sie sich an und wählen Sie einen Workspace.');
        return;
      }
      const token = createBuildHandoff(draft, tenantId, userId);
      if (!token) {
        setNotice('Die Aufgabe konnte nicht sicher übergeben werden. Bitte versuchen Sie es erneut.');
        return;
      }
      navigate(result.to, { state: { workspaceBuildHandoff: token } });
      return;
    }
    const label = WORKSPACE_MODES.find((m) => m.id === mode)?.label ?? mode;
    setNotice(
      `Der Modus „${label}“ ist noch nicht an das AI Gateway angebunden. Wählen Sie „Build“ oder links eine App.`,
    );
  };

  return (
    <div className="flex min-h-screen flex-col bg-white text-slate-800 md:flex-row" data-testid="workspace-home">
      <WorkspaceNav workspaceName={workspaceName} />

      <main className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-5 py-3">
          <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-slate-600">
            Sync & AI / Übersicht
          </span>
          <span className="flex-1" />
          <span className="font-mono text-[11px] text-slate-600" data-testid="workspace-tenant">
            {tenant.loading ? 'Workspace wird geladen …' : workspaceName ?? 'Kein Workspace aktiv'}
          </span>
          <Link to="/app/activation" className="text-xs font-medium text-slate-700 underline underline-offset-4">Einrichtung</Link>
          <Link to="/logout" className="text-xs font-medium text-slate-700 underline underline-offset-4">Abmelden</Link>
        </div>

        <PaymentGraceBanner light />
        <BetaAppBanner light />

        <div className="flex flex-1 flex-col items-center gap-7 px-6 pb-12 pt-16">
          <h1 className="text-center text-3xl font-semibold tracking-tight text-slate-900">
            Was möchtest du heute erledigen?
          </h1>

          <form
            onSubmit={submit}
            className="flex w-full max-w-3xl flex-col gap-3 border border-slate-200 bg-slate-50 px-4 py-4"
            data-testid="workspace-ask"
          >
            <label htmlFor="workspace-task" className="sr-only">
              Aufgabe beschreiben
            </label>
            <input
              id="workspace-task"
              value={draft}
              onChange={(e) => {
                setDraftState({ scope: draftScope, text: e.target.value });
                setNotice(null);
              }}
              placeholder="Beschreibe deine Aufgabe oder wähle links eine App"
              className="bg-transparent px-1 py-1.5 text-base text-slate-900 placeholder:text-slate-600 focus:outline-none"
            />
            <div className="flex flex-wrap items-center gap-2">
              {WORKSPACE_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setMode(m.id);
                    setNotice(null);
                  }}
                  aria-pressed={mode === m.id}
                  className={`h-9 border px-3.5 text-[13px] ${
                    mode === m.id
                      ? 'border-[#2563eb] bg-[#2563eb]/10 text-slate-900'
                      : 'border-slate-200 text-slate-600 hover:border-slate-400'
                  }`}
                >
                  {m.label}
                </button>
              ))}
              <span className="flex-1" />
              <button
                type="submit"
                aria-label="Aufgabe senden"
                className="flex h-10 w-10 items-center justify-center bg-[#2563eb] text-white disabled:opacity-40"
                disabled={draft.trim() === ''}
              >
                <ArrowUp size={18} />
              </button>
            </div>
          </form>

          {notice && (
            <p
              role="status"
              className="-mt-3 w-full max-w-3xl border border-dashed border-slate-300 px-3.5 py-2.5 text-[13px] text-slate-600"
              data-testid="workspace-notice"
            >
              {notice}
            </p>
          )}

          <section aria-labelledby="workspace-products-title" className="w-full max-w-5xl">
            <div className="mb-3">
              <h2 id="workspace-products-title" className="text-lg font-semibold text-slate-900">
                Plattformprodukte
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Neun Produktbereiche der Sync &amp; AI Infrastruktur. Der Status zeigt den belegten Implementierungsstand.
              </p>
            </div>
            <div className="grid w-full grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3" data-testid="workspace-tiles">
              {WORKSPACE_PRODUCTS.map((app) => (
                <AppTile key={app.id} app={app} />
              ))}
            </div>
          </section>

          <p className="w-full max-w-5xl text-xs text-slate-600">
            Status aus <code className="font-mono">implementation-status.ts</code>: PREVIEW = als Vorschau geführt ·
            COMING SOON = noch nicht gebaut oder angebunden · VORHANDEN = Ansicht im Code, ohne Statusnachweis.
            KI-Kosten stehen unter{' '}
            <Link to="/app/costs" className="underline underline-offset-4 hover:text-slate-800">
              Kosten
            </Link>
            .
          </p>
        </div>
      </main>
    </div>
  );
}

function WorkspaceNav({ workspaceName }: { workspaceName: string | null }) {
  return (
    <nav
      aria-label="Apps"
      className="flex w-full shrink-0 flex-col gap-3.5 border-b border-slate-200 bg-white px-3 py-4 md:w-64 md:border-b-0 md:border-r"
      data-testid="workspace-nav"
    >
      <div className="flex items-center gap-2.5 px-2 pb-2">
        <span
          aria-hidden="true"
          className="h-7 w-7 rounded-full"
          style={{ background: `radial-gradient(circle, #fff 0, #dbeafe 35%, ${ACCENT} 70%, transparent 100%)` }}
        />
        <div className="flex flex-col">
          <span className="text-[17px] font-bold tracking-wide text-slate-900">Sync &amp; AI</span>
          <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-slate-600">
            {workspaceName ?? 'Workspace'}
          </span>
        </div>
      </div>

      <Link
        to="/app/studio/landing-builder"
        className="flex h-11 items-center gap-2.5 border border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-900 hover:border-slate-400"
      >
        <Plus size={16} /> Neue Aufgabe
      </Link>

      {WORKSPACE_GROUPS.map((group) => (
        <div key={group.id} className="flex flex-col gap-0.5">
          <div className="px-2.5 pb-1 pt-1.5 font-mono text-[11px] uppercase tracking-[0.14em] text-slate-600">
            {group.label}
          </div>
          {group.apps.map((app) => (
            <NavItem key={app.id} app={app} />
          ))}
        </div>
      ))}

      <Link
        to="/app/studio/landing-builder"
        className="mt-auto flex items-center gap-2 px-2.5 py-2 text-xs text-slate-600 hover:text-slate-900"
      >
        <LayoutGrid size={13} /> Apps nebeneinander im App Studio
      </Link>
    </nav>
  );
}

function NavItem({ app }: { app: WorkspaceApp }) {
  const status = workspaceStatusLabel(app);
  const body = (
    <>
      <span className="h-2 w-2 shrink-0" style={{ background: ACCENT }} aria-hidden="true" />
      <span className="flex-1 truncate text-left">{app.name}</span>
      <span className="font-mono text-[10px] tracking-wide text-slate-600">{status}</span>
    </>
  );
  if (!isWorkspaceAppOpenable(app)) {
    return (
      <span
        aria-disabled="true"
        className="flex min-h-10 items-center gap-2.5 px-2.5 text-[13.5px] text-slate-500"
        data-testid={`workspace-nav-${app.id}`}
      >
        {body}
      </span>
    );
  }
  return (
    <Link
      to={app.route}
      aria-label={`${app.name} öffnen, Status ${status}`}
      className="flex min-h-10 items-center gap-2.5 px-2.5 text-[13.5px] text-slate-700 hover:bg-slate-50 hover:text-slate-900"
      data-testid={`workspace-nav-${app.id}`}
    >
      {body}
    </Link>
  );
}

function AppTile({ app }: { app: WorkspaceApp }) {
  const status = workspaceStatusLabel(app);
  const inner = (
    <>
      <span className="text-sm font-semibold text-slate-900">{app.name}</span>
      <span className="text-[13px] leading-snug text-slate-600">{app.description}</span>
      <span className="mt-auto font-mono text-[11px] tracking-wide text-slate-600">
        {status}
        {app.route ? ` · ${app.route}` : ''}
      </span>
    </>
  );
  const cls = 'flex min-h-28 flex-col gap-2 border p-4 text-left';
  if (!isWorkspaceAppOpenable(app)) {
    return (
      <div className={`${cls} border-slate-200 bg-white opacity-60`} aria-disabled="true" data-testid={`workspace-tile-${app.id}`}>
        {inner}
      </div>
    );
  }
  return (
    <Link
      to={app.route}
      className={`${cls} border-slate-200 bg-slate-50 hover:border-slate-400`}
      data-testid={`workspace-tile-${app.id}`}
    >
      {inner}
    </Link>
  );
}
