// GovernanceBrowserShell — browserartiger Governance-OS-Rahmen für alle /app/* Routen.
// Handoff v2 §5: 248px-Seitenleiste, 56px-Kopfzeile, mobile Tab-Bar mit fünf Tabs;
// alle übrigen Bereiche (Klassifizierung, Abrechnung, Module) im Burger-Menü.
//
// Layout ab `lg`: TopBar → [Sidebar + Canvas + GovernanceChatSidebar] → StatusBar
// Darunter: TopBar → (Burger-Menü mit GovernanceTabs) → Canvas → MobileBottomNav
// Embedded Browser: Address-Bar-Eingabe einer echten URL öffnet EmbeddedBrowserCanvas
// über dem Canvas; Chat-Sidebar bleibt seitlich sichtbar.
// Command Center: Ctrl/Cmd+K öffnet die Befehlspalette über dem Shell-Chrome.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
import { GovernanceChatSidebar } from './GovernanceChatSidebar';
import { BrowserAgentDrawer } from './BrowserAgentDrawer';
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
  const [toolsOpen, setToolsOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  // Browser-Agent rechts; schließt den Assistenten und umgekehrt.
  const [browserAgentOpen, setBrowserAgentOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [embeddedUrl, setEmbeddedUrl] = useState<string | null>(null);
  const [commandCenterOpen, setCommandCenterOpen] = useState(false);
  // Vorbefüllter Text für den Assistenten; `id` erzwingt das Übernehmen auch
  // bei gleichem Text.
  const [assistantPrompt, setAssistantPrompt] = useState<
    { id: number; text: string; agent?: AssistantPromptDetail['agent'] } | null
  >(null);

  const openTools = useCallback(() => {
    setAssistantOpen(false);
    setBrowserAgentOpen(false);
    setToolsOpen(true);
  }, []);

  const commandItems = useMemo(() => buildCommandCatalog(), []);

  // An embedded page belongs to the current navigation entry. It must not
  // cover the next module, including a new visit to the same dashboard URL.
  useEffect(() => {
    setEmbeddedUrl(null);
    setMobileMenuOpen(false);
  }, [location.key]);

  const handleLoadUrl = (url: string) => setEmbeddedUrl(url);

  useEffect(() => {
    const onOpenBrowser = (event: Event) => {
      const custom = event as CustomEvent<{ url?: string }>;
      const requestedUrl = custom.detail?.url?.trim();
      if (!requestedUrl) return;
      handleLoadUrl(requestedUrl);
    };
    window.addEventListener('realsync:browser-open', onOpenBrowser);
    return () => window.removeEventListener('realsync:browser-open', onOpenBrowser);
  }, []);
  useEffect(() => {
    const onPrompt = (event: Event) => {
      const detail = (event as CustomEvent<AssistantPromptDetail>).detail;
      const text = detail?.prompt?.trim();
      if (!text) return;
      setToolsOpen(false);
      setAssistantPrompt({ id: Date.now(), text, agent: detail?.agent });
      setBrowserAgentOpen(false);
      setAssistantOpen(true);
    };
    window.addEventListener(ASSISTANT_PROMPT_EVENT, onPrompt);
    return () => window.removeEventListener(ASSISTANT_PROMPT_EVENT, onPrompt);
  }, []);

  const handleCloseEmbed = () => setEmbeddedUrl(null);
  const handleScan = (url: string) => {
    navigate(auditPathFor(url, 'app-embedded-scan'));
    setEmbeddedUrl(null);
  };

  const handleRunCommand = useCallback(
    (item: CommandDefinition) => {
      if (!isCommandRunnable(item)) return;
      if (item.actionId === 'open-assistant') {
        setToolsOpen(false);
        setBrowserAgentOpen(false);
        setAssistantOpen(true);
        return;
      }
      if (item.path) {
        navigate(item.path);
      }
    },
    [navigate],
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
          onOpenAssistant={() => {
            setToolsOpen(false);
            setBrowserAgentOpen(false);
            setAssistantOpen((v) => !v);
          }}
          assistantOpen={assistantOpen}
          browserAgentOpen={browserAgentOpen}
          onToggleBrowserAgent={() => {
            setToolsOpen(false);
            setAssistantOpen(false);
            setBrowserAgentOpen((v) => !v);
          }}
          onOpenCommandCenter={() => setCommandCenterOpen(true)}
          onLoadUrl={handleLoadUrl}
          activeEmbedUrl={embeddedUrl ?? undefined}
        />

        {/* Zahlungshinweis über den Tabs: Während der Grace Period ändert sich
            sonst nichts, und der Kunde stünde am achten Tag ohne Vorwarnung vor
            einem eingeschränkten Konto. Rendert sich selbst weg, wenn kein
            Zahlungsverzug vorliegt. */}
        <PaymentGraceBanner />
        <BetaAppBanner />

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
              className="w-full px-4 py-3 text-left text-sm text-titanium-200 bg-obsidian-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#00B8D4]"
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

          {/* Mitte: Programm-Oberfläche, darunter immer das SYNC-Eingabefeld. */}
          <div className="flex flex-1 flex-col min-w-0 min-h-0">
            {embeddedUrl ? (
              <EmbeddedBrowserCanvas
                url={embeddedUrl}
                onClose={handleCloseEmbed}
                onScan={handleScan}
              />
            ) : (
              <GovernanceCanvas>
                <RouteEntitlementGate>{children}</RouteEntitlementGate>
              </GovernanceCanvas>
            )}
            <SyncComposer />
          </div>

        <SiteOsTools open={toolsOpen} onClose={() => setToolsOpen(false)} onLoadUrl={handleLoadUrl}
          onAssistant={() => { setToolsOpen(false); setBrowserAgentOpen(false); setAssistantOpen(true); }}
          onBrowserAgent={() => { setToolsOpen(false); setAssistantOpen(false); setBrowserAgentOpen(true); }} />

          <BrowserAgentDrawer open={browserAgentOpen} onClose={() => setBrowserAgentOpen(false)} />

          {/* Claude.ai-style Agent Sidebar: 380px open, 32px collapsed strip */}
          <GovernanceChatSidebar
            open={assistantOpen}
            onClose={() => setAssistantOpen((v) => !v)}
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
