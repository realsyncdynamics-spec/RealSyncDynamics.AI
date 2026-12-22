// site-inbox — reine Logik (kein Deno, kein jsr), vitest-importierbar.
//
// Eingabe eines Formulars (`contact-form`, `booking`) auf einer
// veröffentlichten SiteOS-Seite. Das Formular kennt ausschließlich `site_ref`
// und `form_ref` (Block-ID). Mandant, Projekt, erlaubte Felder und die Frage,
// ob eine Einwilligung nötig ist, kommen IMMER vom Server (Binding +
// veröffentlichter Blueprint) — nie aus dem Request-Body.
//
// Herkunft: Muster aus `backup/m9-inbox-pre-split-20261103`
// (inbox-form-submit/logic.ts), ohne Bot-Kopplung.
//
// Preisrechner (MA-01): Ein `price-calculator`-Block ist ein Formular wie
// `contact-form`. Zusätzlich wählt der Besucher Leistung (Index) und Menge;
// den Richtpreis berechnet der Server aus den Preisspannen des
// VERÖFFENTLICHTEN Blueprints neu (`estimatePrice`, siteos-core). Ein
// Richtpreis aus dem Request wird nie gelesen. Gespeichert wird die Anfrage
// als `contact-form` (CHECK in `site_inquiries.form_kind`) mit den Angaben
// `leistung`, `menge`, `richtpreis` in `extra_fields` — gleiche Tabelle,
// gleiche RLS, gleiche Löschfrist (`delete_after`, Standard 180 Tage).

import {
  PRICE_ESTIMATE_NOTICE,
  PRICE_FIELD_QUANTITY,
  PRICE_FIELD_SERVICE,
  estimatePrice,
  formatPriceRange,
  formatQuantity,
} from '../../../packages/siteos-core/src/blueprint/price-calculator.ts';

export const BODY_MAX_BYTES = 16 * 1024;
export const SITE_REF_RE = /^[A-Za-z0-9_-]{24}$/;
export const FORM_REF_RE = /^[A-Za-z0-9_.:-]{1,80}$/;
export const NONCE_RE = /^[A-Za-z0-9_-]{16,64}$/;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,255}$/;
const PHONE_RE = /^[0-9+()/\s.-]{5,50}$/;
const FIELD_NAME_RE = /^[A-Za-z0-9_-]{1,40}$/;

/** Honeypot-Feld — identisch zu `INBOX_HONEYPOT_FIELD` im Renderer. */
export const HONEYPOT_FIELD = 'company_website';
/** Feldname, den das Turnstile-Widget in das Formular schreibt. */
export const TURNSTILE_FIELD = 'cf-turnstile-response';
export const TURNSTILE_TOKEN_MAX = 2048;

/**
 * Hüllfelder des angebundenen Formulars. Ein Blueprint-Feld dieses Namens
 * würde mit Site-Schlüssel, Formular-Kennung, Idempotenz, Einwilligung,
 * Honeypot oder Turnstile-Token kollidieren — es wird nie als Inhaltsfeld
 * gelesen. Identisch zu `INBOX_RESERVED_FIELD_NAMES` im Renderer.
 */
export const RESERVED_FIELD_NAMES: readonly string[] = Object.freeze([
  'site_ref',
  'form_ref',
  'nonce',
  'consent',
  HONEYPOT_FIELD,
  TURNSTILE_FIELD,
  'g-recaptcha-response',
  'tenant_id',
  'website_project_id',
  'project_id',
  'binding_id',
  // Preisrechner: Auswahl und serverseitig berechneter Richtpreis.
  PRICE_FIELD_SERVICE,
  PRICE_FIELD_QUANTITY,
  'richtpreis',
]);

export function isReservedFieldName(name: string): boolean {
  return RESERVED_FIELD_NAMES.includes(name.toLowerCase());
}

/** Längen entsprechen den CHECKs von public.site_inquiries. */
export const LIMITS = {
  name: 200,
  email: 320,
  phone: 50,
  message: 4000,
  slot: 100,
  extra: 1000,
  extraCount: 10,
} as const;

export type FormKind = 'contact-form' | 'booking' | 'price-calculator';

/** Wert von `site_inquiries.form_kind` (CHECK: nur diese beiden). */
export type StoredFormKind = 'contact-form' | 'booking';

/** Preisrechner-Anfragen werden als `contact-form` gespeichert (keine Migration). */
export function storedFormKind(kind: FormKind): StoredFormKind {
  return kind === 'booking' ? 'booking' : 'contact-form';
}

/** Serverseitige Beschreibung eines veröffentlichten Formulars. */
export interface FormSpec {
  formRef: string;
  kind: FormKind;
  fields: string[];
  /** Nicht-leerer Einwilligungstext im Blueprint ⇒ Einwilligung Pflicht. */
  consentText: string | null;
  /** Nur `price-calculator`: gepflegte Leistungen aus dem veröffentlichten Blueprint. */
  priceItems?: unknown[];
}

// Minimaler Strukturtyp — vermeidet die Kopplung an siteos-core.
interface BlueprintLike {
  pages?: Array<{ blocks?: Array<{ id?: unknown; kind?: unknown; content?: unknown }> }>;
}

/**
 * Sucht das Formular `formRef` im veröffentlichten Blueprint. Nur Blöcke der
 * Art `contact-form`/`booking`/`price-calculator` zählen. Unbekannt → null
 * (fail-closed).
 */
export function formSpecFromBlueprint(blueprint: unknown, formRef: string): FormSpec | null {
  if (!FORM_REF_RE.test(formRef)) return null;
  const bp = blueprint as BlueprintLike | null;
  if (!bp || !Array.isArray(bp.pages)) return null;
  for (const page of bp.pages) {
    if (!page || !Array.isArray(page.blocks)) continue;
    for (const block of page.blocks) {
      if (!block || block.id !== formRef) continue;
      if (block.kind !== 'contact-form' && block.kind !== 'booking' && block.kind !== 'price-calculator') return null;
      const content = (block.content ?? {}) as { fields?: unknown; consentText?: unknown; items?: unknown };
      const fields = Array.isArray(content.fields)
        ? content.fields.filter((f): f is string => typeof f === 'string' && FIELD_NAME_RE.test(f) && !isReservedFieldName(f))
        : [];
      const consentText = typeof content.consentText === 'string' && content.consentText.trim()
        ? content.consentText.trim().slice(0, 2000)
        : null;
      if (block.kind === 'price-calculator') {
        const priceItems = Array.isArray(content.items) ? content.items : [];
        return { formRef, kind: block.kind, fields, consentText, priceItems };
      }
      return { formRef, kind: block.kind, fields, consentText };
    }
  }
  return null;
}

/** Rohdaten aus JSON oder application/x-www-form-urlencoded, nur Strings/Booleans. */
export type RawSubmission = Record<string, string | boolean>;

export type BodyMode = 'json' | 'form';

export type ReadBodyResult =
  | { ok: true; mode: BodyMode; raw: RawSubmission }
  | { ok: false; status: 400 | 415; code: string; message: string };

/** Normalisiert den Request-Body. Verschachtelte Werte werden verworfen. */
export function parseBody(contentType: string | null, text: string): ReadBodyResult {
  const ct = (contentType ?? '').toLowerCase();
  if (ct.startsWith('application/json')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return { ok: false, status: 400, code: 'BAD_REQUEST', message: 'invalid json' };
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, status: 400, code: 'BAD_REQUEST', message: 'invalid body' };
    }
    const raw: RawSubmission = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string' || typeof v === 'boolean') raw[k] = v;
    }
    return { ok: true, mode: 'json', raw };
  }
  if (ct.startsWith('application/x-www-form-urlencoded')) {
    const raw: RawSubmission = {};
    for (const [k, v] of new URLSearchParams(text)) {
      if (!(k in raw)) raw[k] = v;
    }
    return { ok: true, mode: 'form', raw };
  }
  return { ok: false, status: 415, code: 'UNSUPPORTED_MEDIA_TYPE', message: 'json or form-urlencoded required' };
}

/** Honeypot: ein ausgefülltes, für Menschen unsichtbares Feld = Bot. */
export function isHoneypotTripped(raw: RawSubmission): boolean {
  const v = raw[HONEYPOT_FIELD];
  return typeof v === 'string' && v.trim().length > 0;
}

export interface Envelope {
  siteRef: string;
  formRef: string;
  nonce: string | null;
  turnstileToken: string;
}

export type EnvelopeResult =
  | { ok: true; envelope: Envelope }
  | { ok: false; code: 'BAD_REQUEST' | 'TURNSTILE_REQUIRED'; message: string };

/** Pflichtangaben vor jeder DB-Abfrage. tenant_id/project_id werden nie gelesen. */
export function parseEnvelope(raw: RawSubmission): EnvelopeResult {
  const siteRef = typeof raw.site_ref === 'string' ? raw.site_ref : '';
  if (!SITE_REF_RE.test(siteRef)) return { ok: false, code: 'BAD_REQUEST', message: 'invalid site_ref' };
  const formRef = typeof raw.form_ref === 'string' ? raw.form_ref : '';
  if (!FORM_REF_RE.test(formRef)) return { ok: false, code: 'BAD_REQUEST', message: 'invalid form_ref' };
  let nonce: string | null = null;
  if (raw.nonce !== undefined && raw.nonce !== '') {
    if (typeof raw.nonce !== 'string' || !NONCE_RE.test(raw.nonce)) {
      return { ok: false, code: 'BAD_REQUEST', message: 'invalid nonce' };
    }
    nonce = raw.nonce;
  }
  const token = typeof raw[TURNSTILE_FIELD] === 'string' ? (raw[TURNSTILE_FIELD] as string).trim() : '';
  if (!token || token.length > TURNSTILE_TOKEN_MAX) {
    return { ok: false, code: 'TURNSTILE_REQUIRED', message: 'turnstile token required' };
  }
  return { ok: true, envelope: { siteRef, formRef, nonce, turnstileToken: token } };
}

export interface InquiryFields {
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  message: string | null;
  preferred_slot: string | null;
  extra_fields: Record<string, string>;
  consentGiven: boolean;
}

export type FieldsResult =
  | { ok: true; fields: InquiryFields }
  | { ok: false; code: 'VALIDATION'; message: string };

function cap(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  // Steuerzeichen außer Zeilenumbruch/Tab entfernen.
  // eslint-disable-next-line no-control-regex
  const s = v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  if (!s) return null;
  return s.length > max ? s.slice(0, max) : s;
}

function isConsentTrue(v: unknown): boolean {
  return v === true || v === 'on' || v === 'true' || v === '1';
}

/**
 * Prüft die Eingabe gegen die serverseitige Formularbeschreibung:
 *   • nur deklarierte Felder werden übernommen, alle sind Pflicht
 *     (der Renderer markiert jedes Feld `required`);
 *   • E-Mail/Telefon im Format;
 *   • Einwilligung Pflicht genau dann, wenn der Blueprint einen
 *     Einwilligungstext führt.
 */
export function validateFields(spec: FormSpec, raw: RawSubmission): FieldsResult {
  const out: InquiryFields = {
    contact_name: null,
    contact_email: null,
    contact_phone: null,
    message: null,
    preferred_slot: null,
    extra_fields: {},
    consentGiven: false,
  };
  if (spec.fields.length === 0) return { ok: false, code: 'VALIDATION', message: 'form has no fields' };

  let extraCount = 0;
  for (const field of spec.fields) {
    const max = field === 'name' ? LIMITS.name
      : field === 'email' ? LIMITS.email
      : field === 'phone' ? LIMITS.phone
      : field === 'message' ? LIMITS.message
      : field === 'slot' ? LIMITS.slot
      : LIMITS.extra;
    const value = cap(raw[field], max);
    if (!value) return { ok: false, code: 'VALIDATION', message: `${field} required` };

    switch (field) {
      case 'name': out.contact_name = value; break;
      case 'email':
        if (!EMAIL_RE.test(value)) return { ok: false, code: 'VALIDATION', message: 'invalid email' };
        out.contact_email = value; break;
      case 'phone':
        if (!PHONE_RE.test(value)) return { ok: false, code: 'VALIDATION', message: 'invalid phone' };
        out.contact_phone = value; break;
      case 'message': out.message = value; break;
      case 'slot': out.preferred_slot = value; break;
      default:
        if (extraCount >= LIMITS.extraCount) break;
        out.extra_fields[field] = value;
        extraCount += 1;
    }
  }

  if (spec.kind === 'price-calculator') {
    // Richtpreis ausschließlich aus dem veröffentlichten Blueprint.
    const estimate = estimatePrice(spec.priceItems ?? [], raw[PRICE_FIELD_SERVICE], raw[PRICE_FIELD_QUANTITY]);
    if (!estimate) return { ok: false, code: 'VALIDATION', message: 'invalid price selection' };
    out.extra_fields[PRICE_FIELD_SERVICE] = estimate.item.label;
    out.extra_fields[PRICE_FIELD_QUANTITY] = `${formatQuantity(estimate.quantityHundredths)} ${estimate.item.unit}`;
    out.extra_fields.richtpreis = `${formatPriceRange(estimate.minCents, estimate.maxCents)} (${PRICE_ESTIMATE_NOTICE.toLowerCase()})`;
  }

  if (spec.consentText) {
    if (!isConsentTrue(raw.consent)) return { ok: false, code: 'VALIDATION', message: 'consent required' };
    out.consentGiven = true;
  }
  return { ok: true, fields: out };
}

/**
 * Client-IP aus Proxy-Headern — für Isolate-Rate-Limit und Turnstile. In der
 * DB landet sie nie im Klartext, höchstens als `hashClientIp`.
 */
export function clientIp(headers: Headers): string {
  const cf = headers.get('cf-connecting-ip')?.trim();
  if (cf) return cf;
  const xff = headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  return 'unknown';
}

/**
 * Gesalzener IP-Hash (HMAC-SHA-256, hex) für das Teillimit je IP und Binding.
 * Ohne Salz (Secret `SITE_INBOX_IP_HASH_SALT`) oder ohne bekannte IP → null:
 * dann wird weder Klartext noch ungesalzener Hash gespeichert und das
 * DB-Teillimit je IP entfällt (Isolate-Limit und Limit je Binding bleiben).
 */
export async function hashClientIp(ip: string, salt: string): Promise<string | null> {
  if (!salt || !ip || ip === 'unknown') return null;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(salt), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`site-inbox:${ip}`)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Erwartete Ziel-Domains der Rücksprung-URL. `website_projects.deployment_url`
 * ist per RLS für Mandantenmitglieder beschreibbar; SiteOS-Produktion schreibt
 * dort ausschließlich Cloudflare-Pages-URLs. Alles andere → kein Redirect.
 */
export const RETURN_HOST_SUFFIXES: readonly string[] = Object.freeze(['.pages.dev']);

export function isExpectedReturnHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return RETURN_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix) && host.length > suffix.length);
}

/**
 * Rücksprung-URL für Formulare ohne Skript (303). Nur aus der in der DB
 * hinterlegten `deployment_url`, nur https und nur auf erwartete Domains
 * (`RETURN_HOST_SUFFIXES`) — nie aus Referer/Body (kein offener Redirect).
 */
export function returnUrl(deploymentUrl: string | null, outcome: 'eingegangen' | 'fehler'): string | null {
  if (!deploymentUrl) return null;
  try {
    const url = new URL(deploymentUrl);
    if (url.protocol !== 'https:') return null;
    if (url.username || url.password || url.port) return null;
    if (!isExpectedReturnHost(url.hostname)) return null;
    url.search = '';
    url.hash = '';
    url.searchParams.set('anfrage', outcome);
    return url.toString();
  } catch {
    return null;
  }
}
