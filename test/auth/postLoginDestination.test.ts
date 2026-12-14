import { describe, expect, it } from 'vitest';
import {
  isDefaultDashboardNext,
  resolvePostLoginDestination,
} from '../../src/features/auth/postLoginDestination';

describe('isDefaultDashboardNext', () => {
  it('erkennt das Dashboard mit und ohne Parameter', () => {
    expect(isDefaultDashboardNext('/app/dashboard')).toBe(true);
    expect(isDefaultDashboardNext('/app/dashboard?beta=1&plan=growth')).toBe(true);
  });
  it('lässt andere Ziele und null unberührt', () => {
    expect(isDefaultDashboardNext(null)).toBe(false);
    expect(isDefaultDashboardNext('/checkout/starter')).toBe(false);
    expect(isDefaultDashboardNext('/app/dashboard-old')).toBe(false);
    expect(isDefaultDashboardNext('/app/evidence')).toBe(false);
  });
});

describe('resolvePostLoginDestination', () => {
  it('Beta-Einstieg: neuer Mandant geht ins Onboarding, Parameter bleiben', () => {
    expect(resolvePostLoginDestination('/app/dashboard?beta=1&plan=growth', false)).toBe(
      '/app/activation?beta=1&plan=growth',
    );
  });
  it('Beta-Einstieg: eingerichteter Mandant geht ins Dashboard', () => {
    expect(resolvePostLoginDestination('/app/dashboard?beta=1&plan=growth', true)).toBe(
      '/app/dashboard?beta=1&plan=growth',
    );
  });
  it('Onboarding-Status unbekannt: wie bisher Dashboard', () => {
    expect(resolvePostLoginDestination('/app/dashboard?beta=1', null)).toBe('/app/dashboard?beta=1');
    expect(resolvePostLoginDestination(null, null)).toBe('/app/dashboard');
  });
  it('ohne next: Onboarding-Prüfung wie bisher', () => {
    expect(resolvePostLoginDestination(null, false)).toBe('/app/activation');
    expect(resolvePostLoginDestination(null, true)).toBe('/app/dashboard');
  });
  it('echter Rücksprung (Checkout, Deep Link) gewinnt immer', () => {
    expect(resolvePostLoginDestination('/checkout/starter', false)).toBe('/checkout/starter');
    expect(resolvePostLoginDestination('/app/evidence', false)).toBe('/app/evidence');
  });
});
