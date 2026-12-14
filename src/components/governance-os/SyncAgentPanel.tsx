// Ein SYNC-Panel rechts (AP-WS2, Entscheidung E-WS1 vom 07.12.2026):
// Assistent, Aktionen mit Freigabekarte und die Browser-Runtime als
// Abschnitte in einem Panel statt zweier Panels, die sich gegenseitig
// schließen. Der Assistent bleibt beim Abschnittswechsel gemountet, damit
// kein Gesprächsverlauf verloren geht.
import { lazy, Suspense, type KeyboardEvent } from 'react';
import { ChevronRight, X } from 'lucide-react';
import { useTenant } from '../../core/access/TenantProvider';
import { GovernanceChatSidebar } from './GovernanceChatSidebar';
import { SyncActionsSection } from '../../features/sync-agent/SyncActionsSection';
import type { GovernanceAgentId } from './governanceAgents';
import { OS_FOCUS_RING } from './osChrome';

// Erst beim Öffnen des Abschnitts laden — die Runtime ist groß.
const BrowserRuntimePanel = lazy(() =>
  import('../../features/governance/dashboard/BrowserRuntimePanel').then((m) => ({ default: m.BrowserRuntimePanel })),
);

export type SyncPanelSection = 'assistant' | 'actions' | 'runtime';

const SECTIONS: { id: SyncPanelSection; label: string }[] = [
  { id: 'assistant', label: 'Assistent' },
  { id: 'actions', label: 'Aktionen' },
  { id: 'runtime', label: 'Browser-Runtime' },
];

interface SyncAgentPanelProps {
  open: boolean;
  section: SyncPanelSection;
  onSectionChange: (section: SyncPanelSection) => void;
  onOpen: () => void;
  onClose: () => void;
  prefill?: { id: number; text: string; agent?: GovernanceAgentId } | null;
}

export function SyncAgentPanel({ open, section, onSectionChange, onOpen, onClose, prefill = null }: SyncAgentPanelProps) {
  if (!open) {
    return (
      <div className="hidden lg:flex w-8 shrink-0 flex-col items-center justify-center bg-obsidian-900 border-l border-titanium-900">
        <button
          type="button"
          onClick={onOpen}
          className={`flex flex-col items-center gap-1 py-4 text-titanium-600 hover:text-titanium-200 transition-colors ${OS_FOCUS_RING}`}
          aria-label="SYNC öffnen"
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
          <span
            className="font-mono text-[9px] uppercase tracking-widest text-titanium-600"
            style={{ writingMode: 'vertical-rl', textOrientation: 'mixed' }}
          >
            SYNC
          </span>
        </button>
      </div>
    );
  }

  const onTabKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = SECTIONS.findIndex((s) => s.id === section);
    let next: number | null = null;
    if (event.key === 'ArrowRight') next = (index + 1) % SECTIONS.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + SECTIONS.length) % SECTIONS.length;
    if (next === null) return;
    event.preventDefault();
    onSectionChange(SECTIONS[next]!.id);
    const tab = event.currentTarget.querySelector<HTMLElement>(`[data-section="${SECTIONS[next]!.id}"]`);
    tab?.focus();
  };

  return (
    <aside id="sync-agent-panel" className="rs-browser-drawer" aria-label="SYNC" data-testid="sync-agent-panel">
      <div className="rs-browser-drawer__head">
        <span className="font-mono text-xs uppercase tracking-widest">SYNC</span>
        <div role="tablist" aria-label="SYNC-Bereiche" className="flex items-stretch ml-2" onKeyDown={onTabKey}>
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              id={`sync-section-tab-${s.id}`}
              aria-selected={section === s.id}
              aria-controls={`sync-section-${s.id}`}
              tabIndex={section === s.id ? 0 : -1}
              data-section={s.id}
              onClick={() => onSectionChange(s.id)}
              className={`px-2.5 py-1.5 text-xs border-b-2 ${OS_FOCUS_RING} ${
                section === s.id
                  ? 'border-[var(--brand-champ,#F2C98A)] text-titanium-50'
                  : 'border-transparent text-titanium-400 hover:text-titanium-100'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onClose}
          className={`rs-apphead__icon-btn ml-auto ${OS_FOCUS_RING}`}
          aria-label="SYNC schließen"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div
        id="sync-section-assistant"
        role="tabpanel"
        aria-labelledby="sync-section-tab-assistant"
        hidden={section !== 'assistant'}
        className="flex flex-1 min-h-0 flex-col"
      >
        <GovernanceChatSidebar embedded open onClose={onClose} prefill={prefill} />
      </div>
      {section === 'actions' && (
        <div id="sync-section-actions" role="tabpanel" aria-labelledby="sync-section-tab-actions" className="rs-browser-drawer__body">
          <SyncActionsSection />
        </div>
      )}
      {section === 'runtime' && <RuntimeSection />}
    </aside>
  );
}

function RuntimeSection() {
  const { activeTenantId } = useTenant();
  return (
    <div
      id="sync-section-runtime"
      role="tabpanel"
      aria-labelledby="sync-section-tab-runtime"
      className="rs-browser-drawer__body"
      data-testid="browser-agent-drawer"
    >
      <Suspense fallback={null}>
        <BrowserRuntimePanel activeTenantId={activeTenantId ?? null} />
      </Suspense>
    </div>
  );
}
