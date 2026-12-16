import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(), tenant: 'tenant-a', allowed: true,
  sites: vi.fn(), scans: vi.fn(), build: vi.fn(), scan: vi.fn(),
}));
vi.mock('react-router-dom', async importOriginal => ({ ...await importOriginal<typeof import('react-router-dom')>(), useNavigate: () => mocks.navigate }));
vi.mock('../../../src/core/access/TenantProvider', () => ({ useTenant: () => ({ activeTenantId: mocks.tenant, loading: false, entitlements: {}, hasFeature: () => mocks.allowed }) }));
vi.mock('../../../src/components/landing/v3/SyncHeroStage', () => ({ SyncHeroStage: () => <div>SYNC</div> }));
vi.mock('../../../src/features/siteos/siteOsApi', () => ({ listSites: mocks.sites, listScans: mocks.scans, buildSite: mocks.build, runScan: mocks.scan, errorMessage: () => 'Keine Freischaltung' }));
import { LandingWorkspaceDashboard } from '../../../src/features/unified-dashboard/LandingWorkspaceDashboard';

const view = (tenantId = 'tenant-a', entry = '/app/dashboard?product=pages') => <MemoryRouter initialEntries={[entry]}><LandingWorkspaceDashboard key={tenantId} tenantLabel="Testbetrieb" /></MemoryRouter>;
beforeEach(() => {
  vi.resetAllMocks(); mocks.tenant = 'tenant-a'; mocks.allowed = true;
  mocks.sites.mockResolvedValue([]); mocks.scans.mockResolvedValue([]);
});
afterEach(cleanup);

describe('Arbeitsfläche aus der Landingpage', () => {
  it('zeigt auf der Startfläche neun Produkte, aber noch keine Bearbeitungsformulare', async () => {
    render(view('tenant-a', '/app/dashboard'));
    await act(async () => {});
    expect(screen.getAllByRole('tab')).toHaveLength(9);
    expect(screen.queryByLabelText('Was möchten Sie erstellen?')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Ihre Website')).not.toBeInTheDocument();
    expect(mocks.sites).not.toHaveBeenCalled();
    expect(mocks.scans).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Arbeitsbereich öffnen/ }));
    expect(screen.getByLabelText('Was möchten Sie erstellen?')).toBeInTheDocument();
  });
  it('wählt Produkte ohne Generierung und behält einen ungespeicherten Website-Entwurf', async () => {
    render(view()); await act(async () => {});
    fireEvent.change(screen.getByLabelText('Was möchten Sie erstellen?'), { target: { value: 'Eine individuelle Praxiswebsite' } });
    fireEvent.change(screen.getByLabelText('Produkt wechseln'), { target: { value: 'bots' } });
    expect(screen.queryByLabelText('Was möchten Sie erstellen?')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Ihre Website')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Chat-Assistent/ })).toHaveAttribute('href', '/app/bots');
    fireEvent.change(screen.getByLabelText('Produkt wechseln'), { target: { value: 'pages' } });
    expect(screen.getByLabelText('Was möchten Sie erstellen?')).toHaveValue('Eine individuelle Praxiswebsite');
    expect(mocks.build).not.toHaveBeenCalled(); expect(mocks.scan).not.toHaveBeenCalled();
  });
  it('speichert einen Website-Entwurf über den vorhandenen Backend-Pfad und öffnet genau dessen Projekt', async () => {
    mocks.build.mockResolvedValue({ kind: 'ok', data: { slug: 'praxis-web', version: 1 } });
    render(view()); await act(async () => {});
    fireEvent.change(screen.getByLabelText('Was möchten Sie erstellen?'), { target: { value: 'Praxiswebsite' } });
    fireEvent.click(screen.getByRole('button', { name: 'Entwurf erstellen & öffnen' }));
    await act(async () => {});
    expect(mocks.build).toHaveBeenCalledWith({ tenant_id: 'tenant-a', prompt: 'Praxiswebsite' });
    expect(mocks.navigate).toHaveBeenCalledWith('/builder/praxis-web');
  });
  it('zeigt tatsächliche Scanbefunde und erfindet bei einem Backendfehler kein erfolgreiches Ergebnis', async () => {
    mocks.scan.mockResolvedValueOnce({ kind: 'payment_required' });
    render(view('tenant-a', '/app/dashboard?product=insights')); await act(async () => {});
    fireEvent.change(screen.getByLabelText('Ihre Website'), { target: { value: 'praxis.de' } });
    fireEvent.click(screen.getByRole('button', { name: 'Website jetzt prüfen' }));
    await act(async () => {});
    expect(screen.getByRole('alert')).toHaveTextContent('Keine Freischaltung');
    expect(screen.queryByText(/Prüfung abgeschlossen:/)).not.toBeInTheDocument();
    mocks.scan.mockResolvedValueOnce({ kind: 'ok', data: { scan_id: 'scan-a', url: 'https://praxis.de/', findings: [{ code: 'check-test', title: 'Echter Testbefund', severity: 'high', remediation: 'Hinweis prüfen' }] } });
    fireEvent.click(screen.getByRole('button', { name: 'Website jetzt prüfen' }));
    await act(async () => {});
    expect(mocks.scan).toHaveBeenCalledWith({ tenant_id: 'tenant-a', url: 'https://praxis.de/', trigger: 'manual' });
    expect(screen.getByText('Echter Testbefund')).toBeInTheDocument();
  });
  it('lädt bei unbekannter Freischaltung keine geschützten Projektquellen', async () => {
    mocks.allowed = false;
    render(view()); await act(async () => {});
    expect(mocks.sites).not.toHaveBeenCalled(); expect(mocks.scans).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Entwurf erstellen & öffnen' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Produkt wechseln'), { target: { value: 'insights' } });
    expect(screen.getByRole('button', { name: 'Website jetzt prüfen' })).toBeDisabled();
  });
  it('überschreibt ein gerade erhaltenes Scanergebnis nicht mit einer älteren Listenabfrage', async () => {
    let resolveList!: (value: unknown[]) => void;
    mocks.scans.mockImplementationOnce(() => new Promise(value => { resolveList = value; }));
    mocks.scan.mockResolvedValue({ kind: 'ok', data: { scan_id: 'new-scan', url: 'https://praxis.de/', findings: [] } });
    render(view('tenant-a', '/app/dashboard?product=insights'));
    fireEvent.change(screen.getByLabelText('Ihre Website'), { target: { value: 'praxis.de' } });
    fireEvent.click(screen.getByRole('button', { name: 'Website jetzt prüfen' }));
    await act(async () => {});
    await act(async () => { resolveList([]); });
    expect(screen.getByText('https://praxis.de/')).toBeInTheDocument();
    expect(screen.queryByText('Noch keine gespeicherten Prüfungen. Starten Sie oben den Website-Check.')).not.toBeInTheDocument();
  });
  it('öffnet nach einem Arbeitsbereichswechsel kein verspätet erstelltes Projekt des vorherigen Mandanten', async () => {
    let resolve!: (value: unknown) => void;
    mocks.build.mockImplementation(() => new Promise(value => { resolve = value; }));
    const ui = render(view()); await act(async () => {});
    fireEvent.change(screen.getByLabelText('Was möchten Sie erstellen?'), { target: { value: 'Praxiswebsite' } });
    fireEvent.click(screen.getByRole('button', { name: 'Entwurf erstellen & öffnen' }));
    mocks.tenant = 'tenant-b'; ui.rerender(view('tenant-b')); await act(async () => {});
    await act(async () => { resolve({ kind: 'ok', data: { slug: 'old-tenant-project' } }); });
    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Was möchten Sie erstellen?')).toHaveValue('');
  });
});
