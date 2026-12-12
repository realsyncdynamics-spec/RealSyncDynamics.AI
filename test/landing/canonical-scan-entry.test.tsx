/**
 * Kanonischer Scan-Einstieg — /scan bleibt Umleitung auf /audit, ?domain=
 * belegt das Audit-Formular vor. Die frueheren Hero-Pruefungen lasen die
 * abgeloeste MainLanding; der Einstieg auf `/` (LandingV3 → /audit?domain=)
 * steht in test/landing/landing-v3.test.tsx.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

describe('Kanonischer Scan-Einstieg', () => {
  it('hält /scan als Umleitung auf /audit, statt die Adresse fallenzulassen', () => {
    const quelle = readFileSync('src/App.tsx', 'utf8');
    expect(quelle).toMatch(/path="\/scan"\s+element=\{<Navigate to="\/audit" replace \/>\}/);
  });

  it('belegt das Audit-Formular aus ?domain= vor', () => {
    const quelle = readFileSync('src/pages/AuditLanding.tsx', 'utf8');
    expect(quelle).toContain('readAuditPrefill(window.location.search)');
    const helper = readFileSync('src/features/audit/auditPrefill.ts', 'utf8');
    expect(helper).toContain("'domain'");
  });
});
