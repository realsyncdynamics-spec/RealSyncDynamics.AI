import { describe, expect, it } from 'vitest';
import { getImplementation } from '../../product/implementation-status';
import { LAUNCHER_APPS, launcherPath, launcherStatus } from './appLauncher';

describe('appLauncher', () => {
  it('jede App hat einen Eintrag in implementation-status', () => {
    for (const app of LAUNCHER_APPS) {
      expect(getImplementation(app.statusId), app.id).toBeDefined();
    }
  });

  it('nicht freigegebene Apps werden nicht als live ausgewiesen', () => {
    const byId = Object.fromEntries(LAUNCHER_APPS.map((a) => [a.id, launcherStatus(a)]));
    expect(byId['software-factory']).toBe('coming-soon');
    expect(byId.image).toBe('coming-soon');
    expect(byId.video).toBe('coming-soon');
  });

  it('IDs sind eindeutig und Pfade absolut', () => {
    const ids = LAUNCHER_APPS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const app of LAUNCHER_APPS) expect(launcherPath(app).startsWith('/')).toBe(true);
  });
});
