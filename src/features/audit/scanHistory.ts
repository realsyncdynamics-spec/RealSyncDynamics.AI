import { assessAuditResult, type ScanAssessmentInput } from './scanAssessment.ts';

export interface AuditHistoryPoint extends ScanAssessmentInput {
  score: number;
  severity: string;
  created_at: string;
  issue_count: number;
}

/** Old share RPCs return only scores/counts, with no fetch diagnostics.
 * Those points cannot safely prove a trend. Require fetch/coverage metadata
 * and findings, then apply the same failure rules as the current report.
 */
export function assessAuditHistory(points: readonly AuditHistoryPoint[] | null, createdAt: string) {
  const history = (points ?? []).filter((point) => {
    const hasFetchEvidence = point.coverage === 'full' ||
      (typeof point.fetched_status === 'number' && point.fetched_status >= 200 && point.fetched_status < 400);
    return hasFetchEvidence && Array.isArray(point.issues) &&
      Number.isFinite(point.score) && point.score >= 0 && point.score <= 100 &&
      Number.isFinite(Date.parse(point.created_at)) && assessAuditResult(point).assessable;
  }).sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  const currentTime = Date.parse(createdAt);
  const previous = history.filter((point) => Date.parse(point.created_at) < currentTime).at(-1);
  return {
    history,
    previous_score: previous?.score ?? null,
    previous_at: previous?.created_at ?? null,
  };
}
