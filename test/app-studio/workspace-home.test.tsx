/**
 * Sync.AI Workspace (`/app/workspace`): Register und Startfläche.
 *
 * Geprüft wird, was die Fläche verspricht:
 *   - jede App mit Route verweist auf eine Route, die es in App.tsx gibt
 *   - Status kommt aus implementation-status.ts, nie ein erfundenes „LIVE“
 *   - Apps ohne Route sind nicht anklickbar
 *   - die Aufgaben-Eingabe täuscht keine Antwort vor
 *   - Mandant nur aus der Sitzung, kein „Guthaben“
 */
import { readFileSync } from 'node:fs';
import { useState } from 'react';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { consumeBuildHandoff } from '../../src/features/app-studio/workspace/buildHandoff';
import { getImplementation, STATUS_LABEL } from '../../src/product/implementation-status';
import { GOVERNANCE_MODULES } from '../../src/components/governance-os/governanceModules';
import {
  WORKSPACE_APPS,
  WORKSPACE_PRODUCTS,
  WORKSPACE_ROUTE,
  isWorkspaceAppOpenable,
  resolveWorkspaceTask,
  workspaceStatusLabel,
} from '../../src/features/app-studio/workspace/workspaceApps';

const tenantState = {
  loading: false,
  activeTenantId: 'tenant-session' as string | null,
  tenants: [{ tenantId: 'tenant-session', name: 'Muster GmbH', isPublicSector: false, industry: null, role: 'owner' }],
};
vi.mock('../../src/core/access/TenantProvider', () => ({
  useTenant: () => ({
    ...tenantState,
    entitlements: {},
    hasFeature: () => true,
    getLimit: () => null,
    setActiveTenant: vi.fn(),
    refresh: vi.fn(),
    error: null,
  }),
}));


vi.mock('../../src/features/supabase/SupabaseAuthContext', () => ({
  useSupabaseAuth: () => ({ user: { id: 'user-session' } }),
}));

vi.mock('../../src/components/governance-os/BetaAppBanner', () => ({ BetaAppBanner: ({ light }: { light?: boolean }) => <div data-testid="beta-banner" data-light={String(light)} /> }));
vi.mock('../../src/components/governance-os/PaymentGraceBanner', () => ({ PaymentGraceBanner: ({ light }: { light?: boolean }) => <div data-testid="payment-banner" data-light={String(light)} /> }));

import WorkspaceHome from '../../src/features/app-studio/workspace/WorkspaceHome';

const APP_TSX = readFileSync(join(process.cwd(), 'src/App.tsx'), 'utf8');

function StudioTarget() {
  const { state, search } = useLocation();
  const token = state?.workspaceBuildHandoff;
  const [text] = useState(() => typeof token === 'string' ? consumeBuildHandoff(token, 'tenant-session', 'user-session') : null);
  return <div data-testid="studio-target">{text}{search}</div>;
}

function renderWorkspace() {
  return render(
    <MemoryRouter initialEntries={[WORKSPACE_ROUTE]}>
      <Routes>
        <Route path={WORKSPACE_ROUTE} element={<WorkspaceHome />} />
        <Route path="/app/studio/:appId" element={<StudioTarget />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('Workspace-Register', () => {
  it('jede Route einer App existiert in App.tsx', () => {
    for (const app of [...WORKSPACE_APPS, ...WORKSPACE_PRODUCTS]) {
      if (!app.route) continue;
      const path = app.route.split('?')[0];
      const direct = APP_TSX.includes(`path="${path}"`);
      const studio = path.startsWith('/app/studio/') && APP_TSX.includes('path="/app/studio/:appId"');
      expect(direct || studio, `${app.id} → ${path}`).toBe(true);
    }
  });

  it('jeder statusRef zeigt auf einen Eintrag in implementation-status.ts', () => {
    for (const app of [...WORKSPACE_APPS, ...WORKSPACE_PRODUCTS]) {
      if (!app.statusRef) continue;
      expect(getImplementation(app.statusRef), `${app.id} → ${app.statusRef}`).toBeDefined();
    }
  });

  it('Status stammt aus der SSoT; ohne Eintrag nie „LIVE“', () => {
    for (const app of [...WORKSPACE_APPS, ...WORKSPACE_PRODUCTS]) {
      const label = workspaceStatusLabel(app);
      const item = app.statusRef ? getImplementation(app.statusRef) : undefined;
      if (item) expect(label).toBe(STATUS_LABEL[item.status]);
      else expect(['VORHANDEN', 'GEPLANT']).toContain(label);
    }
  });

  it('Compliance zeigt VORHANDEN, nicht den Status der Governance-Runtime (D-02 offen)', () => {
    const compliance = WORKSPACE_PRODUCTS.find((p) => p.id === 'compliance-product')!;
    expect(compliance.statusRef).toBeUndefined();
    expect(compliance.route).toBe('/governance/dashboard');
    const label = workspaceStatusLabel(compliance);
    expect(label).toBe('VORHANDEN');
    expect(label).not.toBe('LIVE');
    expect(label).not.toBe('PREVIEW');
  });

  it('die übrigen acht Produktzuordnungen bleiben unverändert', () => {
    const mapping = Object.fromEntries(
      WORKSPACE_PRODUCTS.filter((p) => p.id !== 'compliance-product').map((p) => [
        p.id,
        { route: p.route, statusRef: p.statusRef ?? null },
      ]),
    );
    expect(mapping).toEqual({
      'sync-pages': { route: '/app/studio/landing-builder', statusRef: 'web-builder' },
      'app-builder-product': { route: '/build?kind=web_app', statusRef: 'web-builder' },
      'voice-product': { route: '/app/voice', statusRef: 'voice-telephony' },
      ads: { route: null, statusRef: 'creative-studio' },
      insights: { route: '/app/reports', statusRef: null },
      'creator-seal': { route: '/app/provenance', statusRef: null },
      'workflow-product': { route: '/app/workflows', statusRef: 'automation-n8n' },
      'agent-os-api': { route: '/app/governance/router', statusRef: 'agent-governance' },
    });
  });

  it('Apps ohne Route sind nicht anklickbar', () => {
    const planned = WORKSPACE_APPS.filter((a) => a.route === null);
    expect(planned.length).toBeGreaterThan(0);
    for (const app of planned) expect(isWorkspaceAppOpenable(app)).toBe(false);
  });

  it('Voice-Eintrag nennt keinen Sprach-Anbieter (ADR 0012, F4)', () => {
    const voice = WORKSPACE_APPS.find((a) => a.id === 'voice')!;
    expect(voice.description).not.toMatch(/grok|xai|elevenlabs|openai/i);
  });

  it('Route und Modul sind registriert', () => {
    expect(APP_TSX).toContain('path="/app/workspace"');
    expect(GOVERNANCE_MODULES.find((m) => m.id === 'workspace')?.route).toBe(WORKSPACE_ROUTE);
  });
});

describe('Dashboard-Wechsel', () => {
  it('erhält Beta-Enrollment und Zahlungshinweis in heller Darstellung', () => {
    renderWorkspace();
    expect(screen.getByTestId('beta-banner').getAttribute('data-light')).toBe('true');
    expect(screen.getByTestId('payment-banner').getAttribute('data-light')).toBe('true');
  });
  it('öffnet die Startfläche unter /app/workspace; /app/dashboard bleibt App Studio', () => {
    const line = (route: string) => APP_TSX.split('\n').find((text) => text.includes(`path="${route}"`));
    expect(line('/app/workspace')).toContain('<AppGate><WorkspaceHome /></AppGate>');
    expect(line('/app/dashboard')).toContain('<AppGate><GovernanceBrowserShell><DashboardRouter />');
  });
  it('erhält das Governance-Modul und wählt Web-App statt Website', () => {
    expect(WORKSPACE_APPS.find((a) => a.id === 'governance-overview')?.route).toBe('/governance/dashboard');
    expect(WORKSPACE_APPS.find((a) => a.id === 'app-builder')?.route).toBe('/build?kind=web_app');
  });
  it('verwendet eine helle Startfläche und erhält die Kontozugänge', () => {
    renderWorkspace();
    expect(screen.getByTestId('workspace-home').className).toContain('bg-white');
    expect(screen.getByRole('link', { name: 'Einrichtung' }).getAttribute('href')).toBe('/app/activation');
    expect(screen.getByRole('link', { name: 'Abmelden' }).getAttribute('href')).toBe('/logout');
  });
});

describe('Aufgaben-Eingabe', () => {
  it('Build öffnet den Landingpage Builder, andere Modi melden fehlende Anbindung', () => {
    expect(resolveWorkspaceTask('build', 'Seite für Bäckerei')).toEqual({
      kind: 'navigate',
      to: '/app/studio/landing-builder',
    });
    expect(resolveWorkspaceTask('chat', 'Hallo')).toEqual({ kind: 'not-connected' });
    expect(resolveWorkspaceTask('agent', '   ')).toEqual({ kind: 'empty' });
  });
});

describe('WorkspaceHome', () => {
  it('zeigt Begrüßung, Gruppen, Kacheln und den Workspace aus der Sitzung', () => {
    renderWorkspace();
    expect(screen.getByRole('heading', { name: 'Was möchtest du heute erledigen?' })).toBeTruthy();
    expect(screen.getByTestId('workspace-tenant').textContent).toBe('Muster GmbH');
    for (const label of ['Erstellen', 'Bots', 'Automatisieren', 'Governance', 'Konto']) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    expect(screen.getByTestId('workspace-tiles').children.length).toBe(9);
    for (const app of WORKSPACE_PRODUCTS) {
      expect(screen.getByTestId(`workspace-tile-${app.id}`).textContent).toContain(app.name);
    }
  });

  it('verspricht kein „Guthaben“ und keine „Credits“', () => {
    const { container } = renderWorkspace();
    expect(container.textContent).not.toMatch(/guthaben|credits/i);
  });

  it('Chat-Modus täuscht keine Antwort vor', () => {
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: 'Chat' }));
    fireEvent.change(screen.getByLabelText('Aufgabe beschreiben'), { target: { value: 'Frage' } });
    fireEvent.click(screen.getByRole('button', { name: 'Aufgabe senden' }));
    expect(screen.getByTestId('workspace-notice').textContent).toMatch(/noch nicht an das AI Gateway angebunden/);
  });

  it('Build-Modus öffnet das Studio', () => {
    renderWorkspace();
    fireEvent.change(screen.getByLabelText('Aufgabe beschreiben'), { target: { value: 'Landingpage für Friseur' } });
    fireEvent.click(screen.getByRole('button', { name: 'Aufgabe senden' }));
    expect(screen.getByTestId('studio-target').textContent).toBe('Landingpage für Friseur');
  });

  it('ohne aktiven Workspace keine fremde Mandanten-Anzeige', () => {
    tenantState.activeTenantId = null;
    renderWorkspace();
    expect(screen.getByTestId('workspace-tenant').textContent).toBe('Kein Workspace aktiv');
    tenantState.activeTenantId = 'tenant-session';
  });
});
