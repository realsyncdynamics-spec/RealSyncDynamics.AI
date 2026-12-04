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
  welcomeReturnTarget,
} from '../../src/core/onboarding/welcomeReturnTarget';
import type { ClaimOutcome } from '../../src/features/audit/pendingAudit';

const failed = (code: string, retryable: boolean): ClaimOutcome =>
  ({ status: 'failed', code, message: 'x', retryable }) as ClaimOutcome;

const claimed: ClaimOutcome = {
  status: 'claimed',
  result: { ok: true, already_claimed: false, audit_id: 'a', tenant_id: 't' },
};

describe('welcomeReturnTarget', () => {
  it('nicht eingerichtet → /app/activation, unabhängig vom Claim', () => {
    expect(welcomeReturnTarget({ onboarded: false, claimOutcome: null })).toBe('/app/activation');
    expect(welcomeReturnTarget({ onboarded: false, claimOutcome: claimed })).toBe('/app/activation');
  });

  it('eingerichtet ohne offenen Bericht → /app/dashboard', () => {
    expect(welcomeReturnTarget({ onboarded: true, claimOutcome: null })).toBe('/app/dashboard');
    expect(welcomeReturnTarget({ onboarded: true, claimOutcome: { status: 'none' } })).toBe('/app/dashboard');
    expect(welcomeReturnTarget({ onboarded: true, claimOutcome: claimed })).toBe('/app/dashboard');
  });

  it('eingerichtet, mehrere Arbeitsbereiche → /app/activation (bewusste Auswahl)', () => {
    expect(
      welcomeReturnTarget({ onboarded: true, claimOutcome: failed('TENANT_SELECTION_REQUIRED', true) }),
    ).toBe('/app/activation');
  });

  it('eingerichtet, E-Mail unbestätigt → /app/activation', () => {
    expect(
      welcomeReturnTarget({ onboarded: true, claimOutcome: failed('EMAIL_UNVERIFIED', true) }),
    ).toBe('/app/activation');
  });

  it('endgültiger Fehler (Notiz bereits entfernt) → /app/dashboard', () => {
    expect(
      welcomeReturnTarget({ onboarded: true, claimOutcome: failed('ALREADY_CLAIMED', false) }),
    ).toBe('/app/dashboard');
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

  it('wählt das Ziel über welcomeReturnTarget mit dem Claim-Ausgang', () => {
    expect(src).toMatch(/welcomeReturnTarget\(\{[\s\S]*claimOutcome: claimOutcomeRef\.current/);
  });

  it('claimt ohne next nicht doppelt im Hintergrund', () => {
    const fireAndForget = src.match(/void claimPendingAudit\(\)\.catch/g) ?? [];
    expect(fireAndForget).toHaveLength(1);
    const idx = src.indexOf('void claimPendingAudit().catch');
    const nextGuard = src.lastIndexOf('if (nextParam)', idx);
    expect(nextGuard).toBeGreaterThan(-1);
    expect(idx - nextGuard).toBeLessThan(400);
  });

  it('übergibt keine Mandanten-ID aus dem Browser an die Übernahme', () => {
    expect(src).not.toMatch(/claimPendingAuditWithStatus\(\s*tenantId/);
  });
});
