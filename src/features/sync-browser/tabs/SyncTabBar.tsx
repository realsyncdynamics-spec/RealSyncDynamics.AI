// SYNC Browser — Tab-Leiste über der Arbeitsfläche (AP-01).
//
// Ein Produkt-Tab (die aktuelle Programmroute) und bis zu MAX_REMOTE_TABS
// externe Tabs. Externe Tabs zeigen Domain, Sitzung, Browserstatus und den
// Zugriff von SYNC — in AP-01 immer „kein Zugriff“.
import { AppWindow, Globe, ShieldOff, X } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { GOVERNANCE_MODULES } from '../../../components/governance-os/governanceModules';
import { activeProgramFor, programById } from '../../../core/workspace/programs';
import { OS_FOCUS_RING } from '../../../components/governance-os/osChrome';
import type { RemoteTab, SyncTabsState } from './syncTabs';

interface SyncTabBarProps {
  state: SyncTabsState;
  onActivateProduct: () => void;
  onActivateRemote: (id: string) => void;
  onCloseRemote: (id: string) => void;
}

// Ein Programmregister (src/core/workspace/programs.ts, #2582); Governance-
// Bereiche ohne Programmeintrag fallen auf die Modulbezeichnung zurück.
function productLabel(pathname: string): string {
  const program = programById(activeProgramFor(pathname));
  if (program) return program.label;
  const match = GOVERNANCE_MODULES
    .filter((m) => pathname === m.route || pathname.startsWith(`${m.route}/`))
    .sort((a, b) => b.route.length - a.route.length)[0];
  return match?.label ?? 'Programm';
}

const BROWSER_STATE_LABEL: Record<RemoteTab['browserState'], string> = {
  not_connected: 'Kein Cloud-Browser verbunden',
};

export function SyncTabBar({ state, onActivateProduct, onActivateRemote, onCloseRemote }: SyncTabBarProps) {
  const { pathname } = useLocation();
  // Ohne externen Tab gibt es nur die Programmansicht — keine eigene Leiste.
  if (state.remoteTabs.length === 0) return null;

  const productActive = state.active.kind === 'product';

  return (
    <div
      role="tablist"
      aria-label="SYNC Browser Tabs"
      className="shrink-0 flex items-stretch overflow-x-auto bg-obsidian-900 border-b border-titanium-900"
      data-testid="sync-tab-bar"
    >
      <button
        type="button"
        role="tab"
        aria-selected={productActive}
        onClick={onActivateProduct}
        className={`flex items-center gap-1.5 px-3 py-2 text-xs whitespace-nowrap border-b-2 ${OS_FOCUS_RING} ${
          productActive
            ? 'border-[var(--brand-champ,#F2C98A)] text-titanium-50 bg-obsidian-800'
            : 'border-transparent text-titanium-400 hover:text-titanium-100 hover:bg-obsidian-800'
        }`}
      >
        <AppWindow className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{productLabel(pathname)}</span>
      </button>

      {state.remoteTabs.map((tab) => {
        const active = state.active.kind === 'remote' && state.active.id === tab.id;
        return (
          <div
            key={tab.id}
            className={`flex items-center border-b-2 ${
              active ? 'border-[var(--brand-champ,#F2C98A)] bg-obsidian-800' : 'border-transparent'
            }`}
          >
            <button
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`remote-tab-${tab.id}`}
              onClick={() => onActivateRemote(tab.id)}
              title={`${tab.url} · ${BROWSER_STATE_LABEL[tab.browserState]} · SYNC hat keinen Zugriff`}
              className={`flex items-center gap-1.5 pl-3 pr-1 py-2 text-xs whitespace-nowrap ${OS_FOCUS_RING} ${
                active ? 'text-titanium-50' : 'text-titanium-400 hover:text-titanium-100'
              }`}
            >
              <Globe className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="font-mono text-[10px] text-titanium-500">Browser {tab.sessionNumber}</span>
              <span className="max-w-[160px] truncate">{tab.host}</span>
              <span
                className="flex items-center gap-1 font-mono text-[9px] uppercase tracking-wider text-titanium-500 border border-titanium-800 px-1.5 py-0.5"
                data-testid={`sync-access-${tab.id}`}
              >
                <ShieldOff className="h-2.5 w-2.5" aria-hidden="true" />
                SYNC: kein Zugriff
              </span>
            </button>
            <button
              type="button"
              onClick={() => onCloseRemote(tab.id)}
              aria-label={`Browser ${tab.sessionNumber} (${tab.host}) schließen`}
              className={`px-2 py-2 text-titanium-500 hover:text-titanium-100 ${OS_FOCUS_RING}`}
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
