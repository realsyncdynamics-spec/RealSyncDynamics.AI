import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

vi.mock('../../../src/components/governance-os/PaymentGraceBanner', () => ({
  PaymentGraceBanner: () => null,
}));
vi.mock('../../../src/components/governance-os/GovernanceTabs', () => ({
  GovernanceTabs: () => <Link to="/app/evidence">Nachweise öffnen</Link>,
}));
// Die Seitenleiste ist ab `lg` die Modulnavigation — vorher lag sie als
// Tab-Leiste oben. Der Mock traegt deshalb einen echten Link: Ohne ihn
// haette der Desktop-Fall ueberhaupt keinen Navigationsweg, und der Test
// unten wuerde ein Verhalten pruefen, das es so nicht mehr gibt.
vi.mock('../../../src/components/governance-os/GovernanceSidebar', () => ({
  GovernanceSidebar: () => (
    <>
      <Link to="/app/evidence">Nachweise öffnen</Link>
      <Link to="/app/voice">Voice öffnen</Link>
      <Link to="/app/voice/einstellungen">Voice-Einstellungen öffnen</Link>
      <Link to="/app/compliance">Compliance öffnen</Link>
      <Link to="/app/workflows">Workflow öffnen</Link>
    </>
  ),
}));
// Mandant für die Speicherung der Aufgaben-Tabs (AP-WS1); je Test setzbar.
const tenantState = vi.hoisted(() => ({ id: null as string | null }));
vi.mock('../../../src/core/access/TenantProvider', () => ({
  TenantProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useTenant: () => ({ activeTenantId: tenantState.id }),
  useOptionalTenant: () => ({ activeTenantId: tenantState.id }),
}));
vi.mock('../../../src/components/governance-os/GovernanceCanvas', () => ({
  GovernanceCanvas: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="canvas">{children}</div>
  ),
}));
vi.mock('../../../src/components/governance-os/GovernanceStatusBar', () => ({
  GovernanceStatusBar: () => null,
}));
vi.mock('../../../src/components/governance-os/MobileBottomNavigation', () => ({
  MobileBottomNavigation: () => null,
}));
vi.mock('../../../src/components/governance-os/GovernanceChatSidebar', () => ({
  GovernanceChatSidebar: ({ open }: { open: boolean }) => (
    <div data-testid="assistant" data-open={open ? '1' : '0'} />
  ),
}));
vi.mock('../../../src/components/governance-os/GovernanceAddressBar', () => ({
  GovernanceAddressBar: ({ onLoadUrl }: { onLoadUrl: (url: string) => void }) => (
    <button onClick={() => onLoadUrl('https://example.com')}>Website öffnen</button>
  ),
}));
vi.mock('../../../src/components/governance-os/EmbeddedBrowserCanvas', () => ({
  EmbeddedBrowserCanvas: () => <div data-testid="embedded-page" />,
}));
// Nav-Schlösser (MobileShellMenu) lesen tenant_entitlements über useTenant —
// hier ohne TenantProvider: alles offen, Schloss-Logik prüft navAccess.test.ts.
vi.mock('../../../src/components/governance-os/useNavLock', () => ({
  useNavLock: () => () => ({ locked: false, missing: [], minPlan: null, source: 'none' }),
  navLockTitle: (label: string) => label,
}));
vi.mock('../../../src/core/access/RouteEntitlementGate', () => ({
  RouteEntitlementGate: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('../../../src/features/supabase/SupabaseAuthContext', () => ({
  useSupabaseAuth: () => ({
    isAuthenticated: true,
    isLoading: false,
    user: { id: 'test-user' },
    logout: vi.fn().mockResolvedValue(undefined),
  }),
}));

import { useWorkspaceTools } from '../../../src/components/governance-os/WorkspaceToolsContext';
import { GovernanceBrowserShell } from '../../../src/components/governance-os/GovernanceBrowserShell';

function LocationProbe() {
  const { pathname } = useLocation();
  return <div data-testid="location">{pathname}</div>;
}

function renderShell(initial = '/app/home', extra?: React.ReactNode) {
  return render(
    <MemoryRouter initialEntries={[initial]}>
      <Routes>
        <Route
          path="*"
          element={
            <GovernanceBrowserShell>
              <LocationProbe />
              {extra}
              <div>shell-body</div>
            </GovernanceBrowserShell>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

describe('GovernanceBrowserShell — Command Center', () => {
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.removeAttribute('open'); };
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('öffnet das Command Center mit Ctrl+K', () => {
    renderShell();
    expect(screen.queryByRole('dialog', { name: 'Command Center' })).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(screen.getByRole('dialog', { name: 'Command Center' })).toBeInTheDocument();
  });

  it('öffnet das mobile Systemmenü und schließt nach einer Modulwahl', () => {
    renderShell();
    fireEvent.click(screen.getByRole('button', { name: 'Systemmenü öffnen' }));
    const menu = screen.getByRole('navigation', { name: 'Systemmenü' });
    expect(screen.getByRole('button', { name: 'Systemmenü schließen' })).toHaveAttribute('aria-controls', menu.id);
    fireEvent.click(within(menu).getByRole('link', { name: 'Nachweise öffnen' }));
    expect(screen.queryByRole('navigation', { name: 'Systemmenü' })).not.toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/app/evidence');
  });

  it('öffnet die Befehlssuche aus dem mobilen Menü', () => {
    renderShell();
    fireEvent.click(screen.getByRole('button', { name: 'Systemmenü öffnen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Module und Aktionen suchen' }));
    expect(screen.getByRole('dialog', { name: 'Command Center' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Systemmenü' })).not.toBeInTheDocument();
  });

  it('schließt das mobile Menü mit Escape', () => {
    renderShell();
    fireEvent.click(screen.getByRole('button', { name: 'Systemmenü öffnen' }));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('navigation', { name: 'Systemmenü' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Systemmenü öffnen' })).toHaveAttribute('aria-expanded', 'false');
  });

  it.each(['/app/home', '/app/evidence'])('entfernt die Website beim Modulwechsel von %s', (initial) => {
    renderShell(initial);
    fireEvent.click(screen.getByRole('button', { name: 'Seiten-OS öffnen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Website öffnen' }));
    expect(screen.getByTestId('embedded-page')).toBeInTheDocument();
    // Modulwechsel ueber die Seitenleiste — der Weg, den der Desktop seit
    // dem Wegfall der oberen Tab-Leiste tatsaechlich nimmt.
    fireEvent.click(screen.getByRole('link', { name: 'Nachweise öffnen' }));
    expect(screen.queryByTestId('embedded-page')).not.toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/app/evidence');
  });

  it.each([
    ['Website prüfen', '/audit'],
    ['Nachweise', '/app/evidence'],
    ['Berichte', '/app/reports'],
  ])('öffnet %s über das Seiten-OS und schließt das Panel', (label, destination) => {
    renderShell();
    fireEvent.click(screen.getByRole('button', { name: 'Seiten-OS öffnen' }));
    const panel = screen.getByRole('dialog', { name: 'Tools & Optionen' });
    fireEvent.click(within(panel).getByRole('link', { name: label }));
    expect(screen.getByTestId('location')).toHaveTextContent(destination);
    expect(screen.queryByRole('dialog', { name: 'Tools & Optionen' })).not.toBeInTheDocument();
  });


  it('trennt Tools und Optionen im gemeinsamen Seiten-OS', () => {
    renderShell();
    fireEvent.click(screen.getByRole('button', { name: 'Seiten-OS öffnen' }));
    const panel = screen.getByRole('dialog', { name: 'Tools & Optionen' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Optionen' }));
    expect(within(panel).getByRole('link', { name: 'Plan & Abrechnung' })).toBeVisible();
    expect(within(panel).queryByRole('link', { name: 'Website prüfen' })).not.toBeInTheDocument();
    fireEvent.click(within(panel).getByRole('button', { name: 'Tools' }));
    expect(within(panel).getByRole('link', { name: 'Website prüfen' })).toBeVisible();
  });

  it('öffnet aus einem Modul dasselbe Seiten-OS mit Bot-Werkzeugen', () => {
    function ModuleTools() {
      const openTools = useWorkspaceTools();
      return <button onClick={() => openTools?.()}>Bot-Werkzeuge öffnen</button>;
    }
    renderShell('/app/bots', <ModuleTools />);
    fireEvent.click(screen.getByRole('button', { name: 'Bot-Werkzeuge öffnen' }));
    const panel = screen.getByRole('dialog', { name: 'Tools & Optionen' });
    expect(within(panel).getByRole('link', { name: 'Kalender & Terminanfragen' })).toHaveAttribute('href', '/app/bots/inbox?tab=appointments');
    expect(within(panel).getByRole('link', { name: 'Kanäle & Anbindungen' })).toHaveAttribute('href', '/app/bots/whatsapp');
  });

  it('öffnet das Command Center mit Meta+K (Cmd)', () => {
    renderShell();
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(screen.getByRole('dialog', { name: 'Command Center' })).toBeInTheDocument();
  });

  it('öffnet über den Suchen-Button in der Topbar', () => {
    renderShell();
    fireEvent.click(screen.getByRole('button', { name: 'Command Center öffnen' }));
    expect(screen.getByRole('dialog', { name: 'Command Center' })).toBeInTheDocument();
  });

  it('navigiert zu einer echten Route beim Ausführen eines Befehls', () => {
    renderShell('/app/home');
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });

    fireEvent.change(screen.getByLabelText('Was möchtest du erledigen?'), {
      target: { value: 'Evidence' },
    });
    fireEvent.keyDown(window, { key: 'Enter' });

    expect(screen.getByTestId('location')).toHaveTextContent('/app/evidence');
    expect(screen.queryByRole('dialog', { name: 'Command Center' })).not.toBeInTheDocument();
  });

  it('P0-5: Freitext ohne Treffer ist kein toter Intent — keine Navigation, ehrliches „Keine Treffer“', () => {
    renderShell('/app/evidence');
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const dialog = screen.getByRole('dialog', { name: 'Command Center' });
    fireEvent.change(screen.getByLabelText('Was möchtest du erledigen?'), {
      target: { value: 'xyzzy qwrt' },
    });
    expect(within(dialog).getByText(/Keine Treffer/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/Intent/)).toBeNull();
    fireEvent.keyDown(window, { key: 'Enter' });
    // Früher: navigate('/app/dashboard', { state: { agentOsIntent } }) — ohne Leser.
    expect(screen.getByTestId('location')).toHaveTextContent('/app/evidence');
    expect(within(dialog).getByText('Ausführen')).toBeInTheDocument();
  });

  it('schließt mit Escape und toggelt mit erneutem Ctrl+K', () => {
    renderShell();
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  // SYNC Browser (AP-01): externe Tabs bleiben neben dem Produkt-Tab offen.
  it('behält den externen Tab nach einem Modulwechsel und wechselt zurück', () => {
    renderShell('/app/home');
    fireEvent.click(screen.getByRole('button', { name: 'Website öffnen' }));
    expect(screen.getByTestId('embedded-page')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: 'Nachweise öffnen' }));
    expect(screen.queryByTestId('embedded-page')).not.toBeInTheDocument();

    const bar = screen.getByRole('tablist', { name: 'Arbeitsbereich-Tabs' });
    fireEvent.click(within(bar).getByTestId('remote-tab-remote-1'));
    expect(screen.getByTestId('embedded-page')).toBeInTheDocument();
    // Programmansicht bleibt gemountet (versteckt) — kein Zustandsverlust.
    expect(screen.getByTestId('location')).toHaveTextContent('/app/evidence');
    expect(screen.getByTestId('product-tab-panel')).not.toBeVisible();

    fireEvent.click(within(bar).getAllByRole('tab')[0]);
    expect(screen.queryByTestId('embedded-page')).not.toBeInTheDocument();
    expect(screen.getByTestId('product-tab-panel')).toBeVisible();
  });

  it('kennzeichnet externe Tabs als „SYNC: kein Zugriff“', () => {
    renderShell();
    fireEvent.click(screen.getByRole('button', { name: 'Website öffnen' }));
    expect(screen.getByTestId('sync-access-remote-1')).toHaveTextContent('SYNC: kein Zugriff');
  });

  it('schließt einen externen Tab und zeigt wieder das Programm', () => {
    renderShell();
    fireEvent.click(screen.getByRole('button', { name: 'Website öffnen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Browser 1 (example.com) schließen' }));
    expect(screen.queryByTestId('embedded-page')).not.toBeInTheDocument();
    expect(screen.queryByTestId('workspace-tab-bar')).not.toBeInTheDocument();
  });

  it('begrenzt die Zahl externer Tabs mit Hinweis', () => {
    renderShell();
    for (let i = 0; i < 4; i += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Website öffnen' }));
    }
    const bar = screen.getByRole('tablist', { name: 'Arbeitsbereich-Tabs' });
    // Produkt-Tab + drei externe Tabs.
    expect(within(bar).getAllByRole('tab')).toHaveLength(4);
    expect(screen.getByText(/Höchstens 3 externe Browser-Tabs/)).toBeInTheDocument();
  });

  it('öffnet per realsync:browser-open nur http(s)-Adressen', () => {
    renderShell();
    act(() => {
      window.dispatchEvent(new CustomEvent('realsync:browser-open', { detail: { url: 'javascript:alert(1)' } }));
    });
    expect(screen.queryByTestId('workspace-tab-bar')).not.toBeInTheDocument();
    act(() => {
      window.dispatchEvent(new CustomEvent('realsync:browser-open', { detail: { url: 'https://example.org/a' } }));
    });
    expect(screen.getByTestId('remote-tab-remote-1')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('remote-tab-remote-1')).toHaveAttribute('title', expect.stringMatching(/^https:\/\/example\.org\/a /));
  });
});

// AP-WS1: Aufgaben-Tabs der Programme in derselben Leiste wie externe Tabs.
describe('GovernanceBrowserShell — Aufgaben-Tabs', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    );
    window.localStorage.clear();
    tenantState.id = null;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const programTab = (label: string) =>
    within(screen.getByRole('tablist', { name: 'Arbeitsbereich-Tabs' })).getByRole('tab', {
      name: (name) => name.startsWith(label),
    });

  it('öffnet je Programm einen Tab und aktiviert einen offenen Tab erneut', () => {
    renderShell('/app/voice');
    expect(programTab('Voice & KI-Bots')).toHaveAttribute('aria-selected', 'true');

    fireEvent.click(screen.getByRole('link', { name: 'Compliance öffnen' }));
    expect(programTab('Compliance')).toHaveAttribute('aria-selected', 'true');
    expect(programTab('Voice & KI-Bots')).toHaveAttribute('aria-selected', 'false');

    fireEvent.click(screen.getByRole('link', { name: 'Voice öffnen' }));
    expect(within(screen.getByRole('tablist', { name: 'Arbeitsbereich-Tabs' })).getAllByRole('tab')).toHaveLength(2);
    expect(programTab('Voice & KI-Bots')).toHaveAttribute('aria-selected', 'true');
  });

  it('ändert bei Navigation im Programm nur die Route des aktiven Tabs', () => {
    renderShell('/app/voice');
    fireEvent.click(screen.getByRole('link', { name: 'Compliance öffnen' }));
    fireEvent.click(screen.getByRole('link', { name: 'Voice-Einstellungen öffnen' }));
    expect(programTab('Voice & KI-Bots')).toHaveAttribute('title', '/app/voice/einstellungen');

    fireEvent.click(programTab('Compliance'));
    expect(screen.getByTestId('location')).toHaveTextContent('/app/compliance');
    fireEvent.click(programTab('Voice & KI-Bots'));
    expect(screen.getByTestId('location')).toHaveTextContent('/app/voice/einstellungen');
  });

  it('schließt den aktiven Tab, aktiviert den Nachbarn und setzt den Fokus', () => {
    renderShell('/app/voice');
    fireEvent.click(screen.getByRole('link', { name: 'Compliance öffnen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Compliance schließen' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/app/voice');
    expect(programTab('Voice & KI-Bots')).toHaveAttribute('aria-selected', 'true');
    expect(programTab('Voice & KI-Bots')).toHaveFocus();

    fireEvent.click(screen.getByRole('button', { name: 'Voice & KI-Bots schließen' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/app/start');
    expect(screen.queryByTestId('workspace-tab-bar')).not.toBeInTheDocument();
  });

  it('bewegt den Fokus mit Pfeiltasten und schließt mit Entf', () => {
    renderShell('/app/voice');
    fireEvent.click(screen.getByRole('link', { name: 'Compliance öffnen' }));
    const voice = programTab('Voice & KI-Bots');
    const compliance = programTab('Compliance');
    expect(compliance).toHaveAttribute('tabindex', '0');
    expect(voice).toHaveAttribute('tabindex', '-1');

    compliance.focus();
    fireEvent.keyDown(compliance, { key: 'ArrowLeft' });
    expect(voice).toHaveFocus();
    fireEvent.keyDown(voice, { key: 'End' });
    expect(compliance).toHaveFocus();
    fireEvent.keyDown(compliance, { key: 'Home' });
    expect(voice).toHaveFocus();

    // Entf schließt den fokussierten (inaktiven) Tab; die Ansicht bleibt.
    fireEvent.keyDown(voice, { key: 'Delete' });
    expect(screen.queryByTestId('workspace-tab-program-voice')).not.toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/app/compliance');
  });

  it('zeigt Programm- und externe Tabs in einer Leiste', () => {
    renderShell('/app/voice');
    fireEvent.click(screen.getByRole('button', { name: 'Website öffnen' }));
    expect(screen.getAllByRole('tablist')).toHaveLength(1);
    expect(screen.getByTestId('sync-access-remote-1')).toHaveTextContent('SYNC: kein Zugriff');

    fireEvent.click(programTab('Voice & KI-Bots'));
    expect(screen.queryByTestId('embedded-page')).not.toBeInTheDocument();
    expect(screen.getByTestId('product-tab-panel')).toBeVisible();
  });

  it('speichert die Tabs je Nutzer und Mandant und zeigt keine fremden Tabs', () => {
    tenantState.id = 'tenant-a';
    const first = renderShell('/app/voice');
    fireEvent.click(screen.getByRole('link', { name: 'Compliance öffnen' }));
    const stored = window.localStorage.getItem('realsync.workspaceTabs.v1:test-user:tenant-a');
    expect(stored).toContain('/app/compliance');
    expect(stored).not.toContain('title');
    first.unmount();

    tenantState.id = 'tenant-b';
    const second = renderShell('/app/workflows');
    expect(within(screen.getByRole('tablist', { name: 'Arbeitsbereich-Tabs' })).getAllByRole('tab')).toHaveLength(1);
    second.unmount();

    tenantState.id = 'tenant-a';
    renderShell('/app/workflows');
    expect(within(screen.getByRole('tablist', { name: 'Arbeitsbereich-Tabs' })).getAllByRole('tab')).toHaveLength(3);
  });

  it('übersteht kaputten Speicherinhalt', () => {
    tenantState.id = 'tenant-a';
    window.localStorage.setItem('realsync.workspaceTabs.v1:test-user:tenant-a', '{kaputt');
    renderShell('/app/voice');
    expect(within(screen.getByRole('tablist', { name: 'Arbeitsbereich-Tabs' })).getAllByRole('tab')).toHaveLength(1);
  });

  it('öffnet die Befehlspalette weiter mit Ctrl+K', () => {
    renderShell('/app/voice');
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(screen.getByRole('dialog', { name: 'Command Center' })).toBeInTheDocument();
  });
});

// AP-WS2 / E-WS1: Assistent, Aktionen und Browser-Runtime in einem Panel.
describe('GovernanceBrowserShell — SYNC-Panel', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    );
    tenantState.id = null;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('öffnet ein Panel mit Abschnitten und behält den Assistenten beim Wechsel', () => {
    renderShell('/app/voice');
    expect(screen.queryByTestId('sync-agent-panel')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Assistent' }));
    const panel = screen.getByTestId('sync-agent-panel');
    expect(within(panel).getByRole('tab', { name: 'Assistent' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('assistant')).toBeVisible();

    fireEvent.click(within(panel).getByRole('tab', { name: 'Aktionen' }));
    expect(within(panel).getByText(/Aktionen brauchen einen Mandanten/)).toBeInTheDocument();
    // Assistent bleibt gemountet (versteckt): kein Verlust des Gesprächs.
    expect(screen.getByTestId('assistant')).not.toBeVisible();

    fireEvent.click(within(panel).getByRole('button', { name: 'SYNC schließen' }));
    expect(screen.queryByTestId('sync-agent-panel')).not.toBeInTheDocument();
  });

  it('schließt das Panel beim zweiten Klick auf denselben Schalter', () => {
    renderShell('/app/voice');
    fireEvent.click(screen.getByRole('button', { name: 'Assistent' }));
    expect(screen.getByTestId('sync-agent-panel')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Assistent' }));
    expect(screen.queryByTestId('sync-agent-panel')).not.toBeInTheDocument();
  });
});
