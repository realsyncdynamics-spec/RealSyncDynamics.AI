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
import type { ScanAssessmentInput } from './scanAssessment';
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
export interface FreeAuditReport extends ScanAssessmentInput {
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

export interface FreeAuditErrorView {
  /** Deutscher Text für die Anzeige. */
  message: string;
  /** Ob ein erneuter Versuch auf `/audit` sinnvoll ist (nicht bei Rate-Limit). */
  retryOnAudit: boolean;
}

const GENERIC_FAILURE = 'Der Scan konnte gerade nicht abgeschlossen werden. Bitte später erneut versuchen.';

/**
 * Fehler von `requestFreeAudit` in eine deutsche Anzeige übersetzen.
 * `gdpr-audit` meldet einige Fehler auf Englisch (`jsonError`-Codes siehe
 * `supabase/functions/gdpr-audit/index.ts`); angezeigt wird nach `code`.
 */
export function describeFreeAuditError(err: unknown): FreeAuditErrorView {
  const { code, message = '' } = (err ?? {}) as { code?: string; message?: string };
  switch (code) {
    case 'RATE_LIMITED':
      return {
        message: 'Zu viele Scans in kurzer Zeit. Bitte in einer Stunde erneut versuchen.',
        retryOnAudit: false,
      };
    case 'INVALID_EMAIL':
      return { message: 'Bitte eine gültige E-Mail-Adresse für den Bericht eingeben.', retryOnAudit: false };
    case 'INVALID_URL':
    case 'REDIRECT_BLOCKED':
      // Deutsche Server-Meldungen (z. B. lokale Adressen) durchreichen, englische ersetzen.
      return {
        message: /[äöüß]|Bitte|nicht/.test(message)
          ? message
          : 'Diese Adresse kann nicht geprüft werden. Bitte eine Domain wie ihr-betrieb.de eingeben.',
        retryOnAudit: false,
      };
    case 'BAD_REQUEST':
      return {
        message: 'Die Anfrage konnte nicht verarbeitet werden. Bitte die Seite neu laden und erneut versuchen.',
        retryOnAudit: true,
      };
    case 'INTERNAL':
      return { message: message || GENERIC_FAILURE, retryOnAudit: true };
    default:
      // Ohne Code: Netzwerk-/Antwortfehler aus `postEdgeFunction` sind bereits deutsch.
      return {
        message: code === undefined && message && !/^HTTP \d+$/.test(message) ? message : GENERIC_FAILURE,
        retryOnAudit: true,
      };
  }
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
