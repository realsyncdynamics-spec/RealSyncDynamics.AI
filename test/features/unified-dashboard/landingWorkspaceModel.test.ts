import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { PRODUCTS } from '../../../src/components/landing/v3/landingV3Data';
import { DASHBOARD_PRODUCT_IDS } from '../../../src/product/dashboardProductEntry';
import { LANDING_WORKSPACE_TOOLS, workspaceWebsiteUrl } from '../../../src/features/unified-dashboard/landingWorkspaceModel';

describe('Landingpage als Arbeitsfläche', () => {
  it('ordnet jedem der neun Produkte exakt seine sechs angekündigten Werkzeuge zu', () => {
    expect(Object.keys(LANDING_WORKSPACE_TOOLS)).toEqual([...DASHBOARD_PRODUCT_IDS]);
    for (const product of PRODUCTS) {
      const tools = LANDING_WORKSPACE_TOOLS[product.key as keyof typeof LANDING_WORKSPACE_TOOLS];
      expect(tools.map(tool => tool.label)).toEqual([...product.tools]);
      expect(tools.every(tool => tool.detail.length > 20)).toBe(true);
    }
  });
  it('verlinkt bestehende Arbeitsflächen und benennt fehlende Anbindungen, ohne Wartelisten als Werkzeuge auszugeben', () => {
    const app = readFileSync('src/App.tsx', 'utf8');
    for (const tool of Object.values(LANDING_WORKSPACE_TOOLS).flat()) {
      if (tool.kind === 'route') {
        const path = tool.to.split('?')[0];
        expect(app, tool.label).toContain(`path="${path}"`);
        expect(tool.to).toMatch(/^\/(app\/|build\?)/);
      } else if (tool.kind === 'planned') {
        expect(tool).not.toHaveProperty('to');
        expect(tool).not.toHaveProperty('action');
      }
    }
  });
  it('normalisiert Website-Adressen und meldet unbrauchbare Eingaben', () => {
    expect(workspaceWebsiteUrl(' praxis.de ')).toBe('https://praxis.de/');
    expect(workspaceWebsiteUrl('https://praxis.de/leistungen?q=1')).toBe('https://praxis.de/leistungen?q=1');
    for (const value of ['', 'keine domain', 'https://', 'javascript:alert(1)', 'file:///tmp/test', 'https://user:pass@praxis.de']) {
      expect(workspaceWebsiteUrl(value), value).toBeNull();
    }
  });
});
