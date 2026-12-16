import { describe, expect, it } from 'vitest';
import { isDashboardPreviewOrigin, prepareDashboardPreviewCallback, consumeDashboardPreviewTarget } from '../../src/lib/dashboardPreviewAuth';

const origin = 'https://feature-sync-ai-workspace.realsyncdynamics-ai.pages.dev';
function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

describe('dashboard preview auth callback', () => {
  it('uses the exact callback and consumes the dashboard target only once', () => {
    const store = storage();
    expect(prepareDashboardPreviewCallback('/welcome?next=%2Fapp%2Fdashboard', origin, store, 100)).toBe('/welcome');
    expect(consumeDashboardPreviewTarget(origin, store, 101)).toBe('/app/dashboard');
    expect(consumeDashboardPreviewTarget(origin, store, 102)).toBeNull();
  });
  it('preserves both intended dashboard routes and expires the target', () => {
    const store = storage();
    expect(prepareDashboardPreviewCallback('/welcome?next=/app/workspace', origin, store, 100)).toBe('/welcome');
    expect(consumeDashboardPreviewTarget(origin, store, 100 + 30 * 60 * 1000)).toBeNull();
  });
  it('does not alter production, checkout or arbitrary next values', () => {
    const store = storage();
    const dashboard = '/welcome?next=/app/dashboard';
    expect(prepareDashboardPreviewCallback(dashboard, 'https://realsyncdynamicsai.de', store)).toBe(dashboard);
    for (const path of ['/welcome?session=cs_x&next=/app/dashboard', '/welcome?next=/checkout/starter', '/welcome?next=//evil.example', '/welcome?next=/app/dashboard&next=/app/workspace']) {
      expect(prepareDashboardPreviewCallback(path, origin, store)).toBe(path);
    }
    expect(consumeDashboardPreviewTarget(origin, store)).toBeNull();
  });
  it('accepts only HTTPS preview origins of the specified project', () => {
    expect(isDashboardPreviewOrigin('https://d2455cf6.realsyncdynamics-ai.pages.dev')).toBe(true);
    for (const host of ['https://feature-sync-ai-workspace.realsyncdynamics-ai.pages.dev.evil.example','http://feature-sync-ai-workspace.realsyncdynamics-ai.pages.dev','https://other.pages.dev','https://realsyncdynamicsai.de']) {
      expect(isDashboardPreviewOrigin(host)).toBe(false);
    }
  });
  it('retains the exact callback when browser storage is unavailable', () => {
    expect(prepareDashboardPreviewCallback('/welcome?next=/app/dashboard', origin, null)).toBe('/welcome');
    expect(consumeDashboardPreviewTarget(origin, null)).toBeNull();
  });
});
