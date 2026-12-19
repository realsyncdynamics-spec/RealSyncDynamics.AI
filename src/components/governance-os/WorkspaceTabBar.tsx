// Eine Tab-Leiste für den Arbeitsbereich (AP-WS1 + SYNC Browser AP-01):
// links die Aufgaben-Tabs der geöffneten Programme, danach die externen
// Browser-Tabs. Liegt unter der Kopfzeile; mobil horizontal scrollbar.
//
// Tastatur (WAI-ARIA Tabs): Pfeiltasten, Pos1 und Ende bewegen den Fokus,
// Eingabe/Leertaste aktiviert, Entf schließt den fokussierten Tab.
// Strg/Cmd+W ist nicht belegt: Browser geben die Taste nicht an Seiten
// weiter und würden sonst das ganze Browserfenster schließen.
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { AppWindow, X } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { programById, programStatus } from '../../core/workspace/programs';
import { OS_FOCUS_RING } from './osChrome';
import { ProgramStatusBadge } from './ProgramStatusBadge';
import { RemoteTabItem, productLabel } from '../../features/sync-browser/tabs/SyncTabBar';
import type { SyncTabsState } from '../../features/sync-browser/tabs/syncTabs';
import type { WorkspaceTab, WorkspaceTabsState } from './workspaceTabs';

interface WorkspaceTabBarProps {
  workspace: WorkspaceTabsState;
  remote: SyncTabsState;
  onActivateProgram: (tab: WorkspaceTab) => void;
  onCloseProgram: (tab: WorkspaceTab) => void;
  onActivateCurrentView: () => void;
  onActivateRemote: (id: string) => void;
  onCloseRemote: (id: string) => void;
}

const CURRENT_VIEW_KEY = 'current-view';

export function WorkspaceTabBar({
  workspace,
  remote,
  onActivateProgram,
  onCloseProgram,
  onActivateCurrentView,
  onActivateRemote,
  onCloseRemote,
}: WorkspaceTabBarProps) {
  const { pathname } = useLocation();
  const listRef = useRef<HTMLDivElement>(null);
  const [refocus, setRefocus] = useState(0);
  const handledRefocus = useRef(0);
  const selectedForFocus =
    remote.active.kind === 'remote' ? remote.active.id : workspace.activeId;

  // Nach dem Schließen: Fokus auf den nun ausgewählten Tab. Die Auswahl
  // folgt der Navigation erst einen Render später; bis dahin der erste Tab.
  useEffect(() => {
    if (refocus === handledRefocus.current) return;
    const list = listRef.current;
    if (!list) return;
    const selected = list.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    (selected ?? list.querySelector<HTMLElement>('[role="tab"]'))?.focus();
    if (selected) handledRefocus.current = refocus;
  }, [refocus, selectedForFocus]);

  // Mobil ist die Leiste schmaler als die Tabs: ausgewählten Tab sichtbar halten.
  useEffect(() => {
    const selected = listRef.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    const item = selected?.parentElement ?? selected;
    if (item && typeof item.scrollIntoView === 'function') {
      item.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, [selectedForFocus, workspace.tabs.length]);

  const hasPrograms = workspace.tabs.length > 0;
  const hasRemote = remote.remoteTabs.length > 0;
  if (!hasPrograms && !hasRemote) return null;

  const remoteActive = remote.active.kind === 'remote';
  // Eine Route außerhalb der Programme (z. B. Nachweise) bekommt nur dann
  // einen eigenen Tab, wenn externe Tabs offen sind — sonst führt kein Weg
  // zurück zur Programmansicht.
  const showCurrentView = hasRemote && workspace.activeId === null;
  const selectedKey = remoteActive
    ? selectedForFocus
    : workspace.activeId ?? (showCurrentView ? CURRENT_VIEW_KEY : null);
  const firstKey = showCurrentView ? CURRENT_VIEW_KEY : workspace.tabs[0]?.id ?? remote.remoteTabs[0]?.id;
  const tabIndexFor = (key: string) => (key === (selectedKey ?? firstKey) ? 0 : -1);

  const closeByKey = (key: string) => {
    const program = workspace.tabs.find((t) => t.id === key);
    if (program) onCloseProgram(program);
    else if (remote.remoteTabs.some((t) => t.id === key)) onCloseRemote(key);
    else return;
    setRefocus((n) => n + 1);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const list = listRef.current;
    if (!list) return;
    const tabs = Array.from(list.querySelectorAll<HTMLElement>('[role="tab"]'));
    const index = tabs.indexOf(document.activeElement as HTMLElement);
    if (index < 0) return;
    let next: number | null = null;
    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else if (event.key === 'Delete') {
      const key = tabs[index]?.dataset.closeId;
      if (key) {
        event.preventDefault();
        closeByKey(key);
      }
      return;
    }
    if (next === null) return;
    event.preventDefault();
    tabs[next]?.focus();
  };

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label="Arbeitsbereich-Tabs"
      onKeyDown={onKeyDown}
      className="shrink-0 flex items-stretch max-w-full overflow-x-auto overscroll-x-contain bg-obsidian-900 border-b border-titanium-900"
      data-testid="workspace-tab-bar"
    >
      {showCurrentView && (
        <button
          type="button"
          role="tab"
          aria-selected={selectedKey === CURRENT_VIEW_KEY}
          tabIndex={tabIndexFor(CURRENT_VIEW_KEY)}
          onClick={onActivateCurrentView}
          className={`flex shrink-0 items-center gap-1.5 px-3 py-2 text-xs whitespace-nowrap border-b-2 ${OS_FOCUS_RING} ${
            selectedKey === CURRENT_VIEW_KEY
              ? 'border-[var(--brand-champ,#F2C98A)] text-titanium-50 bg-obsidian-800'
              : 'border-transparent text-titanium-400 hover:text-titanium-100 hover:bg-obsidian-800'
          }`}
        >
          <AppWindow className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{productLabel(pathname)}</span>
        </button>
      )}

      {workspace.tabs.map((tab) => {
        const selected = selectedKey === tab.id;
        const program = programById(tab.programId);
        const status = program ? programStatus(program) : 'coming-soon';
        return (
          <div
            key={tab.id}
            className={`flex shrink-0 items-center border-b-2 ${
              selected ? 'border-[var(--brand-champ,#F2C98A)] bg-obsidian-800' : 'border-transparent'
            }`}
            data-testid={`workspace-tab-${tab.programId}`}
          >
            <button
              type="button"
              role="tab"
              aria-selected={selected}
              tabIndex={tabIndexFor(tab.id)}
              data-close-id={tab.id}
              onClick={() => onActivateProgram(tab)}
              title={tab.route}
              className={`flex items-center gap-1.5 pl-3 pr-1 py-2 text-xs whitespace-nowrap ${OS_FOCUS_RING} ${
                selected ? 'text-titanium-50' : 'text-titanium-400 hover:text-titanium-100'
              }`}
            >
              <AppWindow className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="max-w-[180px] truncate">{tab.title}</span>
              {status !== 'live' && <ProgramStatusBadge status={status} compact />}
            </button>
            <button
              type="button"
              tabIndex={-1}
              onClick={() => closeByKey(tab.id)}
              aria-label={`${tab.title} schließen`}
              className={`px-2 py-2 text-titanium-500 hover:text-titanium-100 ${OS_FOCUS_RING}`}
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        );
      })}

      {remote.remoteTabs.map((tab) => (
        <RemoteTabItem
          key={tab.id}
          tab={tab}
          active={selectedKey === tab.id}
          tabIndex={tabIndexFor(tab.id)}
          onActivate={onActivateRemote}
          onClose={(id) => closeByKey(id)}
        />
      ))}
    </div>
  );
}
