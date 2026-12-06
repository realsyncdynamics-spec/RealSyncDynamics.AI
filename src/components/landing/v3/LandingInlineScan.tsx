import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { translate } from '../../../i18n/handoff';
import { isValidLeadEmail, normalizeDomainInput, rememberLeadContext } from '../../../features/audit/leadContext';
import {
  describeFreeAuditError,
  requestFreeAudit,
  sendFreeAuditReportEmail,
  type FreeAuditErrorView,
  type FreeAuditIssue,
  type FreeAuditReport,
} from '../../../features/audit/freeAudit';
import { trackConversion } from '../../../lib/pixels';
import { trackMarketingEvent } from '../../../lib/marketingAnalytics';
import { SOURCE } from './landingV3Data';

/**
 * Governance Scan direkt auf der Startseite (#start).
 *
 * Gleicher Server-Aufruf wie `/audit` (`features/audit/freeAudit.ts`), keine
 * zweite Scan-Implementierung. Wie auf `/audit` gehen Domain und E-Mail
 * zusammen an `gdpr-audit`; die Follow-up-Einwilligung ist optional und
 * standardmäßig aus, der Datenschutzhinweis steht am Formular. Texte zu
 * E-Mail, Einwilligung und Datenschutz kommen unverändert aus `i18n/handoff`.
 *
 * Der Weg nach `/audit` bleibt erhalten: als ausführlicher Ablauf mit
 * Folgefragen (Link unter dem Formular) und als Rückfall bei Fehlern — mit
 * der getippten Domain, nie mit der E-Mail in der Adresse.
 */

const t = (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>) =>
  translate('de', key, vars);

const FORM_ID = 'lv3-scan-form';

const SEVERITY_LABEL: Record<FreeAuditIssue['severity'], string> = {
  critical: 'Kritisch',
  high: 'Hoch',
  medium: 'Mittel',
  low: 'Niedrig',
  info: 'Hinweis',
};

type Phase = 'idle' | 'running' | 'done' | 'error';

function topRisks(issues: readonly FreeAuditIssue[]): FreeAuditIssue[] {
  return issues
    .filter((i) => i.severity === 'critical' || i.severity === 'high')
    .sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'critical' ? -1 : 1))
    .slice(0, 3);
}

export function LandingInlineScan() {
  const [site, setSite] = useState('');
  const [email, setEmail] = useState('');
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [honeypot, setHoneypot] = useState('');
  const [fieldError, setFieldError] = useState('');
  const [phase, setPhase] = useState<Phase>('idle');
  const [scanError, setScanError] = useState<FreeAuditErrorView | null>(null);
  const [report, setReport] = useState<FreeAuditReport | null>(null);
  const [scannedDomain, setScannedDomain] = useState('');

  const domain = normalizeDomainInput(site);
  const fallbackDomain = domain ?? scannedDomain;
  const auditHref = `/audit?${fallbackDomain ? `domain=${encodeURIComponent(fallbackDomain)}&` : ''}source=${SOURCE}`;
  const running = phase === 'running';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (running) return;
    if (!domain) {
      setFieldError('Bitte eine Website-Adresse wie ihr-betrieb.de eingeben.');
      return;
    }
    const mail = email.trim();
    if (!isValidLeadEmail(mail)) {
      setFieldError('Bitte eine gültige E-Mail-Adresse für den Bericht eingeben.');
      return;
    }
    setFieldError('');
    setScanError(null);
    setReport(null);
    setScannedDomain(domain);
    setPhase('running');
    trackMarketingEvent('lead_submitted', { metadata: { form: 'governance_scan' } });
    try {
      const data = await requestFreeAudit<FreeAuditReport>({
        domain,
        email: mail,
        marketingConsent,
        honeypot,
        source: SOURCE,
      });
      setReport(data);
      setPhase('done');
      rememberLeadContext({ email: mail, domain });
      trackConversion('Lead', { content_name: 'dsgvo_audit' });
      if (data.audit_id) sendFreeAuditReportEmail(data.audit_id);
    } catch (err) {
      setScanError(describeFreeAuditError(err));
      setPhase('error');
    }
  };

  const reset = () => {
    setReport(null);
    setScanError(null);
    setPhase('idle');
  };

  const risks = report ? topRisks(report.issues ?? []) : [];
  // Seite nicht erreichbar: Der Server liefert trotzdem einen Score, der aber
  // nicht belastbar ist — dann weder Score noch „keine kritischen Befunde“.
  const scanFailed = report?.coverage === 'failed';
  const coverageNotice =
    report && report.coverage && report.coverage !== 'full'
      ? report.coverage_notice ??
        (scanFailed
          ? 'Die Seite konnte nicht geladen werden – es liegt kein belastbares Scan-Ergebnis vor.'
          : 'Hinweis: Diese Seite nutzt clientseitiges Rendering. Der Scan analysiert das Grundgerüst.')
      : null;

  return (
    <>
      <form id={FORM_ID} className="lv3-form" onSubmit={submit} noValidate aria-busy={running || undefined}>
        <label className="lv3-label">
          Ihre Website
          <input
            className="lv3-input"
            name="domain"
            type="text"
            inputMode="url"
            autoComplete="url"
            placeholder="ihr-betrieb.de"
            value={site}
            maxLength={253}
            onChange={(e) => setSite(e.target.value)}
            aria-invalid={fieldError && !domain ? true : undefined}
            aria-describedby={fieldError ? 'lv3-site-error' : 'lv3-site-hint'}
          />
        </label>
        <label className="lv3-label">
          {t('reportEmailLabel')}
          <input
            className="lv3-input"
            name="email"
            type="email"
            autoComplete="email"
            placeholder={t('emailPlaceholder')}
            value={email}
            maxLength={254}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={fieldError && domain && !isValidLeadEmail(email) ? true : undefined}
            aria-describedby={fieldError ? 'lv3-site-error' : 'lv3-site-hint'}
          />
        </label>
        {/* Honeypot: für Menschen unsichtbar, für Screenreader verborgen, nicht
            per Tab erreichbar. Gefüllt verwirft der Server die Anfrage. */}
        <div aria-hidden="true" style={{ position: 'absolute', left: '-10000px', width: 1, height: 1, overflow: 'hidden' }}>
          <label htmlFor="lv3-company-website">Website (nicht ausfüllen)</label>
          <input
            id="lv3-company-website"
            name="company_website"
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={honeypot}
            onChange={(e) => setHoneypot(e.target.value)}
          />
        </div>
        <button type="submit" className="lv3-btn lv3-btn--solid lv3-btn--lg" disabled={running} data-testid="v3-scan-submit">
          {running ? 'Scan läuft …' : 'Kostenlosen Scan starten'}
        </button>
      </form>
      {fieldError ? <p id="lv3-site-error" role="alert" className="lv3-error">{fieldError}</p> : null}
      <p className="lv3-fine">
        <label>
          <input
            type="checkbox"
            form={FORM_ID}
            name="marketing_consent"
            checked={marketingConsent}
            onChange={(e) => setMarketingConsent(e.target.checked)}
            data-testid="v3-scan-consent"
          />{' '}
          {t('followUpConsentLabel')}
        </label>
      </p>
      <p id="lv3-site-hint" className="lv3-fine" data-testid="v3-scan-privacy">
        {t('reportEmailHint')} {t('leadPrivacyNotice')} Details in der <Link to="/datenschutz">Datenschutzerklärung</Link>.
        {' '}Lieber Schritt für Schritt mit Fragen zu Rahmenwerken und KI-Systemen?{' '}
        {/* Während ein Scan läuft nicht klickbar: ein zweiter Scan auf /audit
            erzeugte einen zweiten Lead und verbrauchte ein weiteres Rate-Limit. */}
        <Link
          to={auditHref}
          data-testid="v3-scan-audit-link"
          aria-disabled={running || undefined}
          onClick={(e) => { if (running) e.preventDefault(); }}
        >
          Zum ausführlichen Scan
        </Link>
      </p>

      <div aria-live="polite" data-testid="v3-scan-status">
        {running ? (
          <p className="lv3-text" role="status">
            Der Scan läuft für <span className="lv3-meta">{scannedDomain}</span> …
          </p>
        ) : null}

        {phase === 'error' && scanError ? (
          <div role="alert" data-testid="v3-scan-error">
            <p className="lv3-error">{scanError.message}</p>
            {scanError.retryOnAudit ? (
              <p className="lv3-fine">
                <Link to={auditHref}>Auf der Audit-Seite erneut versuchen</Link>
              </p>
            ) : null}
          </div>
        ) : null}

        {phase === 'done' && report ? (
          <article className="lv3-card" data-testid="v3-scan-result" aria-labelledby="lv3-scan-result-h">
            <span className="lv3-meta">{t('scoreSource', { domain: report.domain })}</span>
            <h3 id="lv3-scan-result-h" className="lv3-h3">{t('scoreLabel')}</h3>
            {scanFailed ? null : (
              <strong className="lv3-card-name" data-testid="v3-scan-score">{report.score} / 100</strong>
            )}
            {coverageNotice ? (
              <span className="lv3-fine" data-testid="v3-scan-coverage">{coverageNotice}</span>
            ) : null}
            {scanFailed ? null : risks.length > 0 ? (
              <ul className="lv3-plan-list" aria-label="Kritische und hohe Befunde">
                {risks.map((issue) => (
                  <li key={issue.id}>
                    <span className="lv3-meta">{SEVERITY_LABEL[issue.severity]}</span> {issue.title}
                  </li>
                ))}
              </ul>
            ) : (
              <span>{t('noCriticalRisks')}</span>
            )}
            {scanFailed ? null : (
              <span className="lv3-fine">Befunde insgesamt: {report.issues?.length ?? 0}</span>
            )}
            <span className="lv3-actions">
              {report.audit_id ? (
                <Link
                  to={`/audit/result/${encodeURIComponent(report.audit_id)}`}
                  // Nur nicht-personenbezogene Felder im Router-State; die
                  // E-Mail gehört nicht in teilbare Permalinks.
                  state={{
                    domain: report.domain,
                    score: report.score,
                    created_at: report.created_at,
                    coverage: report.coverage,
                    coverage_notice: report.coverage_notice,
                    findings: (report.issues ?? []).map((i) => ({
                      id: i.id,
                      severity: i.severity,
                      title: i.title,
                      detail: i.detail,
                      paragraph_ref: i.paragraph_ref,
                    })),
                  }}
                  className="lv3-btn lv3-btn--solid"
                  data-testid="v3-scan-report-link"
                >
                  Vollständigen Bericht ansehen
                </Link>
              ) : (
                <Link to={auditHref} className="lv3-btn lv3-btn--solid" data-testid="v3-scan-report-link">
                  Vollständigen Bericht ansehen
                </Link>
              )}
              <button type="button" className="lv3-btn" onClick={reset}>Neuen Scan starten</button>
            </span>
          </article>
        ) : null}
      </div>
    </>
  );
}
