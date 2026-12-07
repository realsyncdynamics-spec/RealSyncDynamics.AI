// site-inbox — Handler (kein Deno, kein jsr). Getestet in
// test/edge/site-inbox.test.ts gegen ein In-Memory-Repo.
//
// Ablauf (fail-closed, kein KI-Aufruf):
//   OPTIONS → CORS · nur POST
//   Turnstile-Secret vorhanden? sonst 503, nichts geschrieben
//   Body ≤ 16 KB, JSON oder form-urlencoded · Honeypot → 400 ohne Schreiben
//   site_ref, form_ref, nonce, Turnstile-Token (Pflicht)
//   Isolate-Rate-Limit je IP (5/min) · Turnstile-Siteverify → sonst 403
//   resolve_site_inbox (Binding aktiv + Seite live) → sonst 404
//   Turnstile-Hostname passt zur deployment_url oder zu einer von Cloudflare
//   verifizierten Kundendomain des Projekts (P1-03), Action = site-inbox → sonst 403
//   Formular aus dem veröffentlichten Blueprint → sonst 404
//   Felder gegen das Formular prüfen, Einwilligung falls verlangt
//   submit_site_inquiry: DB-Rate-Limit je Binding (30/h) und je IP-Hash +
//   Binding (5/h), Idempotenz (binding_id + nonce) und INSERT atomar
//
// Mandant und Projekt stammen ausschließlich aus resolve_site_inbox. Die
// Antwort enthält nie tenant_id, project_id oder Binding-Daten.
//
// Formulare ohne Skript (form-urlencoded) bekommen nach der Auflösung eine
// 303-Weiterleitung auf die in der DB hinterlegte Seiten-URL bzw. — wenn das
// Widget auf einer verifizierten Kundendomain gelöst wurde — auf diese
// (?anfrage=eingegangen|fehler), sonst JSON.

import { buildCorsHeaders, handleOptions, jsonError, jsonResponse, methodNotAllowed } from '../_shared/gateway.ts';
import { readCappedText } from '../_shared/readCappedBody.ts';
import { checkAnonRateLimit } from '../_shared/anonRateLimit.ts';
import type { SiteInboxRepo } from './repo.ts';
import type { InquiryNotifier } from './notify.ts';
import { checkTurnstileBinding, normalizeVerifiedDomains, type TurnstileVerifier } from './turnstile.ts';
import {
  BODY_MAX_BYTES,
  clientIp,
  hashClientIp,
  formSpecFromBlueprint,
  isHoneypotTripped,
  parseBody,
  parseEnvelope,
  returnUrl,
  validateFields,
} from './logic.ts';

export const RATE_LIMIT_PER_MINUTE = 5;
/** Entspricht dem Limit je Binding in public.submit_site_inquiry. */
export const RATE_LIMIT_PER_HOUR_PER_SITE = 30;
/** Entspricht dem Teillimit je IP-Hash und Binding in public.submit_site_inquiry. */
export const RATE_LIMIT_PER_HOUR_PER_IP = 5;

export interface HandlerDeps {
  repo: SiteInboxRepo;
  /** Function-Secret TURNSTILE_SECRET_KEY. Leer → 503, nichts wird geschrieben. */
  turnstileSecret: string;
  verifyTurnstile: TurnstileVerifier;
  /**
   * Function-Secret SITE_INBOX_IP_HASH_SALT. Leer → kein IP-Hash gespeichert,
   * DB-Teillimit je IP entfällt (nie Klartext-IP).
   */
  ipHashSalt?: string;
  /**
   * Benachrichtigung — absichtlich nicht verdrahtet (siehe notify.ts,
   * wartet auf Owner-Entscheidung Mailweg).
   */
  notifier?: InquiryNotifier;
  now?: () => Date;
  /** Isolate-Zähler, injizierbar für Tests. */
  anonLimit?: (key: string) => { allowed: boolean };
}

const cors = buildCorsHeaders('POST, OPTIONS');

function redirect(location: string): Response {
  return new Response(null, { status: 303, headers: { ...cors, Location: location } });
}

export async function handleSiteInbox(req: Request, deps: HandlerDeps): Promise<Response> {
  const preflight = handleOptions(req, cors);
  if (preflight) return preflight;
  if (req.method !== 'POST') return methodNotAllowed(cors);

  // Ohne Turnstile-Secret keine Annahme — abgelehnt, nicht durchgelassen.
  if (!deps.turnstileSecret) {
    return jsonError(503, 'NOT_CONFIGURED', 'form intake not configured', cors);
  }

  const body = await readCappedText(req, BODY_MAX_BYTES);
  if (!body.ok) return jsonError(413, 'BODY_TOO_LARGE', `max ${BODY_MAX_BYTES} bytes`, cors);

  const parsed = parseBody(req.headers.get('content-type'), body.text);
  if (!parsed.ok) return jsonError(parsed.status, parsed.code, parsed.message, cors);
  const { mode, raw } = parsed;

  // Honeypot vor jeder weiteren Arbeit: gleiche Antwort wie ungültige Eingabe.
  if (isHoneypotTripped(raw)) return jsonError(400, 'BAD_REQUEST', 'invalid request', cors);

  const env = parseEnvelope(raw);
  if (!env.ok) return jsonError(400, env.code, env.message, cors);
  const { siteRef, formRef, nonce, turnstileToken } = env.envelope;

  const ip = clientIp(req.headers);
  const limiter = deps.anonLimit ?? ((key: string) =>
    checkAnonRateLimit(key, { max: RATE_LIMIT_PER_MINUTE, windowMs: 60_000, bucket: 'site-inbox' }));
  if (!limiter(ip).allowed) {
    return jsonError(429, 'RATE_LIMITED', 'too many submissions, retry later', { ...cors, 'Retry-After': '60' });
  }

  const check = await deps.verifyTurnstile(turnstileToken, ip, nonce);
  if (!check.success) return jsonError(403, 'TURNSTILE_FAILED', 'verification failed', cors);

  // Fail-closed: unbekannt, deaktiviert oder Seite nicht live → 404.
  const site = await deps.repo.resolveSite(siteRef);
  if (!site) return jsonError(404, 'NOT_FOUND', 'unknown site', cors);

  // Verifizierte Kundendomains des Projekts (P1-03), serverseitig gelesen.
  // Fehler beim Lesen → leere Liste: dann gelten nur die *.pages.dev-Hosts.
  let verifiedDomains: string[] = [];
  try {
    verifiedDomains = normalizeVerifiedDomains(await deps.repo.verifiedDomains(site.website_project_id));
  } catch (e) {
    console.warn('[site-inbox] verified domains unavailable', e instanceof Error ? e.message : String(e));
    verifiedDomains = [];
  }

  // Token muss auf DIESER Seite und für DIESEN Zweck gelöst sein — sonst
  // ließe sich ein Token einer fremden Seite (gleicher Site-Key) einlösen.
  if (!checkTurnstileBinding(check, site.deployment_url, verifiedDomains).ok) {
    return jsonError(403, 'TURNSTILE_FAILED', 'verification failed', cors);
  }
  const back = { host: check.hostname, verifiedDomains };

  const fail = (status: number, code: string, message: string, headers = cors): Response => {
    const to = mode === 'form' ? returnUrl(site.deployment_url, 'fehler', back) : null;
    return to ? redirect(to) : jsonError(status, code, message, headers);
  };

  const blueprint = await deps.repo.loadPublishedBlueprint(site.tenant_id, site.website_project_id);
  const spec = blueprint ? formSpecFromBlueprint(blueprint, formRef) : null;
  if (!spec) return fail(404, 'FORM_NOT_FOUND', 'unknown form');

  const fields = validateFields(spec, raw);
  if (!fields.ok) return fail(400, fields.code, fields.message);

  const now = deps.now ? deps.now() : new Date();
  const ipHash = await hashClientIp(ip, deps.ipHashSalt ?? '');

  const f = fields.fields;
  const result = await deps.repo.submitInquiry({
    binding_id: site.binding_id,
    form_ref: spec.formRef,
    form_kind: spec.kind,
    contact_name: f.contact_name,
    contact_email: f.contact_email,
    contact_phone: f.contact_phone,
    message: f.message,
    preferred_slot: f.preferred_slot,
    extra_fields: f.extra_fields,
    consent_at: f.consentGiven ? now.toISOString() : null,
    consent_text: f.consentGiven ? spec.consentText : null,
    nonce,
    turnstile_verified: true,
    ip_hash: ipHash,
  });

  if (result.status === 'rate_limited') {
    return fail(429, 'RATE_LIMITED', 'too many submissions, retry later', { ...cors, 'Retry-After': '3600' });
  }
  // Binding zwischen Auflösung und Annahme abgeschaltet / Seite nicht mehr live.
  if (result.status === 'not_found') return jsonError(404, 'NOT_FOUND', 'unknown site', cors);
  if (result.status === 'error') return fail(500, 'INTERNAL', 'could not store request');
  const id = result.id;
  const created = result.status === 'created';

  if (created && deps.notifier) {
    // Derzeit nie erreicht (kein Notifier verdrahtet, siehe notify.ts).
    await deps.notifier.notify({
      inquiryId: id,
      tenantId: site.tenant_id,
      websiteProjectId: site.website_project_id,
      formKind: spec.kind,
      receivedAt: now.toISOString(),
    });
  }

  if (mode === 'form') {
    const to = returnUrl(site.deployment_url, 'eingegangen', back);
    if (to) return redirect(to);
  }
  return jsonResponse(
    { ok: true, status: created ? 'received' : 'duplicate', reference: id.slice(0, 8) },
    created ? 201 : 200,
    cors,
  );
}
