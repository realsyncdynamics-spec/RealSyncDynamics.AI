// SYNC Browser — Bausteine für externe Tabs (AP-01) in der gemeinsamen
// Tab-Leiste des Arbeitsbereichs (WorkspaceTabBar, AP-WS1).
//
// Externe Tabs zeigen Domain, Sitzung, Browserstatus und den Zugriff von
// SYNC — immer „kein Zugriff“ (Entscheidung 07.12.2026, E-WS4: keine
// Fremdseiten-Bedienung durch SYNC im ersten Jahr).
import { Globe, ShieldOff, X } from 'lucide-react';
import { GOVERNANCE_MODULES } from '../../../components/governance-os/governanceModules';
import { activeProgramFor, programById } from '../../../core/workspace/programs';
import { OS_FOCUS_RING } from '../../../components/governance-os/osChrome';
import type { RemoteTab } from './syncTabs';

// Ein Programmregister (src/core/workspace/programs.ts, #2582); Governance-
// Bereiche ohne Programmeintrag fallen auf die Modulbezeichnung zurück.
export function productLabel(pathname: string): string {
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

interface RemoteTabItemProps {
  tab: RemoteTab;
  active: boolean;
  tabIndex: number;
  onActivate: (id: string) => void;
  onClose: (id: string) => void;
}

export function RemoteTabItem({ tab, active, tabIndex, onActivate, onClose }: RemoteTabItemProps) {
  return (
    <div
      className={`flex items-center shrink-0 border-b-2 ${
        active ? 'border-[var(--brand-champ,#F2C98A)] bg-obsidian-800' : 'border-transparent'
      }`}
    >
      <button
        type="button"
        role="tab"
        aria-selected={active}
        tabIndex={tabIndex}
        data-close-id={tab.id}
        data-testid={`remote-tab-${tab.id}`}
        onClick={() => onActivate(tab.id)}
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
        tabIndex={-1}
        onClick={() => onClose(tab.id)}
        aria-label={`Browser ${tab.sessionNumber} (${tab.host}) schließen`}
        className={`px-2 py-2 text-titanium-500 hover:text-titanium-100 ${OS_FOCUS_RING}`}
      >
        <X className="h-3 w-3" aria-hidden="true" />
      </button>
    </div>
  );
}
