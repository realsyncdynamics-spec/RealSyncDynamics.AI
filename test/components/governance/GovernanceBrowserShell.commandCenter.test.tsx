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
  GovernanceSidebar: () => <Link to="/app/evidence">Nachweise öffnen</Link>,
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
  // Seit #2633 liegt die Adresszeile im Seiten-OS: erst das Panel öffnen.
  const openWebsite = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Seiten-OS öffnen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Website öffnen' }));
  };

  // SYNC Browser (AP-01): externe Tabs bleiben neben dem Produkt-Tab offen.
  it('behält den externen Tab nach einem Modulwechsel und wechselt zurück', () => {
    renderShell('/app/home');
    openWebsite();
    expect(screen.getByTestId('embedded-page')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: 'Nachweise öffnen' }));
    expect(screen.queryByTestId('embedded-page')).not.toBeInTheDocument();

    const bar = screen.getByRole('tablist', { name: 'SYNC Browser Tabs' });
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
    openWebsite();
    expect(screen.getByTestId('sync-access-remote-1')).toHaveTextContent('SYNC: kein Zugriff');
  });

  it('schließt einen externen Tab und zeigt wieder das Programm', () => {
    renderShell();
    openWebsite();
    fireEvent.click(screen.getByRole('button', { name: 'Browser 1 (example.com) schließen' }));
    expect(screen.queryByTestId('embedded-page')).not.toBeInTheDocument();
    expect(screen.queryByTestId('sync-tab-bar')).not.toBeInTheDocument();
  });

  it('begrenzt die Zahl externer Tabs mit Hinweis', () => {
    renderShell();
    for (let i = 0; i < 4; i += 1) {
      openWebsite();
    }
    const bar = screen.getByRole('tablist', { name: 'SYNC Browser Tabs' });
    // Produkt-Tab + drei externe Tabs.
    expect(within(bar).getAllByRole('tab')).toHaveLength(4);
    expect(screen.getByText(/Höchstens 3 externe Browser-Tabs/)).toBeInTheDocument();
  });

  it('öffnet per realsync:browser-open nur http(s)-Adressen', () => {
    renderShell();
    act(() => {
      window.dispatchEvent(new CustomEvent('realsync:browser-open', { detail: { url: 'javascript:alert(1)' } }));
    });
    expect(screen.queryByTestId('sync-tab-bar')).not.toBeInTheDocument();
    act(() => {
      window.dispatchEvent(new CustomEvent('realsync:browser-open', { detail: { url: 'https://example.org/a' } }));
    });
    expect(screen.getByTestId('remote-tab-remote-1')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('remote-tab-remote-1')).toHaveAttribute('title', expect.stringMatching(/^https:\/\/example\.org\/a /));
  });
});
