/**
 * Dead-link + empty-CTA guards for the Governance Command Center chrome.
 * Ensures BrowserTopBar / modules / catalog / frameworks resolve to real
 * App.tsx routes (or honest non-links) — no 404 chrome.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GOVERNANCE_MODULES } from '../../../../src/components/governance-os/governanceModules';
import {
  buildCommandCatalog,
  isCommandRunnable,
  resolveCommandPath,
} from '../../../../src/components/governance-os/commandCenterCatalog';
import { computeWorkspaceBootstrapSteps } from '../../../../src/features/governance/dashboard/workspaceBootstrapSteps';
import { isStudioApp } from '../../../../src/features/app-studio/registry';

const APP = readFileSync('src/App.tsx', 'utf8');
const TOP_BAR = readFileSync('src/components/governance-os/BrowserTopBar.tsx', 'utf8');
const SIDE_TOOLS = readFileSync('src/components/governance-os/SiteOsTools.tsx', 'utf8');
const DASHBOARD = readFileSync(
  'src/features/governance/dashboard/ComplianceStatusDashboard.tsx',
  'utf8',
);
const MOBILE_NAV = readFileSync(
  'src/components/governance-os/MobileBottomNavigation.tsx',
  'utf8',
);

function appRegisters(path: string): boolean {
  // Exact path= registration or Navigate alias target.
  const escaped = path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const studioMatch = /^\/app\/studio\/([^/]+)$/.exec(path);
  return (
    new RegExp(`path="${escaped}"`).test(APP) ||
    new RegExp(`Navigate to="${escaped}"`).test(APP) ||
    (studioMatch !== null && APP.includes('path="/app/studio/:appId"') && isStudioApp(studioMatch[1]))
  );
}

describe('dashboard chrome wiring — no dead TopBar actions', () => {
  it('recognizes only registered studio apps on the parameterized route', () => {
    expect(appRegisters('/app/studio/landing-builder')).toBe(true);
    expect(appRegisters('/app/studio/unknown')).toBe(false);
    expect(appRegisters('/app/studio/landing-builder/extra')).toBe(false);
  });

  it('Audit opens the public scan path from the Seiten-OS', () => {
    expect(TOP_BAR).toContain('onOpenTools');
    expect(SIDE_TOOLS).toMatch(/to=["']\/audit["']/);
  });

  it('Evidence stays reachable from the Seiten-OS', () => {
    expect(SIDE_TOOLS).toMatch(/to=["']\/app\/evidence["']/);
  });

  it('Bericht stays reachable from the Seiten-OS', () => {
    expect(SIDE_TOOLS).toMatch(/to=["']\/app\/reports["']/);
  });

  it('Assistent stays in-shell (sidebar toggle), logo lands on dashboard', () => {
    expect(TOP_BAR).toContain('onOpenAssistant');
    expect(TOP_BAR).toMatch(/to=["']\/app\/dashboard["']/);
  });

  it('registers TopBar destinations in App.tsx', () => {
    for (const path of ['/audit', '/app/evidence', '/app/reports', '/app/dashboard']) {
      expect(appRegisters(path), `missing route ${path}`).toBe(true);
    }
  });
});

describe('governance module tabs — live/beta routes exist', () => {
  it('Übersicht points at the canonical Command Center', () => {
    const overview = GOVERNANCE_MODULES.find((m) => m.id === 'overview');
    expect(overview?.route).toBe('/governance/dashboard');
    expect(APP.split('\n').find((line) => line.includes('path="/governance/dashboard"'))).toContain('<AppGate><GovernanceBrowserShell><DashboardRouter /></GovernanceBrowserShell></AppGate>');
    expect(APP.split('\n').find((line) => line.includes('path="/app/dashboard"'))).toContain('<AppGate><GovernanceBrowserShell><DashboardRouter /></GovernanceBrowserShell></AppGate>');
    expect(overview?.status).toBe('live');
  });

  it('every live/beta module route is registered in App.tsx', () => {
    const navigable = GOVERNANCE_MODULES.filter(
      (m) => m.status === 'live' || m.status === 'beta',
    );
    for (const mod of navigable) {
      // /kodee and /pricing-style absolute paths outside /app still need registration.
      expect(appRegisters(mod.route), `${mod.id} → ${mod.route} not in App.tsx`).toBe(true);
    }
  });

  it('mobile Übersicht uses /app/dashboard', () => {
    expect(MOBILE_NAV).toMatch(/route:\s*['"]\/app\/dashboard['"]/);
  });
});

describe('command center catalog destinations', () => {
  const catalog = buildCommandCatalog();

  it('Audit / Domain / Evidence / Bericht / Assistent resolve to real targets', () => {
    expect(resolveCommandPath(catalog.find((c) => c.id === 'nav-audit-start')!)).toBe('/audit');
    expect(resolveCommandPath(catalog.find((c) => c.id === 'nav-domain-register')!)).toBe(
      '/app/websites',
    );
    expect(resolveCommandPath(catalog.find((c) => c.id === 'mod-evidence')!)).toBe('/app/evidence');
    expect(resolveCommandPath(catalog.find((c) => c.id === 'mod-reports')!)).toBe('/app/reports');
    // Governance AI ist per Flag verborgen (src/config/featureFlags.ts).
    expect(catalog.find((c) => c.id === 'nav-assistant-workspace')).toBeUndefined();
    expect(catalog.find((c) => c.id === 'action-assistant')!.actionId).toBe('open-assistant');
  });

  it('runnable catalog paths are registered (no dead Cmd+K)', () => {
    for (const item of catalog) {
      if (!isCommandRunnable(item) || !item.path) continue;
      expect(appRegisters(item.path), `catalog ${item.id} → ${item.path}`).toBe(true);
    }
  });
});

describe('framework strip honesty', () => {
  it('wires DSGVO / AI Act / ISO / NIS2 to the surfaces that implement them', () => {
    // DSGVO → VVT-Generator, ISO 27001 / NIS2 → Policy Packs (policy.iso27001 / policy.nis2).
    expect(DASHBOARD).toContain("{ id: 'dsgvo', label: 'DSGVO', path: '/app/documents'");
    expect(DASHBOARD).toContain("path: '/app/governance/ai-act-assessment'");
    expect(DASHBOARD).toContain("{ id: 'iso', label: 'ISO', path: '/app/policy-packs'");
    expect(DASHBOARD).toContain("{ id: 'nis2', label: 'NIS2', path: '/app/policy-packs'");
    for (const path of [
      '/app/documents',
      '/app/governance/ai-act-assessment',
      '/app/policy-packs',
    ]) {
      expect(appRegisters(path), path).toBe(true);
    }
  });

  it('keeps TISAX and DORA as non-linked Roadmap', () => {
    expect(DASHBOARD).toMatch(/id:\s*'tisax'[\s\S]*?path:\s*null/);
    expect(DASHBOARD).toMatch(/id:\s*'dora'[\s\S]*?path:\s*null/);
    expect(DASHBOARD).not.toMatch(/id:\s*'tisax'[\s\S]*?path:\s*'\/app\/policy-packs'/);
  });
});

describe('empty-state CTAs and bootstrap next steps', () => {
  it('empty tenant primary CTA is Domain hinterlegen → /app/websites', () => {
    expect(DASHBOARD).toContain('cta-domain-hinterlegen');
    expect(DASHBOARD).toContain("navigate('/app/websites')");
    expect(DASHBOARD).toContain('Domain hinterlegen');
    expect(DASHBOARD).toContain("navigate('/audit?source=dashboard')");
    expect(DASHBOARD).toContain("navigate('/app/activation')");
  });

  it('computes Domain / Audit / Activation from workspace facts', () => {
    const empty = computeWorkspaceBootstrapSteps({
      websiteCount: 0,
      scanCount: 0,
      activationStatus: 'none',
    });
    expect(empty.map((s) => s.id)).toEqual(['add-domain', 'start-audit', 'activation']);
    expect(empty[0].href).toBe('/app/websites');
    expect(empty[1].href).toBe('/audit?source=dashboard');
    expect(empty[2].href).toBe('/app/activation');

    const hasDomainNoScan = computeWorkspaceBootstrapSteps({
      websiteCount: 1,
      scanCount: 0,
      activationStatus: 'org_saved',
    });
    expect(hasDomainNoScan.map((s) => s.id)).toEqual(['start-audit']);
    expect(hasDomainNoScan[0].href).toBe('/app/websites');

    const ready = computeWorkspaceBootstrapSteps({
      websiteCount: 2,
      scanCount: 3,
      activationStatus: 'activated',
    });
    expect(ready).toEqual([]);
  });

  it('does not invent steps while counts are unknown', () => {
    expect(
      computeWorkspaceBootstrapSteps({
        websiteCount: null,
        scanCount: null,
        activationStatus: null,
      }),
    ).toEqual([]);
  });
});
