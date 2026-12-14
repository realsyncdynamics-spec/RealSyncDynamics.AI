import { Link } from 'react-router-dom';
import { auditPathFor } from '../../features/audit/auditPrefill';
import type { ScanAssessment } from '../../features/audit/scanAssessment';

/** A diagnostic outcome must never render score, compliance claims or upsells. */
export function ScanUnavailable({ assessment, domain, auditId, onRetry }: {
  assessment: ScanAssessment;
  domain?: string;
  auditId?: string;
  onRetry?: () => void;
}) {
  return (
    <section className="rs-alert" role="status" data-testid="scan-unavailable" style={{ display: 'block', padding: 20 }}>
      <h2>{assessment.coverage === 'failed' ? 'Scan nicht auswertbar' : 'Scan nur eingeschränkt auswertbar'}</h2>
      {domain && <p>{domain}</p>}
      <p>{assessment.notice}</p>
      <p>Ein Compliance-Score und eine Entwarnung lassen sich daraus nicht ableiten.</p>
      {auditId && <p className="font-mono text-xs">Scan-ID: {auditId}</p>}
      {onRetry ? (
        <button type="button" className="rs-btn rs-btn--outline rs-btn--h44" onClick={onRetry}>Erneut prüfen</button>
      ) : (
        <Link className="rs-btn rs-btn--outline rs-btn--h44" to={auditPathFor(domain ?? '')}>Erneut prüfen</Link>
      )}
    </section>
  );
}
