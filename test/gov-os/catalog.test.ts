import { describe, expect, it } from 'vitest';
import { AUTOMATIONS, GOV_APPS, NAV_GROUPS } from '../../src/gov-os/catalog';

describe('Gov OS catalog', () => {
  it('keeps unique app paths under /gov/os', () => {
    const paths = GOV_APPS.map((app) => app.path);
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths.every((path) => path.startsWith('/gov/os'))).toBe(true);
  });

  it('treats automation as a first-class system service', () => {
    const auto = GOV_APPS.find((app) => app.id === 'automatisierung');
    expect(auto?.path).toBe('/gov/os/automatisierung');
    expect(AUTOMATIONS.length).toBeGreaterThanOrEqual(10);
    expect(AUTOMATIONS.every((item) => item.steps.length >= 4)).toBe(true);
  });

  it('covers every nav group', () => {
    const groups = new Set(GOV_APPS.map((app) => app.group));
    expect(NAV_GROUPS.every((group) => groups.has(group.id))).toBe(true);
  });
});
