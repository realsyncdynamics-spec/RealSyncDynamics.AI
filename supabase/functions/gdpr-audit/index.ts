// DSGVO-Audit-Tool — Lead-Magnet auf /audit (Chat-Hero + Klassisches Formular).
// Public endpoint — verify_jwt is disabled per-function via deploy.yml.
//
// POST /functions/v1/gdpr-audit   (verify_jwt = false; public endpoint)
// Body: { url: string, email?: string, company?: string, plan?: string, source?: string,
//         marketing_consent?: boolean, consent_locale?: 'de' | 'en' }
//
// The public optimizer path intentionally supports domain-only scans without
// collecting an email. Lead/audit email capture remains mandatory for the
// classic /audit lead-magnet path.

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { evaluateAll, RULE_ENGINE_VERSION } from '../_shared/rules/evaluator.ts';
import { assessScanCoverage } from '../_shared/scan-coverage.ts';
import { corsHeaders, handleOptions, jsonResponse, jsonError } from '../_shared/gateway.ts';
import { isTrustedInternalScanCall } from '../_shared/internal-scan-call.ts';
import { validateScanTarget } from '../_shared/public-scan/target.ts';
import { fetchGuarded, TargetRefusedError } from '../_shared/public-scan/observe.ts';
// Die Pruef- und Bewertungslogik liegt bewusst in einem eigenen, Deno-freien
// Modul: So laesst sie sich aus Vitest heraus testen. Dass sie hier fehlte
// und niemand es merkte, war die Ursache des Ausfalls seit 2026-08-19.
import {
  runChecks,
  extractFacts,
  scoreReport,
  findPrivacyLink,
  findImpressumLink,
  deepCheckImprint,
  deepCheckPrivacy,
  isDuplicateOfHeuristic,
  type Issue,
} from './checks.ts';
import {
  consentInsertErrorLog,
  insertWithConsentColumnFailSafe,
  marketingConsentWrite,
  resolveConsentLocale,
} from './marketing-consent.ts';
import {
  captureFunnelLead,
  isHoneypotTripped,
  markFunnelLeadScan,
  normalizeLeadDomain,
  recordFunnelEvent,
  requestFollowupDoi,
  resolveFunnelSource,
  sanitizeEntryTag,
  type FunnelDbClient,
} from './funnel-lead.ts';
import { followupConfirmUrl, sendFollowupDoi } from './followup-doi.ts';
import { handlePublicReplacement, matchPublicReplacementRoute } from '../_shared/public-replacements.ts';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const URL_RE = /^https?:\/\/[^\s/$.?#].[^\s]*$/i;
const FREE_EMAIL_DOMAINS = new Set([
  'gmail.com','yahoo.com','outlook.com','hotmail.com','gmx.de','gmx.net',
  'web.de','icloud.com','live.com','protonmail.com','t-online.de',
]);
const IP_RE = /^\d{1,3}(\.\d{1,3}){3}$/;

/**
 * Version der Auswertung.
 *
 * Von `2026.05.1` auf `2026.08.1` gehoben: Die Pruef-Heuristiken sind aus dem
 * gemessenen Produktionsverhalten rekonstruiert (siehe Kopf von `checks.ts`).
 * Befund-Codes, Severities und Scoring-Gewichte entsprechen dem Vertrag der
 * 159 historischen Audits; die internen Schwellwerte nicht notwendig.
 * Ergebnisse ueber diese Versionsgrenze hinweg sind vergleichbar mit
 * Vorbehalt.
 */
const AUDIT_ENGINE_VERSION = '2026.08.1';

const AUDIT_FETCH_HEADERS = {
  // Ohne erkennbaren User-Agent liefern viele Seiten eine
  // Bot-Abwehrseite statt ihres echten Markups — der Scan wuerde dann
  // die Abwehrseite bewerten.
  'user-agent': 'Mozilla/5.0 (compatible; RealSyncDynamicsAI-Audit/1.0; +https://realsyncdynamicsai.de/methodik)',
  'accept': 'text/html,application/xhtml+xml',
  'accept-language': 'de-DE,de;q=0.9,en;q=0.8',
} as const;

/**
 * Abruf mit harter Zeitgrenze und SSRF-Schranke fuer jede Station.
 *
 * Vorher `redirect: 'follow'` hinter einer Pruefung, die nur `localhost` und
 * gepunktete IPv4 ablehnte: IPv6-Literale (`[::1]`, `[fd00:ec2::254]`),
 * `*.internal`, Nicht-Standard-Ports und — vor allem — jede Weiterleitung
 * einer oeffentlichen Seite auf `169.254.169.254` gingen durch. Jetzt prueft
 * `fetchGuarded` Eingabe und jede Weiterleitung mit `validateScanTarget`.
 */
function fetchWithTimeout(url: string, timeoutMs: number): Promise<Response> {
  return fetchGuarded(url, { timeoutMs, headers: AUDIT_FETCH_HEADERS });
}

/** IPv4 gepunktet oder IPv6 in Klammern — der Free Audit prueft nur Domains. */
function isIpLiteral(host: string): boolean {
  return IP_RE.test(host) || host.startsWith('[');
}

/** Fuegt die gelesenen Body-Chunks zu einem Puffer zusammen. */
function concat(chunks: Uint8Array[]): Uint8Array {
  const gesamt = chunks.reduce((n, c) => n + c.byteLength, 0);
  const out = new Uint8Array(gesamt);
  let pos = 0;
  for (const c of chunks) { out.set(c, pos); pos += c.byteLength; }
  return out;
}

/**
 * Prueft die beiden Pflichtunterseiten, die von der Startseite verlinkt sind.
 *
 * Der Free Audit bleibt bewusst flach: nur Impressum und Datenschutz, nur
 * wenn verlinkt, mit kurzer Zeitgrenze. Ein tiefer Crawl gehoert in den
 * bezahlten Scan und waere hier ein unangekuendigter Lastfaktor auf fremden
 * Servern.
 */
interface SubpageScan {
  issues: Issue[];
  privacyHtml: string | null;
  privacyFound: boolean;
  imprintFound: boolean;
}

/**
 * Zweite Scan-Ebene: Impressum UND Datenschutzerklaerung als Dokumente.
 *
 * Die Startseite zeigt nur, **ob** verlinkt wurde. Ob das verlinkte Dokument
 * seine Pflichtangaben traegt, entscheidet sich erst im Dokument selbst.
 *
 * Diese Ebene lieferte in Produktion die haeufigsten Befunde ueberhaupt:
 * `sub_imprint_no_legal_form` erschien in 62 von 159 Audits,
 * `sub_privacy_third_country_no_legal_basis` in 40. Eine Fassung ohne sie
 * meldet denselben Seiten ein deutlich besseres Ergebnis — deshalb ist sie
 * hier wiederhergestellt.
 *
 * Hoechstens zwei zusaetzliche Abrufe, je 8 s, je 500 kB. Fehlschlaege sind
 * still: Eine Unterseite, die nicht laedt, ist kein Compliance-Befund —
 * sie ist eine fehlende Beobachtung, und darueber wird nichts behauptet.
 */
async function scanSubpages(url: string, html: string): Promise<SubpageScan> {
  const issues: Issue[] = [];

  const fetchDoc = async (href: string | null): Promise<string | null> => {
    if (!href) return null;
    let target: URL;
    try { target = new URL(href, url); } catch { return null; }
    // Nur http(s) und nur derselbe Host: Ein Pflichtdokument, das woanders
    // liegt, ist nicht unsere Pruefflaeche — und ein `href` auf ein internes
    // Netz waere eine SSRF-Einladung.
    if (target.protocol !== 'https:' && target.protocol !== 'http:') return null;
    try {
      if (target.hostname.toLowerCase() !== new URL(url).hostname.toLowerCase()) return null;
    } catch { return null; }
    try {
      const resp = await fetchWithTimeout(target.toString(), 8_000);
      if (!resp.ok) return null;
      return (await resp.text()).slice(0, 500_000);
    } catch {
      return null;
    }
  };

  const [imprintHtml, privacyHtml] = await Promise.all([
    fetchDoc(findImpressumLink(html)),
    fetchDoc(findPrivacyLink(html)),
  ]);

  if (imprintHtml) for (const i of deepCheckImprint(imprintHtml)) issues.push(i);
  if (privacyHtml) for (const i of deepCheckPrivacy(privacyHtml)) issues.push(i);

  return {
    issues,
    privacyHtml,
    // „Gefunden" heisst: verlinkt **und** abrufbar. Ein Link ins Leere ist
    // fuer Art. 13 DSGVO keine erfuellte Pflicht.
    privacyFound: privacyHtml !== null,
    imprintFound: imprintHtml !== null,
  };
}

/** Resend-Key wie in audit-report-email: Env zuerst, dann Vault-RPC. */
async function getResendKey(supa: ReturnType<typeof createClient>): Promise<string | null> {
  const env = Deno.env.get('RESEND_API_KEY');
  if (env && env.startsWith('re_')) return env;
  try {
    const { data } = await supa.rpc('get_app_secret', { secret_name: 'resend_api_key' });
    if (typeof data === 'string' && data.startsWith('re_')) return data;
  } catch { /* RPC fehlt — dann keine Bestätigungs-Mail */ }
  return null;
}

async function sha256Hex(input: string): Promise<string> {
  const buf = new TextEncoder().encode(input);
  const hash = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Pro Anfrage: welcher Lead gerade gescannt wird. Der Fehlerpfad in
 * `Deno.serve` braucht ihn, um einen abgestürzten Scan am Lead zu vermerken —
 * der Lead selbst bleibt dabei erhalten.
 */
interface AuditRequestState {
  leadId: string | null;
}

/** Antwort, wenn der Scan scheitert, der Lead aber schon gespeichert ist. */
const SCAN_FAILED_LEAD_SAVED =
  'Der Scan konnte nicht abgeschlossen werden. Ihre Angaben sind gespeichert — bitte versuchen Sie es später erneut.';

async function handleAudit(req: Request, state: AuditRequestState): Promise<Response> {
  const preflight = handleOptions(req, corsHeaders);
  if (preflight) return preflight;
  if (req.method !== 'POST') return jsonError(405, 'BAD_REQUEST', 'POST only');

  const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
  const SRK = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

  let body: {
    url?: string;
    email?: string;
    company?: string;
    plan?: string;
    source?: string;
    marketing_consent?: boolean;
    consent_locale?: string;
    /** Honeypot — bleibt bei Menschen leer (siehe AuditStepper). */
    company_website?: string;
  };
  try { body = await req.json(); } catch { return jsonError(400, 'BAD_REQUEST', 'invalid json'); }

  // Bot-Schutz vor jeder weiteren Arbeit: kein Lead, kein Abruf fremder Seiten.
  if (isHoneypotTripped(body)) return jsonError(400, 'BAD_REQUEST', 'invalid request');

  // Mandanten-Scan aus tenant-audit (Service-Role-Key + Caller-Header):
  // kein IP-Limit (tenant-audit begrenzt pro Mandant), kein Lead, keine E-Mail.
  const isTenantScan = await isTrustedInternalScanCall(req.headers, SRK);

  const url = (body.url ?? '').trim();
  const email = isTenantScan ? '' : (body.email ?? '').trim().toLowerCase();
  const company = isTenantScan ? null : (body.company ?? '').trim().slice(0, 200) || null;
  const isOptimizerScan = body.source === 'optimizer';
  // Opt-in only on strict true. Never accept client marketing_consent_at —
  // the BEFORE INSERT trigger sets the server timestamp.
  const consentCols = marketingConsentWrite(
    body.marketing_consent === true,
    resolveConsentLocale(body.consent_locale),
  );

  const ALLOWED_PLANS = new Set(['free', 'starter', 'growth', 'agency', 'enterprise']);
  const planRaw = (body.plan ?? '').trim().toLowerCase();
  const plan = ALLOWED_PLANS.has(planRaw) ? planRaw : null;
  // Kanonische Lead-Quelle (landing, pricing, …) statt des rohen ?source=-Tags.
  const leadSource = resolveFunnelSource(body.source);
  const entryTag = sanitizeEntryTag(body.source);

  if (!url || !URL_RE.test(url)) return jsonError(400, 'INVALID_URL', 'valid http(s) URL required');
  if (!isOptimizerScan && !isTenantScan && (!email || !EMAIL_RE.test(email))) {
    return jsonError(400, 'INVALID_EMAIL', 'valid email required');
  }
  if (email.length > 254) return jsonError(400, 'INVALID_EMAIL', 'email too long');
  if (url.length > 1000) return jsonError(400, 'INVALID_URL', 'url too long');

  // Reject email addresses submitted as URL, and free-email domains
  let parsedHost = '';
  try { parsedHost = new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { /* handled below */ }
  if (EMAIL_RE.test(parsedHost) || FREE_EMAIL_DOMAINS.has(parsedHost)) {
    return jsonError(400, 'INVALID_URL', 'E-Mail-Adressen können nicht geprüft werden. Bitte Domain angeben.');
  }
  // SSRF-Schranke (gemeinsam mit dem oeffentlichen Scan): nur http(s), Ports
  // 80/443, keine Zugangsdaten, keine internen Namen, keine privaten Netze.
  const target = validateScanTarget(url);
  if (!target.ok) return jsonError(400, 'INVALID_URL', target.reason);
  if (parsedHost === 'localhost' || isIpLiteral(target.domain)) {
    return jsonError(400, 'INVALID_URL', 'Lokale Adressen und IP-Adressen sind nicht erlaubt.');
  }

  const ipHeader = req.headers.get('x-forwarded-for') ?? req.headers.get('cf-connecting-ip') ?? 'unknown';
  const ipHash = await sha256Hex(ipHeader);

  const admin = createClient(SUPABASE_URL, SRK, { auth: { persistSession: false } });

  // Rate-limit: 5 audits per ip_hash per hour — public callers only. A tenant
  // scan arrives from the edge runtime's egress IP, shared by every tenant.
  if (!isTenantScan) {
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const { count } = await admin
      .from('gdpr_audits').select('*', { count: 'exact', head: true })
      .eq('ip_hash', ipHash).gte('created_at', oneHourAgo);
    if ((count ?? 0) >= 5) return jsonError(429, 'RATE_LIMITED', 'too many audits, retry later');
  }

  let domain = '';
  try { domain = new URL(url).hostname.toLowerCase(); }
  catch { return jsonError(400, 'INVALID_URL', 'unparsable url'); }

  // ── Lead ZUERST speichern, dann scannen ───────────────────────────────────
  // Vorher entstand der Lead erst nach dem Abruf der fremden Seite: Ein
  // Absturz im Scan verlor ihn, jeder weitere Scan legte ein Duplikat an.
  // Jetzt: dedupliziert über lower(email)|domain (RPC capture_funnel_lead),
  // gespeichert, bevor irgendetwas Fremdes passiert. Der Scan reichert den
  // Lead danach nur noch an. Optimizer- und Mandanten-Scans sind keine Leads.
  const funnelDb = admin as unknown as FunnelDbClient;
  let leadId: string | null = null;
  if (!isOptimizerScan && !isTenantScan) {
    const captured = await captureFunnelLead(funnelDb, {
      email,
      domain: normalizeLeadDomain(domain),
      company,
      source: leadSource,
      entryTag,
      path: '/audit',
      ipHash,
      userAgent: req.headers.get('user-agent')?.slice(0, 500) ?? null,
      marketingConsent: consentCols.marketing_consent,
      consentVersion: consentCols.marketing_consent_text_version,
    });
    if (captured.ok) {
      leadId = captured.leadId;
      await recordFunnelEvent(funnelDb, 'lead_saved', { source: leadSource, is_new_lead: captured.isNew });
      await recordFunnelEvent(funnelDb, 'scan_started', { source: leadSource });
      // Checkbox gesetzt → Double-Opt-in anstoßen. Ohne Bestätigung per Link
      // geht keine Follow-up-Mail raus (Gate in audit_email_drip_due).
      if (consentCols.marketing_consent) {
        const doi = await requestFollowupDoi(funnelDb, leadId);
        const apiKey = doi ? await getResendKey(admin) : null;
        if (doi && apiKey) {
          await sendFollowupDoi({
            apiKey,
            from: `RealSyncDynamics.AI <${Deno.env.get('AUDIT_EMAIL_FROM') ?? 'audit@realsyncdynamicsai.de'}>`,
            to: doi.email,
            confirmUrl: followupConfirmUrl(Deno.env.get('PUBLIC_SITE_URL') ?? 'https://realsyncdynamicsai.de', doi.token),
          });
        }
      }
    } else {
      if (captured.reason !== 'rpc_missing') {
        console.error('gdpr-audit: capture_funnel_lead failed', { reason: captured.reason, code: captured.code });
      }
      // Altpfad (Migration noch nicht ausgerollt oder RPC-Fehler): wie bisher
      // eine Zeile in sales_leads — aber ebenfalls VOR dem Scan.
      const planTag = plan ? ` · plan=${plan}` : '';
      const leadBase = {
        name: null as string | null,
        email,
        company,
        use_case: 'compliance',
        message: `Audit-LP: ${url}${planTag}`,
        source: leadSource,
        path: '/audit',
        user_agent: req.headers.get('user-agent')?.slice(0, 500),
        ip_hash: ipHash,
      };
      const { data: leadRow, error: leadErr } = await insertWithConsentColumnFailSafe<{ id: string }>(
        (row) => admin.from('sales_leads').insert(row).select('id').single(),
        leadBase,
        consentCols,
        (safe) => console.error(
          'gdpr-audit: sales_leads consent columns missing — retry without consent',
          safe,
        ),
      );
      if (leadErr) {
        // Never log full PostgREST error (details may contain email).
        console.error('gdpr-audit: sales_leads insert failed', consentInsertErrorLog(leadErr));
      }
      leadId = leadRow?.id ?? null;
    }
  }
  state.leadId = leadId;

  // Fetch target — 10s timeout, max 1MB
  let html = '';
  let status: number | null = null;
  let headers: Headers | null = null;
  let fetchError: string | null = null;
  try {
    const resp = await fetchWithTimeout(url, 10_000);
    status = resp.status;
    headers = resp.headers;
    if (resp.ok || (status >= 300 && status < 400)) {
      const reader = resp.body?.getReader();
      if (reader) {
        const chunks: Uint8Array[] = [];
        let total = 0;
        while (total < 1_000_000) {
          const { value, done } = await reader.read();
          if (done) break;
          chunks.push(value);
          total += value.byteLength;
        }
        await reader.cancel();
        html = new TextDecoder('utf-8', { fatal: false }).decode(concat(chunks));
      }
    }
  } catch (e) {
    // Eine Weiterleitung auf ein unzulaessiges Ziel ist kein Befund ueber die
    // Seite, sondern eine verweigerte Pruefung — das sagen wir auch so.
    if (e instanceof TargetRefusedError) {
      if (leadId) {
        await markFunnelLeadScan(funnelDb, leadId, 'failed');
        await recordFunnelEvent(funnelDb, 'scan_failed', { source: leadSource });
      }
      return jsonError(400, 'REDIRECT_BLOCKED', 'Die Adresse oder eine ihrer Weiterleitungen zeigt auf ein Ziel, das nicht geprueft werden darf.');
    }
    fetchError = (e as Error).message ?? 'fetch failed';
  }

  const issues: Issue[] = runChecks(url, html, headers, status, fetchError);
  const subpages = await scanSubpages(url, html);
  for (const sub of subpages.issues) issues.push(sub);

  if (status !== null && !fetchError) {
    const facts = extractFacts({
      url,
      html,
      headers,
      privacyHtml: subpages.privacyHtml,
      privacyFound: subpages.privacyFound,
      imprintFound: subpages.imprintFound,
    });
    const ruleFindings = evaluateAll(facts);
    for (const f of ruleFindings) {
      const dupKey = `rule:${f.rule_id}`;
      if (issues.some((i) => i.id === dupKey)) continue;
      // Denselben Sachverhalt nicht zweimal berichten. Von 14 Regeln
      // erschienen in 159 Produktions-Audits nur drei je als `rule:`-Befund —
      // genau jene ohne Heuristik-Entsprechung. Ohne diese Zeile kostet ein
      // fehlender Datenschutz-Link 50 statt 25 Punkte.
      if (isDuplicateOfHeuristic(f.rule_id, issues)) continue;
      issues.push({
        id: dupKey,
        severity: f.severity,
        title: f.title,
        detail: `${f.description} · Quelle: Rule Engine ${RULE_ENGINE_VERSION}.`,
        paragraph_ref: f.norms.join(' · '),
      });
    }
  }

  const coverageInfo = assessScanCoverage(html, status, fetchError);
  if (coverageInfo.coverage === 'limited' && coverageInfo.reason === 'client_rendered_shell') {
    issues.push({
      id: 'scan_coverage_limited',
      severity: 'info',
      title: 'Scan-Reichweite eingeschränkt (client-gerenderte Seite)',
      detail: coverageInfo.notice!,
    });
  }

  const { score, severity } = scoreReport(issues);

  // Der Lead ist oben bereits gespeichert (vor dem Scan). Optimizer- und
  // Mandanten-Scans haben keinen; `leadId` ist dann null.
  const auditConsentCols = (isTenantScan || isOptimizerScan)
    ? marketingConsentWrite(false, 'de')
    : consentCols;

  const auditBase = {
    url,
    domain,
    // gdpr_audits.email ist NOT NULL. Mandanten- und Optimizer-Scans ohne
    // Adresse speichern '' statt null: keine E-Mail, kein Drip
    // (audit_email_drip überspringt ''). Der Lead-Pfad hat oben eine
    // validierte Adresse erzwungen.
    email,
    company,
    score,
    severity,
    issues: issues as unknown as Record<string, unknown>[],
    fetched_status: status,
    fetched_html_bytes: html.length,
    fetched_at: status !== null ? new Date().toISOString() : null,
    fetch_error: fetchError,
    user_agent: req.headers.get('user-agent')?.slice(0, 500),
    ip_hash: ipHash,
    sales_lead_id: leadId,
  };

  const { data: auditRow, error: auditErr } = await insertWithConsentColumnFailSafe<{ id: string }>(
    (row) => admin.from('gdpr_audits').insert(row).select('id').single(),
    auditBase,
    auditConsentCols,
    (safe) => console.error(
      'gdpr-audit: gdpr_audits consent columns missing — retry without consent',
      safe,
    ),
  );
  if (auditErr) {
    console.error('gdpr-audit: gdpr_audits insert failed', consentInsertErrorLog(auditErr));
    if (leadId) {
      await markFunnelLeadScan(funnelDb, leadId, 'failed');
      await recordFunnelEvent(funnelDb, 'scan_failed', { source: leadSource });
      return jsonError(500, 'SCAN_FAILED_LEAD_SAVED', SCAN_FAILED_LEAD_SAVED);
    }
    return jsonError(500, 'INTERNAL', 'Audit konnte nicht gespeichert werden.');
  }

  if (leadId) {
    await markFunnelLeadScan(funnelDb, leadId, 'completed', auditRow!.id);
    await recordFunnelEvent(funnelDb, 'scan_completed', { source: leadSource });
  }
  state.leadId = null; // Scan ist durch — ein späterer Fehler betrifft ihn nicht mehr.

  // P0 Privacy: never return raw email on the public response.
  // Email stays persisted for CRM / audit-report-email delivery.
  // Shareable permalink + FE navigate.state must not receive PII here.
  return jsonResponse({
    ok: true,
    audit_id: auditRow!.id,
    created_at: new Date().toISOString(),
    score,
    severity,
    domain,
    issues,
    fetched_status: status,
    fetched: status !== null && fetchError === null,
    fetch_error: fetchError,
    coverage: coverageInfo.coverage,
    coverage_notice: coverageInfo.notice,
    methodology: {
      audit_engine: AUDIT_ENGINE_VERSION,
      rule_engine: RULE_ENGINE_VERSION,
    },
  });
}

// Ein ungefangener Fehler im Handler endet in der Edge-Runtime als nackte
// Text-500 ohne Access-Control-Allow-Origin. Der Browser verwirft diese
// Antwort schon bei der CORS-Prüfung, fetch() rejected mit „Failed to fetch",
// und der eigentliche Grund erreicht weder UI noch Nutzer — genau so blieb
// der Ausfall vom 2026-08-11 bis 2026-08-30 im Frontend unsichtbar (#1119,
// docs/product/free-scan-recovery.md). Deshalb wird hier alles gefangen und
// als CORS-fähiges JSON ausgeliefert; die Ursache steht im Function-Log.
Deno.serve(async (req) => {
  // P0-Ersatzwege (#2511) als Unterpfade, weil keine neuen Function-Slots möglich sind.
  const replacement = matchPublicReplacementRoute(new URL(req.url).pathname);
  if (replacement) {
    try {
      return await handlePublicReplacement(req, replacement);
    } catch (e) {
      console.error('gdpr-audit/' + replacement + ': unhandled error', (e as Error)?.message ?? 'unknown');
      return jsonError(500, 'INTERNAL', 'request failed');
    }
  }
  const state: AuditRequestState = { leadId: null };
  try {
    return await handleAudit(req, state);
  } catch (e) {
    console.error('gdpr-audit: unhandled error', (e as Error)?.message ?? 'unknown');
    // Der Lead ist vor dem Scan gespeichert worden; der Absturz wird an ihm
    // vermerkt, gelöscht wird nichts.
    if (state.leadId) {
      try {
        const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
          auth: { persistSession: false },
        }) as unknown as FunnelDbClient;
        await markFunnelLeadScan(admin, state.leadId, 'failed');
        await recordFunnelEvent(admin, 'scan_failed', { source: 'governance_scan' });
      } catch { /* Markierung ist Beiwerk */ }
      return jsonError(500, 'SCAN_FAILED_LEAD_SAVED', SCAN_FAILED_LEAD_SAVED);
    }
    return jsonError(500, 'INTERNAL', 'Audit konnte nicht abgeschlossen werden. Bitte später erneut versuchen.');
  }
});

// ─── Heuristik-Checks ─────────────────────────────────────────────────────

