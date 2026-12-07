/**
 * Fehlgeschlagener Website-Scan → kein Score, keine Entwarnung.
 *
 * Regression aus dem Klicktest vom 07.12.2026: Eine nicht existierende Domain
 * bekam 88/100 („Sehr gut“), weil der einzige Befund `fetch_failed` nur
 * 12 Punkte abzieht.
 */
import { describe, expect, it } from 'vitest';
import {
  FETCH_FAILED_ISSUE_ID,
  displayableScore,
  isFailedScan,
} from '../../../src/features/audit/scanOutcome';
import { runChecks, scoreReport } from '../../../supabase/functions/gdpr-audit/checks';
import {
  FETCH_FAILED_ISSUE_ID as EDGE_FETCH_FAILED_ID,
  isFailedScanIssues,
} from '../../../supabase/functions/_shared/scan-coverage';

describe('isFailedScan', () => {
  it('erkennt coverage=failed aus der frischen gdpr-audit-Antwort', () => {
    expect(isFailedScan({ coverage: 'failed' })).toBe(true);
  });

  it('erkennt fetched=false', () => {
    expect(isFailedScan({ fetched: false })).toBe(true);
  });

  it('erkennt den Befund fetch_failed im geteilten Bericht (ohne coverage)', () => {
    expect(isFailedScan({ issues: [{ id: 'fetch_failed' }] })).toBe(true);
  });

  it('lässt erfolgreiche und eingeschränkte Scans durch', () => {
    expect(isFailedScan({ coverage: 'full', fetched: true, issues: [{ id: 'no_https' }] })).toBe(false);
    expect(isFailedScan({ coverage: 'limited', fetched: true, issues: [] })).toBe(false);
    expect(isFailedScan({})).toBe(false);
  });
});

describe('displayableScore', () => {
  it('unterdrückt den Score bei fehlgeschlagenem Scan', () => {
    expect(displayableScore(88, { issues: [{ id: 'fetch_failed' }] })).toBeUndefined();
  });

  it('gibt einen echten Score unverändert zurück', () => {
    expect(displayableScore(63, { issues: [{ id: 'no_https' }] })).toBe(63);
    expect(displayableScore(0, { coverage: 'full' })).toBe(0);
  });

  it('liefert undefined ohne Zahl', () => {
    expect(displayableScore(undefined, {})).toBeUndefined();
    expect(displayableScore(null, {})).toBeUndefined();
    expect(displayableScore(Number.NaN, {})).toBeUndefined();
  });
});

describe('Vertrag mit gdpr-audit', () => {
  it('nicht ladbare Seite: genau ein Befund fetch_failed — der Rohscore wäre 88', () => {
    const issues = runChecks('https://gibt-es-nicht-xyz.de', '', null, null, 'dns error: failed to lookup address');
    expect(issues.map((i) => i.id)).toEqual([FETCH_FAILED_ISSUE_ID]);
    // Genau dieser Wert erschien als „Sehr gut“. Er darf nirgends angezeigt werden.
    expect(scoreReport(issues).score).toBe(88);
    expect(isFailedScan({ issues })).toBe(true);
    expect(displayableScore(scoreReport(issues).score, { issues })).toBeUndefined();
  });

  it('Frontend und Edge verwenden dieselbe Befund-ID', () => {
    expect(EDGE_FETCH_FAILED_ID).toBe(FETCH_FAILED_ISSUE_ID);
    expect(isFailedScanIssues([{ id: 'fetch_failed' }])).toBe(true);
    expect(isFailedScanIssues([{ id: 'no_https' }, null])).toBe(false);
    expect(isFailedScanIssues(undefined)).toBe(false);
  });
});
