/**
 * Regression: auth resume path must honor ?next= on existing sessions and
 * must not steal checkout returns into SetupAssistant without resume.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { safeInternalPath } from '../../src/lib/safeInternalPath';
import { resolvePostLoginDestination } from '../../src/features/auth/postLoginDestination';

const WELCOME = readFileSync(resolve('src/pages/Welcome.tsx'), 'utf8');
const SETUP = readFileSync(resolve('src/features/onboarding/SetupAssistant.tsx'), 'utf8');
const CHECKOUT = readFileSync(resolve('src/features/billing/CheckoutPage.tsx'), 'utf8');
const PROTECTED = readFileSync(resolve('src/features/demo/ProtectedRoute.tsx'), 'utf8');
const APP = readFileSync(resolve('src/App.tsx'), 'utf8');
const REDIRECTS = readFileSync(resolve('public/_redirects'), 'utf8');

describe('safeInternalPath', () => {
  it('accepts relative app paths', () => {
    expect(safeInternalPath('/checkout/starter')).toBe('/checkout/starter');
    expect(safeInternalPath('/app/dashboard?plan=starter')).toBe('/app/dashboard?plan=starter');
  });

  it('rejects open redirects', () => {
    expect(safeInternalPath('//evil.example')).toBeNull();
    expect(safeInternalPath('https://evil.example')).toBeNull();
    expect(safeInternalPath(null)).toBeNull();
    expect(safeInternalPath('')).toBeNull();
  });
});

describe('Welcome — ?next= resume', () => {
  it('honors next on getSession mount, not only SIGNED_IN', () => {
    expect(WELCOME).toContain('getSession()');
    expect(WELCOME).toContain('resumeAfterAuth');
    // Both auth entry points share the same resume helper.
    expect(WELCOME).toMatch(/getSession[\s\S]*resumeAfterAuth/);
    expect(WELCOME).toMatch(/SIGNED_IN[\s\S]*resumeAfterAuth/);
  });

  it('never forces activation when next is present (WP10 canonical /app/activation)', () => {
    // Seit 07.12.2026 entscheidet postLoginDestination.ts; next=/app/dashboard
    // (Beta-CTA) läuft durch die Onboarding-Prüfung, jeder andere next gewinnt.
    expect(resolvePostLoginDestination('/checkout/starter', false)).toBe('/checkout/starter');
    expect(resolvePostLoginDestination(null, false)).toBe('/app/activation');
    expect(WELCOME).not.toContain("navigate('/setup-assistant'");
    // Die Aktivierungs-Entscheidung muss hinter dem frühen next-Rücksprung liegen.
    const activationIdx = WELCOME.indexOf('navigate(resolvePostLoginDestination(nextParam, onboarded)');
    expect(activationIdx).toBeGreaterThan(-1);
    const nextGuardIdx = WELCOME.lastIndexOf('if (nextParam && !isDefaultDashboardNext(nextParam))', activationIdx);
    expect(nextGuardIdx).toBeGreaterThan(-1);
    expect(nextGuardIdx).toBeLessThan(activationIdx);
  });

  it('keeps post-checkout wizard only when session= is set', () => {
    expect(WELCOME).toContain('isPostCheckoutWizard');
    expect(WELCOME).toContain('Boolean(sessionId)');
  });
});

describe('SetupAssistant — resume next', () => {
  it('reads ?next= and navigates there after finish/skip', () => {
    expect(SETUP).toContain('safeInternalPath');
    expect(SETUP).toContain('finishTarget');
    expect(SETUP).toContain('navigate(finishTarget');
    expect(SETUP).not.toMatch(/navigate\('\/app\/dashboard',\s*\{\s*replace:\s*true\s*\}\)/);
  });
});

describe('Checkout login copy', () => {
  it('does not claim automatic checkout start after login', () => {
    expect(CHECKOUT).not.toMatch(/Checkout startet automatisch/i);
    expect(CHECKOUT).toMatch(/Zustimmung und Bestätigen/i);
  });
});

describe('ProtectedRoute → canonical welcome', () => {
  it('redirects unauthenticated users to /welcome with next, not /demo-login', () => {
    expect(PROTECTED).toContain('/welcome?next=');
    expect(PROTECTED).not.toMatch(/Navigate to=\{?["'`]\/demo-login/);
  });
});

describe('Prototype auth leaks closed', () => {
  it('routes /os/login and /os/signup to /welcome', () => {
    expect(APP).toMatch(/path="\/os\/login"[^>]*Navigate to="\/welcome/);
    expect(APP).toMatch(/path="\/os\/signup"[^>]*Navigate to="\/welcome/);
  });

  it('edge-redirects /os/login and /os/signup for full page loads', () => {
    expect(REDIRECTS).toMatch(/\/os\/login\s+\/welcome\s+301/);
    expect(REDIRECTS).toMatch(/\/os\/signup\s+\/welcome\s+301/);
  });

  it('routes /demo-login to /welcome (no parallel password login)', () => {
    expect(APP).toMatch(/path="\/demo-login"[^>]*Navigate to="\/welcome/);
    expect(REDIRECTS).toMatch(/\/demo-login\s+\/welcome\s+301/);
  });

  it('aliases /auth* to /welcome and /account|/activate into the app', () => {
    expect(APP).toMatch(/path="\/auth"[^>]*Navigate to="\/welcome"/);
    expect(APP).toMatch(/path="\/auth\/login"[^>]*Navigate to="\/welcome"/);
    expect(APP).toMatch(/path="\/auth\/register"[^>]*Navigate to="\/welcome"/);
    expect(APP).toMatch(/path="\/account"[^>]*Navigate to="\/app\/dashboard"/);
    expect(APP).toMatch(/path="\/activate"[^>]*Navigate to="\/app\/activation"/);
    expect(REDIRECTS).toMatch(/\/auth\s+\/welcome\s+301/);
    expect(REDIRECTS).toMatch(/\/account\s+\/app\/dashboard\s+301/);
    expect(REDIRECTS).toMatch(/\/activate\s+\/app\/activation\s+301/);
  });
});

describe('Canonical dashboard only', () => {
  it('aliases /app/overview and duplicate /app/home to /app/dashboard', () => {
    expect(APP).toMatch(/path="\/app\/overview"[^>]*Navigate to="\/app\/dashboard"/);
    // First /app/home registration must be a Navigate (not a second shell).
    const homeLine = APP.split('\n').find((l) => l.includes('path="/app/home"')) ?? '';
    expect(homeLine).toContain('Navigate to="/app/dashboard"');
  });
});

describe('Checkout invalid-plan copy is monthly-only', () => {
  it('does not advertise yearly or scale as available checkout plans', () => {
    // Preise kommen aus der SSoT (shared/pricing.ts), nicht als Literale.
    expect(CHECKOUT).toContain("starter (${formatPriceEur(planById('starter').price.monthlyEur)})");
    expect(CHECKOUT).toContain("growth (${formatPriceEur(planById('growth').price.monthlyEur)})");
    expect(CHECKOUT).toContain("agency (${formatPriceEur(planById('agency').price.monthlyEur)})");
    expect(CHECKOUT).toContain("enterprise (${monthlyPriceText(planById('enterprise'))})");
    expect(CHECKOUT).not.toMatch(/Enterprise nur auf Anfrage/);
    expect(CHECKOUT).not.toMatch(/monatlich oder jährlich/);
    expect(CHECKOUT).not.toMatch(/agency \/ scale/);
  });
});
