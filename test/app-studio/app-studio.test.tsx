/**
 * App Studio (ADR 0012, Phase 2): Vertrag, Register, Seite.
 *
 * Geprüft wird, was die Hülle verspricht:
 *   - höchstens drei Apps nebeneinander, Haupt-App vorn, keine Duplikate
 *   - Mandant nur aus der Sitzung, nie aus der URL
 *   - fehlendes Entitlement sperrt sichtbar, statt die App zu zeigen
 *   - Manifeste verweisen auf existierende Status- und Entitlement-Quellen
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ENTITLEMENT_KEYS } from '../../shared/pricing';
import { getImplementation } from '../../src/product/implementation-status';
import {
  STUDIO_MAX_SPLIT,
  resolveStudioColumns,
  studioHref,
  studioTenantFromSession,
} from '../../src/features/app-studio/contract';
import { GOVERNANCE_MODULES } from '../../src/components/governance-os/governanceModules';
import { STUDIO_APPS, getStudioApp } from '../../src/features/app-studio/registry';

// ── Seitenabhängigkeiten ────────────────────────────────────────────────
const tenantState = {
  loading: false,
  activeTenantId: 'tenant-session' as string | null,
  tenants: [{ tenantId: 'tenant-session', name: 'Muster GmbH', isPublicSector: false, industry: null, role: 'owner' }],
  entitlements: {} as Record<string, unknown> | null,
  features: new Set<string>(['siteos.builder']),
};
vi.mock('../../src/core/access/TenantProvider', () => ({
  useTenant: () => ({
    ...tenantState,
    hasFeature: (key: string) => tenantState.features.has(key),
    getLimit: () => null,
    setActiveTenant: vi.fn(),
    refresh: vi.fn(),
    error: null,
  }),
}));

const usageCalls: string[] = [];
vi.mock('../../src/features/governance/costApi', () => ({
  fetchTenantTokenMonthly: (tenantId: string) => {
    usageCalls.push(tenantId);
    return Promise.resolve([
      { month: `${new Date().toISOString().slice(0, 7)}-01`, total_cost_usd: 1.5, vendor: 'x', total_tokens: 10 },
    ]);
  },
}));

vi.mock('../../src/features/siteos/buildSession', () => ({
  resumeBuild: vi.fn(async () => null),
  startBuild: vi.fn(),
  applyInstruction: vi.fn(),
}));
vi.mock('../../src/components/preview/SandboxedPreviewFrame', () => ({
  SandboxedPreviewFrame: () => null,
}));


vi.mock('../../src/features/supabase/SupabaseAuthContext', () => ({
  useSupabaseAuth: () => ({ user: { id: 'user-session' } }),
}));

import { createBuildHandoff } from '../../src/features/app-studio/workspace/buildHandoff';
import { resumeBuild, startBuild } from '../../src/features/siteos/buildSession';
import AppStudioPage from '../../src/features/app-studio/AppStudioPage';

function studioRoute(url: string, token?: string) {
  return (
    <MemoryRouter initialEntries={[token === undefined ? url : { pathname: url, state: { workspaceBuildHandoff: token } }]}>
      <Routes>
        <Route path="/app/studio/:appId" element={<AppStudioPage />} />
      </Routes>
    </MemoryRouter>
  );
}

function renderAt(url: string) {
  return render(studioRoute(url));
}

beforeEach(() => {
  tenantState.loading = false;
  tenantState.activeTenantId = 'tenant-session';
  tenantState.tenants = [{ tenantId: 'tenant-session', name: 'Muster GmbH', isPublicSector: false, industry: null, role: 'owner' }];
  tenantState.entitlements = {};
  tenantState.features = new Set(['siteos.builder']);
  usageCalls.length = 0;
  vi.mocked(resumeBuild).mockClear();
  vi.mocked(startBuild).mockClear();
});

// ── Vertrag ─────────────────────────────────────────────────────────────
describe('resolveStudioColumns', () => {
  const known = (id: string) => ['a', 'b', 'c', 'd'].includes(id);

  it('stellt die Haupt-App vorn und begrenzt auf drei', () => {
    expect(resolveStudioColumns('a', 'b,c,d', known)).toEqual(['a', 'b', 'c']);
    expect(STUDIO_MAX_SPLIT).toBe(3);
  });

  it('verwirft Duplikate, unbekannte und leere Einträge', () => {
    expect(resolveStudioColumns('a', 'a, x,,b,b', known)).toEqual(['a', 'b']);
  });

  it('ohne ?with= steht nur die Haupt-App', () => {
    expect(resolveStudioColumns('a', null, known)).toEqual(['a']);
  });
});

describe('studioTenantFromSession', () => {
  it('nimmt den Sitzungs-Mandanten und lehnt leere Werte ab', () => {
    expect(studioTenantFromSession({ activeTenantId: ' t-1 ' })).toBe('t-1');
    expect(studioTenantFromSession({ activeTenantId: '' })).toBeNull();
    expect(studioTenantFromSession({ activeTenantId: null })).toBeNull();
  });
});

describe('studioHref', () => {
  it('kodiert App-IDs und Split-Liste', () => {
    expect(studioHref('landing-builder')).toBe('/app/studio/landing-builder');
    expect(studioHref('a', ['b c'])).toBe('/app/studio/a?with=b%20c');
  });
});

// ── Register ────────────────────────────────────────────────────────────
describe('STUDIO_APPS', () => {
  it('verweist nur auf existierende Status-Einträge und Entitlement-Keys', () => {
    for (const app of STUDIO_APPS) {
      expect(getImplementation(app.statusRef), app.id).toBeDefined();
      for (const key of app.entitlements) {
        expect(ENTITLEMENT_KEYS as readonly string[]).toContain(key);
      }
    }
  });

  it('hat eindeutige IDs', () => {
    const ids = STUDIO_APPS.map((app) => app.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('der Landingpage Builder nennt seine Engine ehrlich (kein KI-Modell)', () => {
    expect(getStudioApp('landing-builder')?.assistant.engine.kind).toBe('siteos-refine');
  });

  it('ist in der Navigation erreichbar', () => {
    const entry = GOVERNANCE_MODULES.find((m) => m.id === 'app-studio');
    expect(entry?.route).toBe('/app/studio/landing-builder');
    expect(entry?.status).toBe('beta');
  });
});

// ── Seite ───────────────────────────────────────────────────────────────
describe('AppStudioPage', () => {
  it('übernimmt eine neue Dashboard-Aufgabe ohne alten Entwurf oder automatische Ausführung', async () => {
    const task = 'Website für eine Bäckerei erstellen';
    const token = createBuildHandoff(task, 'tenant-session', 'user-session');
    expect(token).toBeTruthy();
    render(studioRoute('/app/studio/landing-builder', token!));
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Beschreibung der Website' })).toHaveValue(task));
    expect(resumeBuild).not.toHaveBeenCalled();
    expect(startBuild).not.toHaveBeenCalled();
  });
  it('verwirft eine fremde Aufgabenübergabe ohne alten Entwurf zu laden', async () => {
    const token = createBuildHandoff('Fremder Entwurf', 'tenant-other', 'user-session');
    expect(token).toBeTruthy();
    render(studioRoute('/app/studio/landing-builder', token!));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('gehört nicht zu diesem Workspace'));
    expect(screen.getByRole('textbox', { name: 'Beschreibung der Website' })).toHaveValue('');
    expect(resumeBuild).not.toHaveBeenCalled();
    expect(startBuild).not.toHaveBeenCalled();
  });
  it('rendert Kopfzeile, Assistent und Vorschau der App', async () => {
    renderAt('/app/studio/landing-builder');
    expect(screen.getByTestId('studio-app-landing-builder')).toBeInTheDocument();
    expect(screen.getByTestId('studio-assistant')).toBeInTheDocument();
    expect(screen.getByTestId('studio-preview')).toBeInTheDocument();
    expect(screen.getByTestId('studio-status')).toHaveTextContent('PREVIEW');
    expect(screen.getByTestId('studio-workspace')).toHaveTextContent('Muster GmbH');
    await waitFor(() => expect(screen.getByTestId('studio-usage')).toHaveTextContent('$1.50 gemessen'));
  });

  it('nutzt den Mandanten der Sitzung, nicht den aus der URL', async () => {
    renderAt('/app/studio/landing-builder?tenant=tenant-fremd');
    await waitFor(() => expect(usageCalls).toContain('tenant-session'));
    expect(usageCalls).not.toContain('tenant-fremd');
  });

  it('sperrt sichtbar ohne Entitlement und zeigt die App nicht', () => {
    tenantState.features = new Set();
    renderAt('/app/studio/landing-builder');
    expect(screen.getByTestId('studio-locked-landing-builder')).toBeInTheDocument();
    expect(screen.getByTestId('route-entitlement-gate')).toBeInTheDocument();
    expect(screen.queryByTestId('studio-app-landing-builder')).toBeNull();
  });

  it('zeigt ohne ladbare Berechtigungen keine App und lädt keine Kosten', () => {
    tenantState.entitlements = null;
    // Ein veraltetes Feature-Ergebnis darf die fehlenden Berechtigungen nicht ersetzen.
    tenantState.features = new Set(['siteos.builder']);
    renderAt('/app/studio/landing-builder');
    expect(screen.getByTestId('studio-entitlements-unavailable')).toBeInTheDocument();
    expect(screen.queryByTestId('studio-app-landing-builder')).toBeNull();
    expect(usageCalls).toEqual([]);
  });

  it('verwirft lokale Eingaben beim Wechsel des Workspace', async () => {
    const url = '/app/studio/landing-builder';
    const view = renderAt(url);
    expect(await screen.findByText(/Noch kein Entwurf/)).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Beschreibung der Website' }), {
      target: { value: 'Privater Entwurf aus dem ersten Workspace' },
    });

    tenantState.activeTenantId = 'tenant-second';
    tenantState.tenants.push({
      tenantId: 'tenant-second', name: 'Zweiter Betrieb', isPublicSector: false, industry: null, role: 'owner',
    });
    view.rerender(studioRoute(url));

    expect(screen.getByRole('textbox', { name: 'Beschreibung der Website' })).toHaveValue('');
    expect(screen.getByTestId('studio-workspace')).toHaveTextContent('Zweiter Betrieb');
    await waitFor(() => expect(usageCalls).toContain('tenant-second'));
  });

  it('ohne aktiven Workspace keine App', () => {
    tenantState.activeTenantId = null;
    renderAt('/app/studio/landing-builder');
    expect(screen.getByTestId('studio-no-tenant')).toBeInTheDocument();
    expect(screen.queryByTestId('studio-app-landing-builder')).toBeNull();
  });

  it('unbekannte App zeigt einen Hinweis statt einer leeren Fläche', () => {
    renderAt('/app/studio/gibt-es-nicht');
    expect(screen.getByTestId('studio-unknown-app')).toBeInTheDocument();
  });

  it('ignoriert unbekannte Split-Apps', () => {
    renderAt('/app/studio/landing-builder?with=gibt-es-nicht,landing-builder');
    expect(screen.getByTestId('studio-columns')).toHaveAttribute('data-count', '1');
  });

  it('zeigt ohne Entwurf einen ehrlichen Leerzustand in der Vorschau', async () => {
    renderAt('/app/studio/landing-builder');
    expect(await screen.findByText(/Noch kein Entwurf/)).toBeInTheDocument();
  });
});
