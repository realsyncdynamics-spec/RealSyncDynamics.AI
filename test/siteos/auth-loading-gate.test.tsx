import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { resolveAuthGate, welcomeRedirectPath } from '../../src/features/supabase/authGate';

/**
 * M1-Blocker: `/builder/:slug` und `/unified-entry/transformation` leiteten
 * nach `/welcome` um, solange `SupabaseAuthProvider` die Session noch lud
 * (`isLoading: true`, `user: null`). Deep-Link/Reload schickte angemeldete
 * Nutzer so zum Login. Erwartet: warten, dann entscheiden.
 */

const auth = { isLoading: true, isAuthenticated: false };
vi.mock('../../src/features/supabase/SupabaseAuthContext', () => ({
  useSupabaseAuth: () => ({ isLoading: auth.isLoading, isAuthenticated: auth.isAuthenticated }),
}));

const api = {
  loadLatestBlueprint: vi.fn(),
  buildSite: vi.fn(),
  listBlueprintChain: vi.fn(),
  listEvaluations: vi.fn(),
  listCustodyEvents: vi.fn(),
  listAgentRuns: vi.fn(),
};
vi.mock('../../src/features/siteos/siteOsApi', () => ({
  loadLatestBlueprint: (...a: unknown[]) => api.loadLatestBlueprint(...a),
  buildSite: (...a: unknown[]) => api.buildSite(...a),
  editSite: vi.fn(),
  evaluatePublish: vi.fn(),
  bindSiteProject: vi.fn(),
  deployPublishPreview: vi.fn(),
  deployPublishProduction: vi.fn(),
  listBlueprintChain: (...a: unknown[]) => api.listBlueprintChain(...a),
  listEvaluations: (...a: unknown[]) => api.listEvaluations(...a),
  listCustodyEvents: (...a: unknown[]) => api.listCustodyEvents(...a),
  listAgentRuns: (...a: unknown[]) => api.listAgentRuns(...a),
  errorMessage: (e: { message?: string }) => e.message ?? 'Fehler',
}));
const invoke = vi.fn();
vi.mock('../../src/lib/supabase', () => ({
  getSupabase: () => ({ functions: { invoke: (...args: unknown[]) => invoke(...args) } }),
}));
vi.mock('../../src/core/billing/useEntitlements', () => ({
  useEntitlements: () => ({ tier: 'starter', loading: false, features: { 'siteos.builder': true } }),
}));
vi.mock('../../src/core/access/TenantProvider', () => ({
  useTenant: () => ({ activeTenantId: 'tenant-1', loading: false }),
}));
vi.mock('../../src/components/landing/EdgeFunctionAvailabilityNotice', () => ({
  allEdgeFunctionsAvailable: () => true,
  EdgeFunctionAvailabilityNotice: () => null,
}));
vi.mock('../../src/features/billing/checkout', () => ({ createSiteOsCheckoutSession: vi.fn() }));
vi.mock('../../src/components/preview/SandboxedPreviewFrame', () => ({ SandboxedPreviewFrame: () => null }));
vi.mock('../../src/features/siteos/editor/SiteOsBlockEditor', () => ({ default: () => null }));

const { default: AppBuilderWorkspacePage } = await import('../../src/features/siteos/workspace/AppBuilderWorkspacePage');
const { default: PreviewSelectionPage } = await import('../../src/unified-entry/pages/PreviewSelectionPage');

function LocationProbe() {
  const loc = useLocation();
  return <div data-testid="location">{loc.pathname}{loc.search}</div>;
}

function tree(entry: string) {
  return (
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/builder/:slug" element={<AppBuilderWorkspacePage />} />
        <Route path="/unified-entry/transformation" element={<PreviewSelectionPage />} />
        <Route path="/welcome" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>
  );
}

async function flush() {
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

beforeEach(() => {
  auth.isLoading = true;
  auth.isAuthenticated = false;
  for (const fn of Object.values(api)) fn.mockReset();
  invoke.mockReset();
  api.loadLatestBlueprint.mockResolvedValue(null);
  api.listBlueprintChain.mockResolvedValue([]);
  api.listEvaluations.mockResolvedValue([]);
  api.listCustodyEvents.mockResolvedValue([]);
  api.listAgentRuns.mockResolvedValue([]);
  invoke.mockReturnValue(new Promise(() => {}));
});

describe('resolveAuthGate', () => {
  it('wartet, solange die Session lädt — auch wenn noch kein Nutzer bekannt ist', () => {
    expect(resolveAuthGate({ isLoading: true, isAuthenticated: false })).toBe('pending');
    expect(resolveAuthGate({ isLoading: true, isAuthenticated: true })).toBe('pending');
  });

  it('entscheidet erst nach dem Laden', () => {
    expect(resolveAuthGate({ isLoading: false, isAuthenticated: false })).toBe('anonymous');
    expect(resolveAuthGate({ isLoading: false, isAuthenticated: true })).toBe('authenticated');
  });

  it('baut den Rücksprung nach /welcome aus Pfad und Query', () => {
    expect(welcomeRedirectPath('/builder/demo', '?source=https://a.de/')).toBe('/welcome?next=%2Fbuilder%2Fdemo%3Fsource%3Dhttps%3A%2F%2Fa.de%2F');
    expect(welcomeRedirectPath('/builder/demo')).toBe('/welcome?next=%2Fbuilder%2Fdemo');
  });
});

describe('/builder/:slug — Deep-Link während die Session lädt', () => {
  it('leitet nicht um und lädt nicht, solange die Auth lädt; danach lädt es das Projekt', async () => {
    const view = render(tree('/builder/demo'));
    await flush();
    expect(screen.queryByTestId('location')).toBeNull();
    expect(screen.getByText('Projekt wird geladen …')).toBeTruthy();
    expect(api.loadLatestBlueprint).not.toHaveBeenCalled();

    auth.isLoading = false; auth.isAuthenticated = true;
    view.rerender(tree('/builder/demo'));
    await flush();
    expect(screen.queryByTestId('location')).toBeNull();
    expect(api.loadLatestBlueprint).toHaveBeenCalledWith('tenant-1', 'demo');
  });

  it('leitet nach dem Laden ohne Session nach /welcome mit Rücksprung', async () => {
    const view = render(tree('/builder/demo?source=https%3A%2F%2Fa.de%2F'));
    await flush();
    expect(screen.queryByTestId('location')).toBeNull();

    auth.isLoading = false;
    view.rerender(tree('/builder/demo?source=https%3A%2F%2Fa.de%2F'));
    await flush();
    expect(screen.getByTestId('location').textContent).toBe(welcomeRedirectPath('/builder/demo', '?source=https%3A%2F%2Fa.de%2F'));
    expect(api.loadLatestBlueprint).not.toHaveBeenCalled();
  });
});

describe('/unified-entry/transformation — Reload während die Session lädt', () => {
  const entry = '/unified-entry/transformation?url=https%3A%2F%2Fihre-firma.de%2F';

  it('startet weder Umleitung noch Aufbau, solange die Auth lädt; danach baut es', async () => {
    window.history.replaceState({}, '', entry);
    const view = render(tree(entry));
    await flush();
    expect(screen.queryByTestId('location')).toBeNull();
    expect(invoke).not.toHaveBeenCalled();

    auth.isLoading = false; auth.isAuthenticated = true;
    view.rerender(tree(entry));
    await flush();
    expect(screen.queryByTestId('location')).toBeNull();
    expect(invoke).toHaveBeenCalledWith('siteos/discover', { body: { tenant_id: 'tenant-1', url: 'https://ihre-firma.de/' } });
  });

  it('leitet nach dem Laden ohne Session nach /welcome mit Rücksprung', async () => {
    window.history.replaceState({}, '', entry);
    const view = render(tree(entry));
    await flush();
    auth.isLoading = false;
    view.rerender(tree(entry));
    await flush();
    expect(screen.getByTestId('location').textContent).toBe(welcomeRedirectPath('/unified-entry/transformation', '?url=https%3A%2F%2Fihre-firma.de%2F'));
    expect(invoke).not.toHaveBeenCalled();
  });
});
