import { useEffect, useMemo, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Menu, Search, Shield, X } from 'lucide-react';
import { SEOHead } from '../../components/SEOHead';
import { GOV_APPS, NAV_GROUPS, TENANT } from '../catalog';
import { GovOsProvider, useGovOs } from '../GovOsContext';
import { SeverityChip } from '../components/ui';

function clockLabel(now: Date) {
  return now.toLocaleString('de-DE', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function ClassificationBar() {
  const { now } = useGovOs();
  return (
    <div className="flex h-7 items-center justify-between gap-3 border-b border-brass-700/60 bg-brass-900 px-3 font-mono text-[10px] tracking-[0.14em] text-brass-100 uppercase">
      <span className="truncate">
        {TENANT.classification} · {TENANT.classificationFull} · {TENANT.code}
      </span>
      <span className="hidden truncate sm:inline">
        Residenz {TENANT.residency} · MFA Pflicht · {clockLabel(now)}
      </span>
    </div>
  );
}

function SideNav({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav className="flex h-full flex-col">
      <Link to="/gov" className="flex items-center gap-2 border-b border-titanium-800 px-4 py-3">
        <Shield className="h-4 w-4 text-brass-400" strokeWidth={1.75} />
        <div className="min-w-0">
          <p className="font-display text-sm font-semibold text-titanium-50">Gov OS</p>
          <p className="truncate font-mono text-[10px] tracking-wider text-titanium-500 uppercase">
            {TENANT.operator} {TENANT.version}
          </p>
        </div>
      </Link>
      <div className="flex-1 overflow-y-auto px-2 py-3">
        {NAV_GROUPS.map((group) => (
          <div key={group.id} className="mb-3">
            <p className="px-2 pb-1 font-mono text-[10px] tracking-[0.18em] text-titanium-600 uppercase">
              {group.label}
            </p>
            <ul className="space-y-0.5">
              {GOV_APPS.filter((app) => app.group === group.id).map((app) => (
                <li key={app.id}>
                  <NavLink
                    to={app.path}
                    end={app.path === '/gov/os'}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      `flex items-center justify-between border px-2.5 py-2 text-xs ${
                        isActive
                          ? 'border-security-500/50 bg-security-500/15 text-titanium-50'
                          : 'border-transparent text-titanium-400 hover:border-titanium-800 hover:bg-obsidian-800 hover:text-titanium-100'
                      }`
                    }
                  >
                    <span>{app.label}</span>
                    <span className="font-mono text-[9px] tracking-wider text-titanium-600 uppercase">{app.short}</span>
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-titanium-800 px-4 py-3">
        <p className="truncate text-xs font-medium text-titanium-200">{TENANT.name}</p>
        <p className="truncate font-mono text-[10px] text-titanium-500">{TENANT.unit}</p>
      </div>
    </nav>
  );
}

function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    return GOV_APPS.filter(
      (app) =>
        !q ||
        app.label.toLowerCase().includes(q) ||
        app.description.toLowerCase().includes(q) ||
        app.id.includes(q),
    );
  }, [query]);

  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center bg-obsidian-950/80 pt-[12vh]" onClick={onClose}>
      <div className="w-full max-w-lg border border-titanium-700 bg-obsidian-900" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-titanium-800 px-3 py-2">
          <Search className="h-4 w-4 text-titanium-500" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="App, Vorgang, Automation…"
            className="w-full bg-transparent text-sm text-titanium-100 placeholder:text-titanium-600 focus:outline-none"
          />
          <kbd className="border border-titanium-700 px-1.5 py-0.5 font-mono text-[10px] text-titanium-500">ESC</kbd>
        </div>
        <ul className="max-h-80 overflow-y-auto">
          {items.map((app) => (
            <li key={app.id}>
              <button
                type="button"
                className="flex w-full items-start justify-between gap-3 px-3 py-2.5 text-left hover:bg-obsidian-800"
                onClick={() => {
                  navigate(app.path);
                  onClose();
                }}
              >
                <span>
                  <span className="block text-sm text-titanium-100">{app.label}</span>
                  <span className="block text-xs text-titanium-500">{app.description}</span>
                </span>
                <span className="font-mono text-[10px] text-titanium-600 uppercase">{app.group}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function ShellInner() {
  const { automations } = useGovOs();
  const location = useLocation();
  const [palette, setPalette] = useState(false);
  const [mobile, setMobile] = useState(false);
  const current = GOV_APPS.find((app) => app.path === location.pathname) ?? GOV_APPS[0];
  const gates = automations.filter((a) => a.status === 'waiting').length;
  const running = automations.filter((a) => a.status === 'running').length;

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette((v) => !v);
      }
      if (e.key === 'Escape') setPalette(false);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-obsidian-950 text-titanium-100">
      <SEOHead
        title={`${current.label} · Gov OS | RealSyncDynamics.AI`}
        description={current.description}
        canonical={location.pathname}
        noIndex
      />
      <ClassificationBar />
      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-64 shrink-0 border-r border-titanium-800 bg-obsidian-900 lg:block">
          <SideNav />
        </aside>
        {mobile && (
          <div className="fixed inset-0 z-40 bg-obsidian-950/80 lg:hidden" onClick={() => setMobile(false)}>
            <aside className="h-full w-72 border-r border-titanium-800 bg-obsidian-900" onClick={(e) => e.stopPropagation()}>
              <div className="flex justify-end border-b border-titanium-800 p-2">
                <button type="button" onClick={() => setMobile(false)} aria-label="Navigation schließen">
                  <X className="h-4 w-4 text-titanium-400" />
                </button>
              </div>
              <SideNav onNavigate={() => setMobile(false)} />
            </aside>
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-12 items-center justify-between gap-3 border-b border-titanium-800 bg-obsidian-900 px-3">
            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                className="flex h-8 w-8 items-center justify-center border border-titanium-800 text-titanium-400 lg:hidden"
                onClick={() => setMobile(true)}
                aria-label="Navigation öffnen"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div className="min-w-0">
                <p className="truncate font-mono text-[10px] tracking-wider text-titanium-500 uppercase">
                  {TENANT.code} / {current.group}
                </p>
                <p className="truncate text-sm font-semibold text-titanium-50">{current.label}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <SeverityChip level="running" label={`${running} läuft`} />
              <SeverityChip level="waiting" label={`${gates} gate`} />
              <button
                type="button"
                onClick={() => setPalette(true)}
                className="hidden items-center gap-2 border border-titanium-800 px-2.5 py-1.5 text-xs text-titanium-400 hover:border-titanium-600 sm:flex"
              >
                <Search className="h-3.5 w-3.5" />
                Suchen
                <kbd className="border border-titanium-700 px-1 font-mono text-[10px]">⌘K</kbd>
              </button>
            </div>
          </header>
          <main className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6">
              <Outlet />
            </div>
          </main>
          <footer className="hidden items-center gap-1 overflow-x-auto border-t border-titanium-800 bg-obsidian-900 px-2 py-1.5 md:flex">
            {GOV_APPS.slice(0, 10).map((app) => (
              <NavLink
                key={app.id}
                to={app.path}
                end={app.path === '/gov/os'}
                className={({ isActive }) =>
                  `shrink-0 border px-2.5 py-1 font-mono text-[10px] tracking-wider uppercase ${
                    isActive
                      ? 'border-security-500/60 bg-security-500/15 text-titanium-50'
                      : 'border-transparent text-titanium-500 hover:border-titanium-800 hover:text-titanium-200'
                  }`
                }
              >
                {app.short}
              </NavLink>
            ))}
          </footer>
        </div>
      </div>
      <CommandPalette open={palette} onClose={() => setPalette(false)} />
    </div>
  );
}

export function GovOsShell() {
  return (
    <GovOsProvider>
      <ShellInner />
    </GovOsProvider>
  );
}
