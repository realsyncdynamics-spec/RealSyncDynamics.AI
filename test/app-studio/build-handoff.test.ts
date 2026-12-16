import { describe, expect, it, vi } from 'vitest';
import { createBuildHandoff, consumeBuildHandoff } from '../../src/features/app-studio/workspace/buildHandoff';
describe('Build-Aufgabenübergabe', () => {
  it('bindet den Text an Benutzer und Mandant und verbraucht ihn einmalig', () => {
    const token = createBuildHandoff(' Neue Website ', 't1', 'u1');
    expect(token).toBeTruthy();
    expect(token).not.toContain('Website');
    expect(consumeBuildHandoff(token!, 't1', 'u1')).toBe('Neue Website');
    expect(consumeBuildHandoff(token!, 't1', 'u1')).toBeNull();
  });
  it('verwirft fremde Benutzer und Mandanten', () => {
    for (const [tenant, user] of [['t2','u1'],['t1','u2']]) {
      const token = createBuildHandoff('Privater Entwurf', 't1', 'u1');
      expect(consumeBuildHandoff(token!, tenant, user)).toBeNull();
      expect(consumeBuildHandoff(token!, 't1', 'u1')).toBeNull();
    }
  });
  it('verwirft abgelaufene Aufgaben', () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(100);
    try {
      const token = createBuildHandoff('Entwurf', 't1', 'u1');
      now.mockReturnValue(60_100);
      expect(consumeBuildHandoff(token!, 't1', 'u1')).toBeNull();
    } finally { now.mockRestore(); }
  });
});
