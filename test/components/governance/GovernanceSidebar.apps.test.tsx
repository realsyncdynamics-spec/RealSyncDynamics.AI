/**
 * Gruppe „Apps" in der Seitenleiste: steht oben, jede App hat eine Route,
 * Kennzeichen nur aus implementation-status.ts, nichts doppelt.
 */
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('../../../src/core/access/TenantProvider', () => ({
  useTenant: () => ({
    loading: false,
    entitlements: { byKey: {} },
    tenants: [{ tenantId: 't1', name: 'Acme GmbH' }],
    activeTenantId: 't1',
    hasFeature: () => true,
  }),
}));
vi.mock('../../../src/hooks/useModuleAccess', () => ({
  useActivePlan: () => ({ plan: 'enterprise', loading: false }),
}));
vi.mock('../../../src/components/governance-os/useShellCounts', () => ({
  useShellCounts: () => ({ systems: 0, unclassified: 0, policies: 0, evidence: 0, firstSystemId: null }),
}));

import { GovernanceSidebar } from '../../../src/components/governance-os/GovernanceSidebar';
import { APPS_NAV, appStatusBadge } from '../../../src/components/governance-os/appsNav';
import { SPA_ROUTE_PATTERNS } from '../../../src/config/spaRoutes.generated';
import { getImplementation } from '../../../src/product/implementation-status';

function renderSidebar(path = '/app/dashboard') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <GovernanceSidebar />
    </MemoryRouter>,
  );
}

describe('Seitenleiste — Gruppe „Apps"', () => {
  it('jede App hat eine Route in App.tsx', () => {
    for (const app of APPS_NAV) {
      expect(SPA_ROUTE_PATTERNS, app.route).toContain(app.route);
    }
  });

  it('jede App verweist auf einen Eintrag der Status-SSoT', () => {
    for (const app of APPS_NAV) {
      expect(getImplementation(app.statusId), app.statusId).toBeDefined();
    }
  });

  it('Kennzeichen folgt dem Status: Preview / Geplant / ohne', () => {
    for (const app of APPS_NAV) {
      const status = getImplementation(app.statusId)!.status;
      const expected = status === 'live' ? null : status === 'preview' ? 'Preview' : 'Geplant';
      expect(appStatusBadge(app), app.id).toBe(expected);
    }
  });

  it('steht als erste Gruppe vor allen Governance-Gruppen', () => {
    const { container } = renderSidebar();
    const sections = container.querySelectorAll('[data-testid^="side-group-"]');
    expect(sections[0]).toHaveAttribute('data-testid', 'side-group-apps');
  });

  it('zeigt jede App genau einmal, Kennzeichen wie im Status', () => {
    renderSidebar();
    const apps = screen.getByTestId('side-group-apps');
    for (const app of APPS_NAV) {
      const link = within(apps).getByTestId(`side-app-${app.id}`);
      expect(link).toHaveAttribute('href', app.route);
      const badge = appStatusBadge(app);
      if (badge) expect(within(link).getByTestId(`side-app-badge-${app.id}`)).toHaveTextContent(badge);
      else expect(within(link).queryByTestId(`side-app-badge-${app.id}`)).toBeNull();
    }
    expect(screen.queryByTestId('side-more-bots')).toBeNull();
  });

  it('Software Factory bleibt von Landingpage und Roadmap fern', () => {
    const item = getImplementation('software-factory')!;
    expect(item.status).toBe('coming-soon');
    expect(item.showOnRoadmap).toBe(false);
    expect(item.showOnPlatform).toBe(false);
  });

  it('App Builder leitet auf das Studio /build, WhatsApp Bot öffnet den WhatsApp-Kanal', () => {
    const app = readFileSync('src/App.tsx', 'utf8');
    expect(app).toContain('<Route path="/app/app-builder" element={<Navigate to="/build" replace />} />');
    const hub = readFileSync('src/features/modules/ModulesHubView.tsx', 'utf8');
    expect(hub).toMatch(/id: 'whatsapp-bot',[\s\S]*?route: '\/app\/bots\/whatsapp'/);
  });
});
