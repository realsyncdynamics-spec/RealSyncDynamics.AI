import type { SiteRecord } from './engine';

/** Nur die Version, die gerade geprüft wird oder bereits live ist. */
export function visibleBody(record: SiteRecord | null): string | null {
  if (!record || record.phase === 'disabled' || record.phase === 'failed' || record.phase === 'action_required' || record.phase === 'approval_required') {
    return null;
  }
  if (record.phase === 'verifying' && record.pendingVersionId) {
    return record.versions.find((version) => version.id === record.pendingVersionId)?.body ?? null;
  }
  if (record.phase !== 'live' || !record.liveVersionId) return null;
  return record.versions.find((version) => version.id === record.liveVersionId)?.body ?? null;
}
