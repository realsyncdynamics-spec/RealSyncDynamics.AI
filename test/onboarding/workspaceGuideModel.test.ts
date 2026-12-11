import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FOCUS_OPTIONS, workspaceGuideSteps, workspaceGuideProgress } from '../../src/features/onboarding/workspaceGuideModel';
import { PRODUCTS } from '../../src/components/landing/v3/landingV3Data';

describe('RealSync Workspace Guide', () => {
  it('does not offer team invite to users without invite permissions', () => {
    expect(workspaceGuideSteps('governance', false).some((step) => step.id === 'team')).toBe(false);
    expect(workspaceGuideSteps('governance', true).some((step) => step.id === 'team')).toBe(true);
  });
  it('uses real existing routes for selected products', () => {
    const steps = workspaceGuideSteps('voice', true);
    expect(steps.find((step) => step.id === 'first-result')?.href).toBe('/app/bots');
  });
  it('führt die vier Produkte zuerst, in der Reihenfolge und mit den Namen des Startseiten-Katalogs', () => {
    expect(FOCUS_OPTIONS.slice(0, 4).map((o) => o.title)).toEqual(PRODUCTS.map((p) => p.name));
    expect(FOCUS_OPTIONS.map((o) => o.id)).toEqual(['voice', 'builder', 'governance', 'optimizer', 'landing', 'creative']);
  });
  it('jedes Ziel ist eine echte Route in src/App.tsx', () => {
    const app = readFileSync(resolve(__dirname, '../../src/App.tsx'), 'utf8');
    for (const o of FOCUS_OPTIONS) {
      const path = o.href.split('?')[0];
      expect(app, `${o.id} → ${path}`).toContain(`<Route path="${path}"`);
    }
  });
  it('never counts duplicate or hidden completion keys', () => {
    const steps = workspaceGuideSteps('none', false);
    expect(workspaceGuideProgress(steps, ['profile', 'profile', 'team', 'invalid'])).toEqual({
      done: 1, total: 4, percent: 25,
    });
  });
  it('does not invent module readiness without a selection', () => {
    const steps = workspaceGuideSteps('none', true);
    expect(steps.find((step) => step.id === 'first-result')?.href).toBeNull();
  });
});
