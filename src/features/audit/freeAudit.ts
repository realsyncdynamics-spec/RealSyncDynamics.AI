/**
 * Kostenloser Governance Scan — gemeinsamer Aufruf von `gdpr-audit`.
 *
 * Genutzt von `/audit` (`AuditLanding`) und dem Inline-Scan der Startseite
 * (`LandingInlineScan`). Eine Stelle für den Request-Body, damit Einwilligung,
 * Honeypot und Locale auf beiden Wegen identisch an den Server gehen.
 *
 * - `gdpr-audit` ist öffentlich (verify_jwt=false): ohne `requireAuth: false`
 *   bräche `postEdgeFunction` für nicht eingeloggte Besucher ab.
 * - `marketing_consent` nur als Boolean (strikt `true`); `consent_at` setzt der
 *   DB-Trigger, nie der Client.
 * - Honeypot `company_website`: bei Menschen leer, der Server verwirft gefüllte
 *   Anfragen, bevor ein Lead entsteht.
 * - Rate-Limit, Lead-Speicherung und Prüfung der E-Mail liegen serverseitig.
 */
import { postEdgeFunction } from '../../lib/edgeFunction';
import { getSupabaseUrl } from '../../lib/supabaseUrl';
import { getAffiliateRef } from '../../lib/affiliate';

export type FreeAuditSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info' | 'pass';

export interface FreeAuditIssue {
  id: string;
  severity: Exclude<FreeAuditSeverity, 'pass'>;
  title: string;
  detail: string;
  paragraph_ref?: string;
}

/** Antwort von `gdpr-audit` (öffentliche Felder; die E-Mail kommt nie zurück). */
export interface FreeAuditReport {
  audit_id: string;
  created_at?: string;
  domain: string;
  score: number;
  severity: FreeAuditSeverity;
  issues: FreeAuditIssue[];
  coverage?: 'full' | 'limited' | 'failed';
  coverage_notice?: string | null;
}

export interface FreeAuditRequest {
  /** Domain oder URL; ohne Schema wird `https://` ergänzt. */
  domain: string;
  email: string;
  company?: string;
  /** Ausdrückliches Opt-in für Follow-up-E-Mails. Standard: false. */
  marketingConsent: boolean;
  honeypot?: string;
  plan?: string;
  source?: string;
}

function consentLocale(): 'de' | 'en' {
  try {
    return (document.documentElement.lang || 'de').toLowerCase().startsWith('en') ? 'en' : 'de';
  } catch {
    return 'de';
  }
}

export function requestFreeAudit<T = FreeAuditReport>({
  domain,
  email,
  company,
  marketingConsent,
  honeypot,
  plan,
  source,
}: FreeAuditRequest): Promise<T> {
  const url = /^https?:\/\//i.test(domain) ? domain : `https://${domain}`;
  return postEdgeFunction<T>('gdpr-audit', {
    url,
    email,
    company: company || undefined,
    referral_code: getAffiliateRef() || undefined,
    plan,
    source,
    marketing_consent: marketingConsent === true,
    consent_locale: consentLocale(),
    company_website: honeypot || undefined,
  }, { requireAuth: false });
}

/**
 * Report-E-Mail auslösen (Fire-and-forget). `audit-report-email` liest
 * `gdpr_audits` per `?id=<audit_id>`; Fehler werden geschluckt, das Ergebnis
 * steht bereits im Browser.
 */
export function sendFreeAuditReportEmail(auditId: string): void {
  const base = getSupabaseUrl();
  if (!auditId || !base) return;
  fetch(`${base}/functions/v1/audit-report-email?id=${encodeURIComponent(auditId)}`, {
    method: 'GET',
    keepalive: true,
  }).catch(() => { /* non-blocking */ });
}
