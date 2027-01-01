// GovernanceBrowserShell — browserartiger Governance-OS-Rahmen für alle /app/* Routen.
// Handoff v2 §5: 248px-Seitenleiste, 56px-Kopfzeile, mobile Tab-Bar mit fünf Tabs;
// alle übrigen Bereiche (Klassifizierung, Abrechnung, Module) im Burger-Menü.
//
// Layout ab `lg`: TopBar → [Sidebar + Canvas + SyncAgentPanel] → StatusBar
// Darunter: TopBar → (Burger-Menü mit GovernanceTabs) → Canvas → MobileBottomNav
// SYNC Browser (AP-01): Eine echte URL aus der Adressleiste öffnet einen
// externen Tab (eigene Sitzung „Browser N“). Produkt- und externe Tabs liegen
// in derselben Oberfläche; ein Modulwechsel aktiviert den Produkt-Tab, externe
// Tabs bleiben offen. SYNC hat auf externe Tabs keinen Zugriff
// (src/features/sync-browser/tabs/syncTabs.ts).
// Aufgaben-Tabs (AP-WS1): Jedes geöffnete Programm hat einen Tab in derselben
// Leiste (WorkspaceTabBar); höchstens 8, je Nutzer und Mandant gespeichert.
// Command Center: Ctrl/Cmd+K öffnet die Befehlspalette über dem Shell-Chrome.
import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { WorkspaceToolsContext } from './WorkspaceToolsContext';
import { SiteOsTools } from './SiteOsTools';
import { BrowserTopBar } from './BrowserTopBar';
import { GovernanceTabs } from './GovernanceTabs';
import { GovernanceSidebar } from './GovernanceSidebar';
import { SyncComposer } from './SyncComposer';
import { GovernanceCanvas } from './GovernanceCanvas';
import { GovernanceStatusBar } from './GovernanceStatusBar';
import { MobileBottomNavigation } from './MobileBottomNavigation';
import { EmbeddedBrowserCanvas } from './EmbeddedBrowserCanvas';
import { SyncAgentPanel, type SyncPanelSection } from './SyncAgentPanel';
import { PaymentGraceBanner } from './PaymentGraceBanner';
import { BetaAppBanner } from './BetaAppBanner';
import { CommandCenter } from './CommandCenter';
import {
  buildCommandCatalog,
  isCommandRunnable,
  type CommandDefinition,
} from './commandCenterCatalog';
import { RouteEntitlementGate } from '../../core/access/RouteEntitlementGate';
import { AppGate } from '../../features/auth/AppGate';
import { auditPathFor } from '../../features/audit/auditPrefill';
import { MobileShellMenu } from './MobileShellMenu';
import { ASSISTANT_PROMPT_EVENT, type AssistantPromptDetail } from './assistantPrompt';
import { WorkspaceTabBar } from './WorkspaceTabBar';
import { useWorkspaceTabs } from './useWorkspaceTabs';
import { MAX_WORKSPACE_TABS, neighbourAfterClose, type WorkspaceTab } from './workspaceTabs';
import {
  INITIAL_SYNC_TABS,
  MAX_REMOTE_TABS,
  activeRemoteTab,
  canOpenRemoteTab,
  parseRemoteUrl,
  syncTabsReducer,
} from '../../features/sync-browser/tabs/syncTabs';
import '../../styles/governance-os-app.css';

interface GovernanceBrowserShellProps {
  children: React.ReactNode;
}

/**
 * Browser shell for /app/* — always behind AppGate so ungated sibling
 * routes cannot render an anonymous empty shell that looks broken.
 * Routes that already wrap AppGate outside are double-gated (harmless).
 */
export function GovernanceBrowserShell({ children }: GovernanceBrowserShellProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const studio = location.pathname.replace(/\/$/, '') === '/app/studio';
  // Ein SYNC-Panel rechts (AP-WS2): Assistent, Aktionen, Browser-Runtime.
  const [syncPanel, setSyncPanel] = useState<{ open: boolean; section: SyncPanelSection }>({
    open: false,
    section: 'assistant',
  });
  const [toolsOpen, setToolsOpen] = useState(false);
  const openSyncSection = useCallback((section: SyncPanelSection) => {
    setToolsOpen(false);
    setSyncPanel({ open: true, section });
  }, []);
  const toggleSyncSection = useCallback(
    (section: SyncPanelSection) => {
      setToolsOpen(false);
      setSyncPanel((p) => (p.open && p.section === section ? { ...p, open: false } : { open: true, section }));
    },
    [],
  );
  const assistantOpen = syncPanel.open && syncPanel.section === 'assistant';
  const browserAgentOpen = syncPanel.open && syncPanel.section === 'runtime';
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [tabs, dispatchTabs] = useReducer(syncTabsReducer, INITIAL_SYNC_TABS);
  // Für Event-Listener, die nur einmal registriert werden.
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const [tabLimitNotice, setTabLimitNotice] = useState(false);
  const workspaceTabs = useWorkspaceTabs();
  const [commandCenterOpen, setCommandCenterOpen] = useState(false);
  // Vorbefüllter Text für den Assistenten; `id` erzwingt das Übernehmen auch
  // bei gleichem Text.
  const [assistantPrompt, setAssistantPrompt] = useState<
    { id: number; text: string; agent?: AssistantPromptDetail['agent'] } | null
  >(null);

  const openTools = useCallback(() => {
    setSyncPanel((p) => ({ ...p, open: false }));
    setToolsOpen(true);
  }, []);

  const commandItems = useMemo(() => buildCommandCatalog(), []);

  // Eine Navigation gehört zum Produkt-Tab: Sie darf nicht unter einem
  // externen Tab verschwinden, auch nicht beim erneuten Aufruf derselben URL.
  // Externe Tabs bleiben dabei offen und sind über die Tab-Leiste erreichbar.
  useEffect(() => {
    dispatchTabs({ type: 'activate_product' });
    setMobileMenuOpen(false);
  }, [location.key]);

  const handleLoadUrl = useCallback((url: string) => {
    if (!parseRemoteUrl(url)) return;
    if (!canOpenRemoteTab(tabsRef.current)) {
      setTabLimitNotice(true);
      return;
    }
    setTabLimitNotice(false);
    dispatchTabs({ type: 'open_remote', url });
  }, []);

  useEffect(() => {
    const onOpenBrowser = (event: Event) => {
      const custom = event as CustomEvent<{ url?: string }>;
      const requestedUrl = custom.detail?.url?.trim();
      if (!requestedUrl) return;
      handleLoadUrl(requestedUrl);
    };
    window.addEventListener('realsync:browser-open', onOpenBrowser);
    return () => window.removeEventListener('realsync:browser-open', onOpenBrowser);
  }, [handleLoadUrl]);
  useEffect(() => {
    const onPrompt = (event: Event) => {
      const detail = (event as CustomEvent<AssistantPromptDetail>).detail;
      const text = detail?.prompt?.trim();
      if (!text) return;
      setToolsOpen(false);
      setAssistantPrompt({ id: Date.now(), text, agent: detail?.agent });
      openSyncSection('assistant');
    };
    window.addEventListener(ASSISTANT_PROMPT_EVENT, onPrompt);
    return () => window.removeEventListener(ASSISTANT_PROMPT_EVENT, onPrompt);
  }, [openSyncSection]);

  const activeRemote = activeRemoteTab(tabs);
  const handleCloseRemote = (id: string) => {
    setTabLimitNotice(false);
    dispatchTabs({ type: 'close_remote', id });
  };
  // Der Scan ist eine Programmfunktion: Die Navigation aktiviert den
  // Produkt-Tab, der externe Tab bleibt offen.
  // Programm-Tab aktivieren = zu seiner Route navigieren; der Navigations-
  // effekt oben blendet einen aktiven externen Tab aus.
  const handleActivateProgram = (tab: WorkspaceTab) => {
    if (!activeRemote && workspaceTabs.state.activeId === tab.id) return;
    navigate(tab.route);
  };
  // Schließt der Nutzer den sichtbaren Programm-Tab, wird der Nachbar aktiv;
  // ohne Nachbarn geht es zum SYNC-Start.
  const handleCloseProgram = (tab: WorkspaceTab) => {
    const visible = !activeRemote && workspaceTabs.state.activeId === tab.id;
    const next = visible ? neighbourAfterClose(workspaceTabs.state.tabs, tab.id) : null;
    workspaceTabs.closeTab(tab.id);
    if (visible) navigate(next?.route ?? '/app/start');
  };
  const handleScan = (url: string) => {
    navigate(auditPathFor(url, 'app-embedded-scan'));
  };

  const handleRunCommand = useCallback(
    (item: CommandDefinition) => {
      if (!isCommandRunnable(item)) return;
      if (item.actionId === 'open-assistant') {
        openSyncSection('assistant');
        return;
      }
      if (item.path) {
        navigate(item.path);
      }
    },
    [navigate, openSyncSection],
  );

  // Kein Freitext-Intent mehr (P0-5): Er ging per Router-State an
  // `/app/dashboard`, gelesen wurde er nur von `AgentOsPanel`, das auf keiner
  // erreichbaren Route gemountet ist — der Intent verpuffte. Ohne
  // `onSubmitIntent` bietet die Palette nur ausführbare Befehle an.

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
        return;
      }
      if (!(e.metaKey || e.ctrlKey)) return;
      if (e.key.toLowerCase() !== 'k') return;
      // Ignore when the event is already handled by a nested editor that
      // legitimately wants Ctrl+K (none today in the shell chrome).
      e.preventDefault();
      setCommandCenterOpen((open) => !open);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <AppGate>
      <WorkspaceToolsContext.Provider value={openTools}>
      {/* `rs-app`: Handoff-v2-Palette für alle /app/*-Flächen (governance-os-app.css). */}
      <div className="os-chrome dashboard-context rs-app h-screen h-dvh flex flex-col bg-obsidian-950 text-titanium-100 overflow-hidden">
        <BrowserTopBar
          onOpenTools={openTools}
          mobileMenuOpen={mobileMenuOpen}
          onToggleMobile={() => setMobileMenuOpen((v) => !v)}
          onOpenAssistant={() => toggleSyncSection('assistant')}
          assistantOpen={assistantOpen}
          browserAgentOpen={browserAgentOpen}
          onToggleBrowserAgent={() => toggleSyncSection('runtime')}
          onOpenCommandCenter={() => setCommandCenterOpen(true)}
          onLoadUrl={handleLoadUrl}
          activeEmbedUrl={activeRemote?.url}
        />

        {/* Zahlungshinweis über den Tabs: Während der Grace Period ändert sich
            sonst nichts, und der Kunde stünde am achten Tag ohne Vorwarnung vor
            einem eingeschränkten Konto. Rendert sich selbst weg, wenn kein
            Zahlungsverzug vorliegt. */}
        <PaymentGraceBanner />
        {studio ? (
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/10 px-4 py-2 text-xs">
            <span>Studio · Projekte in der Mitte erstellen</span>
            <button type="button" className="text-amber-200 underline underline-offset-4" onClick={() => openSyncSection('assistant')}>
              KI einrichten und Fragen stellen
            </button>
          </div>
        ) : <BetaAppBanner />}

        <WorkspaceTabBar
          workspace={workspaceTabs.state}
          remote={tabs}
          onActivateProgram={handleActivateProgram}
          onCloseProgram={handleCloseProgram}
          onActivateCurrentView={() => dispatchTabs({ type: 'activate_product' })}
          onActivateRemote={(id) => dispatchTabs({ type: 'activate_remote', id })}
          onCloseRemote={handleCloseRemote}
        />
        {workspaceTabs.state.evictedTitle && (
          <div
            role="status"
            className="shrink-0 flex items-center justify-between gap-3 px-4 py-2 text-xs text-titanium-200 bg-obsidian-900 border-b border-titanium-800"
          >
            <span>
              „{workspaceTabs.state.evictedTitle}“ wurde geschlossen: Höchstens {MAX_WORKSPACE_TABS} Programme
              können gleichzeitig offen sein.
            </span>
            <button
              type="button"
              onClick={workspaceTabs.dismissNotice}
              className="text-titanium-400 hover:text-titanium-100 underline underline-offset-2"
            >
              Ausblenden
            </button>
          </div>
        )}
        {tabLimitNotice && (
          <div
            role="status"
            className="shrink-0 px-4 py-2 text-xs text-titanium-200 bg-obsidian-900 border-b border-titanium-800"
          >
            Höchstens {MAX_REMOTE_TABS} externe Browser-Tabs gleichzeitig. Schließe einen Tab, um eine weitere Seite zu öffnen.
          </div>
        )}

        {mobileMenuOpen && (
          <nav
            id="governance-mobile-menu"
            aria-label="Systemmenü"
            className="lg:hidden max-h-[50dvh] overflow-y-auto shrink-0 border-b border-titanium-800"
            onClick={(event) => {
              if ((event.target as HTMLElement).closest('a')) setMobileMenuOpen(false);
            }}
          >
            <MobileShellMenu />
            <GovernanceTabs />
            <button
              type="button"
              className="w-full px-4 py-3 text-left text-sm text-titanium-200 bg-obsidian-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-rs-cyan)]"
              onClick={() => {
                setMobileMenuOpen(false);
                setCommandCenterOpen(true);
              }}
            >
              Module und Aktionen suchen
            </button>
          </nav>
        )}

        {/* Ein Gate für jede Route der Shell: RouteEntitlementGate liest das
            Zugriffsregister (core/access/featureAccess.ts) gegen die wirksamen
            Entitlements — dieselbe Quelle wie der Server, inklusive Grace
            Period und Add-on-Grants. Freie Flächen passieren unverändert. */}
        <div className="flex flex-1 overflow-hidden min-h-0">
          {/* Modulnavigation ab `lg` links statt oben — Entwurfs-Layout.
              Auf schmalen Geraeten bleibt es beim Burger-Menue oben und der
              Tab-Bar unten; die Sidebar blendet sich dort selbst aus. */}
          <GovernanceSidebar />

          {/* Mitte: Programm-Oberfläche bzw. externer Tab, darunter immer das
              SYNC-Eingabefeld. Der Produkt-Tab bleibt gemountet, während ein
              externer Tab aktiv ist: Beim Zurückwechseln geht kein
              Programmzustand verloren. */}
          <div className="flex flex-1 flex-col min-w-0 min-h-0">
            <div className="flex flex-1 min-w-0 min-h-0" hidden={Boolean(activeRemote)} data-testid="product-tab-panel">
              <GovernanceCanvas>
                <RouteEntitlementGate>{children}</RouteEntitlementGate>
              </GovernanceCanvas>
            </div>
            {activeRemote && (
              <div className="flex flex-1 min-w-0 min-h-0 flex-col" data-testid="remote-tab-panel">
                <EmbeddedBrowserCanvas
                  key={activeRemote.id}
                  url={activeRemote.url}
                  onClose={() => handleCloseRemote(activeRemote.id)}
                  onScan={handleScan}
                />
              </div>
            )}
            {(!studio || activeRemote) && <SyncComposer />}
          </div>

          <SiteOsTools open={toolsOpen} onClose={() => setToolsOpen(false)} onLoadUrl={handleLoadUrl}
            onAssistant={() => openSyncSection('assistant')}
            onBrowserAgent={() => openSyncSection('runtime')} />

          <SyncAgentPanel
            open={syncPanel.open}
            section={syncPanel.section}
            onSectionChange={openSyncSection}
            onOpen={() => openSyncSection(syncPanel.section)}
            onClose={() => setSyncPanel((p) => ({ ...p, open: false }))}
            prefill={assistantPrompt}
          />
        </div>

        <MobileBottomNavigation />

        <div className="hidden lg:block">
          <GovernanceStatusBar />
        </div>

        <CommandCenter
          open={commandCenterOpen}
          onClose={() => setCommandCenterOpen(false)}
          items={commandItems}
          onRun={handleRunCommand}
        />
      </div>
      </WorkspaceToolsContext.Provider>
    </AppGate>
  );
}
