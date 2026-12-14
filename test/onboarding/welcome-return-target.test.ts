/**
 * #1865 — /welcome darf eine offene Übernahme des Scanberichts nicht still
 * aufs Dashboard schicken. Bleibt sie wiederholbar offen (mehrere
 * Arbeitsbereiche, E-Mail unbestätigt …), führt der Weg auf /app/activation,
 * wo die bewusste Auswahl und eine sichtbare Meldung stehen.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  claimNeedsAttention,
  welcomeOnboardingState,
} from '../../src/core/onboarding/welcomeReturnTarget';
import { resolvePostLoginDestination } from '../../src/features/auth/postLoginDestination';
import type { ClaimOutcome } from '../../src/features/audit/pendingAudit';

const failed = (code: string, retryable: boolean): ClaimOutcome =>
  ({ status: 'failed', code, message: 'x', retryable }) as ClaimOutcome;

const claimed: ClaimOutcome = {
  status: 'claimed',
  result: { ok: true, already_claimed: false, audit_id: 'a', tenant_id: 't' },
};

/** Ziel wie in Welcome.tsx: Einrichtungsstand → resolvePostLoginDestination. */
const target = (
  next: string | null,
  tenantOnboarded: boolean | null,
  claimOutcome: ClaimOutcome | null,
) => resolvePostLoginDestination(next, welcomeOnboardingState({ tenantOnboarded, claimOutcome }));

describe('welcomeOnboardingState + resolvePostLoginDestination', () => {
  it('nicht eingerichtet → /app/activation, unabhängig vom Claim', () => {
    expect(target(null, false, null)).toBe('/app/activation');
    expect(target(null, false, claimed)).toBe('/app/activation');
  });

  it('eingerichtet ohne offenen Bericht → /app/dashboard', () => {
    expect(target(null, true, null)).toBe('/app/dashboard');
    expect(target(null, true, { status: 'none' })).toBe('/app/dashboard');
    expect(target(null, true, claimed)).toBe('/app/dashboard');
  });

  it('eingerichtet, mehrere Arbeitsbereiche → /app/activation (bewusste Auswahl)', () => {
    expect(target(null, true, failed('TENANT_SELECTION_REQUIRED', true))).toBe('/app/activation');
  });

  it('eingerichtet, E-Mail unbestätigt → /app/activation', () => {
    expect(target(null, true, failed('EMAIL_UNVERIFIED', true))).toBe('/app/activation');
  });

  it('Mandant unbekannt, offene Übernahme → /app/activation', () => {
    expect(target(null, null, failed('TENANT_SELECTION_REQUIRED', true))).toBe('/app/activation');
    expect(target(null, null, null)).toBe('/app/dashboard');
  });

  it('Beta-CTA (next=/app/dashboard?beta=1) behält Parameter auch bei offener Übernahme', () => {
    expect(target('/app/dashboard?beta=1&plan=growth', true, failed('EMAIL_UNVERIFIED', true))).toBe(
      '/app/activation?beta=1&plan=growth',
    );
    expect(target('/app/dashboard?beta=1', true, claimed)).toBe('/app/dashboard?beta=1');
  });

  it('endgültiger Fehler (Notiz bereits entfernt) → /app/dashboard', () => {
    expect(target(null, true, failed('ALREADY_CLAIMED', false))).toBe('/app/dashboard');
    expect(claimNeedsAttention(failed('NOT_FOUND', false))).toBe(false);
  });
});

describe('Welcome.tsx — Übernahme vor der Weiterleitung', () => {
  const src = readFileSync(resolve('src/pages/Welcome.tsx'), 'utf8');

  it('wartet die Übernahme ab, bevor der Mandant die Weiterleitung auslöst', () => {
    const awaitIdx = src.indexOf('await claimPendingAuditWithStatus()');
    const setTenantIdx = src.indexOf('setTenantId(data.tenant_id)');
    expect(awaitIdx).toBeGreaterThan(-1);
    expect(setTenantIdx).toBeGreaterThan(awaitIdx);
  });

  it('bestimmt den Einrichtungsstand mit dem Claim-Ausgang vor der Zielwahl', () => {
    expect(src).toMatch(
      /welcomeOnboardingState\(\{[\s\S]*claimOutcome: claimOutcomeRef\.current[\s\S]*resolvePostLoginDestination\(nextParam, onboarded\)/,
    );
  });

  it('claimt ohne next nicht doppelt im Hintergrund', () => {
    const fireAndForget = src.match(/void claimPendingAudit\(\)\.catch/g) ?? [];
    expect(fireAndForget).toHaveLength(1);
    const idx = src.indexOf('void claimPendingAudit().catch');
    const nextGuard = src.lastIndexOf('if (nextParam && !isDefaultDashboardNext(nextParam))', idx);
    expect(nextGuard).toBeGreaterThan(-1);
    expect(idx - nextGuard).toBeLessThan(400);
  });

  it('übergibt keine Mandanten-ID aus dem Browser an die Übernahme', () => {
    expect(src).not.toMatch(/claimPendingAuditWithStatus\(\s*tenantId/);
  });
});
