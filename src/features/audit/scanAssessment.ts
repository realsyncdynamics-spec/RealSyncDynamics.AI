/** Fetch failures are diagnostics, not a basis for a compliance score.
 * Shared legacy reports omit fetch metadata; their persisted finding codes
 * must retain the same meaning after a reload or when opening a share link.
 */
export interface ScanAssessmentInput {
  coverage?: 'full' | 'limited' | 'failed';
  coverage_notice?: string | null;
  fetched?: boolean;
  fetched_status?: number | null;
  fetch_error?: string | null;
  issues?: readonly { id: string; detail?: string }[];
}

export interface ScanAssessment {
  assessable: boolean;
  coverage: 'full' | 'limited' | 'failed';
  notice: string | null;
}

export function assessAuditResult(input: ScanAssessmentInput): ScanAssessment {
  const issues = input.issues ?? [];
  // Failure evidence wins even if a stale caller supplies coverage: 'full'.
  if (input.coverage === 'failed' || input.fetched === false ||
      input.fetched_status === null || Boolean(input.fetch_error) ||
      issues.some((issue) => issue.id === 'fetch_failed')) {
    return {
      assessable: false,
      coverage: 'failed',
      notice: 'Die Website konnte nicht geladen werden. Es liegt kein belastbares Scan-Ergebnis vor. Prüfen Sie die Adresse und die Erreichbarkeit und starten Sie den Scan erneut.',
    };
  }
  if (typeof input.fetched_status === 'number' && input.fetched_status >= 400) {
    return {
      assessable: false,
      coverage: 'limited',
      notice: `Die Website lieferte HTTP ${input.fetched_status}. Eine Fehlerseite erlaubt keine Bewertung der eigentlichen Website. Prüfen Sie die Erreichbarkeit und starten Sie den Scan erneut.`,
    };
  }
  const limitedFinding = issues.find((issue) => issue.id === 'scan_coverage_limited');
  if (input.coverage === 'limited' || limitedFinding) {
    return {
      assessable: false,
      coverage: 'limited',
      notice: input.coverage_notice || limitedFinding?.detail ||
        'Der statische Scan konnte nur einen Teil der Website erfassen. Für eine belastbare Bewertung ist eine weitergehende Prüfung mit JavaScript-Rendering nötig.',
    };
  }
  return { assessable: true, coverage: 'full', notice: null };
}
