import { Link, useLocation } from 'react-router-dom';
import { Sparkles, Menu, X, Search, LogOut, ShieldCheck, Globe, PanelRight } from 'lucide-react';
import { useSupabaseAuth } from '../../features/supabase/SupabaseAuthContext';
import { useLang } from '../../i18n/useLang';
import { initialsFromEmail } from '../../features/governance/handoff/enforcementModel';
import { OS_FOCUS_RING } from './osChrome';
import { APP_HEADER_HEIGHT } from './app-theme';
import { SHELL_TITLES, activeShellNav } from './shellNav';
import '../../styles/governance-os-app.css';

interface BrowserTopBarProps {
  mobileMenuOpen: boolean;
  onToggleMobile: () => void;
  onOpenAssistant: () => void;
  /** Zustand der ausklappbaren Panels rechts (für aria-expanded). */
  assistantOpen?: boolean;
  browserAgentOpen?: boolean;
  onToggleBrowserAgent?: () => void;
  onOpenCommandCenter: () => void;
  onLoadUrl: (url: string) => void;
  activeEmbedUrl?: string;
  onOpenTools?: () => void;
}

/**
 * Kopfzeile der App — Handoff v2 §5 (56px, Titel 15px Inter Tight + Sub 13px).
 *
 * Suche und Seiten-OS rechts. URL-Eingabe, Audit, Sprache und weitere
 * Navigation liegen im Seiten-OS. Assistent und Browser-Agent bleiben
 * als kompakte Schalter erreichbar.
 * „RUNTIME LIVE" aus dem Entwurf fehlt bewusst: Es gibt keinen Laufzeit-
 * Status, der diese Aussage deckt. „Login" entfällt, weil hier nur
 * angemeldete Nutzer landen — an seiner Stelle steht „Abmelden".
 */
export function BrowserTopBar({
  mobileMenuOpen,
  onToggleMobile,
  onOpenAssistant,
  assistantOpen = false,
  browserAgentOpen = false,
  onToggleBrowserAgent,
  onOpenCommandCenter,
  onOpenTools,
}: BrowserTopBarProps) {
  const { pathname } = useLocation();
  const { logout, isAuthenticated, user } = useSupabaseAuth();
  const { t } = useLang();
  const titles = SHELL_TITLES[activeShellNav(pathname) ?? 'app'];
  const initials = initialsFromEmail(user?.email ?? null);

  async function handleSignOut() {
    await logout();
    // Full navigation clears in-memory tenant/entitlement state.
    window.location.href = '/';
  }

  return (
    <header className="rs-apphead rs-ui" style={{ minHeight: APP_HEADER_HEIGHT }}>
      {/* Mobile-Menü Toggle — system drawer entry */}
      <button
        type="button"
        onClick={onToggleMobile}
        className={`rs-apphead__icon-btn lg:hidden ${OS_FOCUS_RING}`}
        aria-label={mobileMenuOpen ? 'Systemmenü schließen' : 'Systemmenü öffnen'}
        aria-expanded={mobileMenuOpen}
        aria-controls={mobileMenuOpen ? 'governance-mobile-menu' : undefined}
      >
        {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
      </button>

      {/* Logo-Mark nur mobil — ab lg trägt die Seitenleiste die Marke. */}
      <Link to="/app/dashboard" className="rs-logo-mark lg:hidden" aria-label="Governance OS — Übersicht">
        <ShieldCheck className="h-4 w-4" aria-hidden="true" />
      </Link>

      <div className="flex min-w-0 flex-col">
        <span className="rs-apphead__title">{t(titles.title)}</span>
        <span className="rs-apphead__sub hidden sm:block">{t(titles.sub)}</span>
      </div>

      <div className="flex-1" />

      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={onOpenCommandCenter}
          className="rs-chip-sm hidden sm:inline-flex"
          aria-label="Command Center öffnen"
        >
          <Search className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden lg:inline">{t('shellSearch')}</span>
          <kbd className="rs-kbd hidden md:inline">⌘K</kbd>
        </button>
        {onOpenTools && <button type="button" className="rs-chip-sm" onClick={onOpenTools} aria-label="Seiten-OS öffnen">
          <PanelRight className="h-4 w-4" aria-hidden="true" /><span>Seiten-OS</span>
        </button>}
        {/* Rechts oben zum Ausklappen: Assistent und Browser-Agent — immer nur
            eines offen (GovernanceBrowserShell). */}
        <button
          type="button"
          onClick={onOpenAssistant}
          className="rs-chip-sm"
          aria-expanded={assistantOpen}
          aria-label={t('shellAssistant')}
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />

        </button>
        {onToggleBrowserAgent && (
          <button
            type="button"
            onClick={onToggleBrowserAgent}
            className="rs-chip-sm"
            aria-expanded={browserAgentOpen}
            aria-controls={browserAgentOpen ? 'browser-agent-drawer' : undefined}
            aria-label={t('shellBrowserAgent')}
            data-testid="topbar-browser-agent"
          >
            <Globe className="h-3.5 w-3.5" aria-hidden="true" />

          </button>
        )}
        {isAuthenticated && (
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="rs-apphead__icon-btn"
            aria-label="Abmelden"
            title={t('shellLogout')}
          >
            <LogOut className="h-4 w-4" />
          </button>
        )}
        {initials && (
          <span className="rs-avatar" title={user?.email} aria-label={user?.email} data-testid="shell-avatar">
            {initials}
          </span>
        )}
      </div>
    </header>
  );
}
