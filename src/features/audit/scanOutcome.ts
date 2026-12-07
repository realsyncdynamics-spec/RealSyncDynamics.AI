/**
 * Ob ein Website-Scan überhaupt ein Ergebnis hat.
 *
 * Hintergrund (Klicktest 07.12.2026): Eine Domain, die es nicht gibt, bekam
 * im Free-Scan **88/100 — „Sehr gut“**. Ursache: `gdpr-audit` meldet für eine
 * nicht ladbare Seite genau einen Befund `fetch_failed` (Schwere `high`,
 * 12 Punkte Abzug) und rechnet daraus wie für jede andere Seite einen Score.
 * Über eine Seite, die nicht geladen werden konnte, ist aber jede Bewertung
 * erfunden — erst recht eine grüne.
 *
 * Diese Datei ist die eine Stelle im Frontend, die entscheidet, ob ein
 * Bericht einen Score zeigen darf. Sie arbeitet mit allem, was die
 * verschiedenen Wege liefern:
 *   - frische Antwort von `gdpr-audit`: `coverage`, `fetched`
 *   - Permalink / geteilter Bericht (`audit_share_get`): nur `issues` —
 *     dort ist der Befund `fetch_failed` das einzige Merkmal.
 *
 * Bewusst pur (kein React, kein Netz), damit sie überall gleich urteilt.
 */

/** Befund-ID, die `gdpr-audit` für eine nicht ladbare Seite vergibt. */
export const FETCH_FAILED_ISSUE_ID = 'fetch_failed';

export interface ScanOutcomeInput {
  coverage?: string | null;
  /** `gdpr-audit` → `fetched`: Status vorhanden und kein Abruffehler. */
  fetched?: boolean | null;
  issues?: ReadonlyArray<{ id?: string | null }> | null;
}

/** true, wenn die Seite nicht geladen werden konnte — dann gibt es keinen Score. */
export function isFailedScan(input: ScanOutcomeInput): boolean {
  if (input.coverage === 'failed') return true;
  if (input.fetched === false) return true;
  return (input.issues ?? []).some((i) => i?.id === FETCH_FAILED_ISSUE_ID);
}

/**
 * Der Score, den die Oberfläche zeigen darf: `undefined` bei einem
 * fehlgeschlagenen Scan oder wenn keiner vorliegt.
 */
export function displayableScore(
  score: number | null | undefined,
  input: ScanOutcomeInput,
): number | undefined {
  if (typeof score !== 'number' || !Number.isFinite(score)) return undefined;
  return isFailedScan(input) ? undefined : score;
}

/** Einheitlicher Hinweistext, wenn kein Ergebnis vorliegt. */
export const FAILED_SCAN_TITLE = 'Kein Scan-Ergebnis — Seite nicht erreichbar';
export const FAILED_SCAN_NOTICE =
  'Die Seite konnte nicht geladen werden. Deshalb gibt es weder einen Score noch eine Entwarnung. ' +
  'Bitte prüfen Sie die Schreibweise der Domain. Wenn die Seite live ist, kann auch DNS, eine Firewall ' +
  'oder ein WAF-Block den Abruf verhindert haben.';
