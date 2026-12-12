/**
 * Übergabe aus dem Selbst-Onboarding auf voice.realsyncdynamicsai.de (Stufe 3).
 *
 * Das Onboarding schickt den Kunden nach `/voice/start#vva=<base64url(JSON)>`.
 * Der Link-Anker geht nicht an einen Server. Hier wird er streng geprüft
 * (nur bekannte Felder, Längen, Formate), bis zu 7 Tage im Browser gemerkt
 * (Anmeldung und Stripe-Checkout dazwischen) und nach dem Kauf in den
 * Voice-Bot des Mandanten übernommen. Die Übergabe ist Kundeneingabe:
 * Mandant, Rechte, Kontingent und Freischaltung kommen nie daraus.
 */
import { VOICE_STANDALONE_OFFERS } from '@/shared/pricing';

export const HANDOFF_VERSION = 1;
export const HANDOFF_STORAGE_KEY = 'rs.voice.onboarding.v1';
export const HANDOFF_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_FRAGMENT_CHARS = 12 * 1024;

export const HANDOFF_BRANCHES = [
  'trades', 'butcher', 'auto_repair', 'gastronomy', 'property_management',
  'law_office', 'medical_practice', 'tax_advisory',
] as const;
export type HandoffBranch = (typeof HANDOFF_BRANCHES)[number];

export const ELEVATED_BRANCHES: readonly HandoffBranch[] = ['law_office', 'medical_practice', 'tax_advisory'];

export const HANDOFF_VOICES = [
  'ara', 'eve', 'leo', 'rex', 'sal', 'altair', 'atlas', 'aurora', 'carina', 'castor', 'celeste', 'cosmo',
  'helios', 'helix', 'iris', 'kepler', 'liora', 'lumen', 'luna', 'lux', 'naksh', 'orion', 'perseus', 'rigel',
  'sirius', 'ursa', 'zagan', 'zenith',
] as const;

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Day = (typeof DAYS)[number];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const REGION = /^[A-Z]{2}$/;

export interface VoiceOnboardingHandoff {
  v: 1;
  branch: HandoffBranch;
  business_name: string;
  handoff_target: string | null;
  offer_id: string | null;
  channel: 'web' | 'telephony';
  voice_id: string;
  greeting: string;
  business_hours: Record<Day, Array<[string, string]>>;
  apply_public_holidays: boolean;
  holiday_region: string | null;
  company_closures: Array<{ from: string; to: string; label: string }>;
  faq: Array<{ frage: string; antwort: string }>;
  ai_disclosure_enabled: boolean;
  telephony_approved: boolean;
}

export type HandoffResult =
  | { ok: true; handoff: VoiceOnboardingHandoff }
  | { ok: false; error: string };

function cleanText(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const s = v.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s || s.length > max) return null;
  return s;
}

function validDate(s: unknown): s is string {
  return typeof s === 'string' && DATE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
}

/** Prüft ein bereits geparstes Objekt. Unbekannte Felder werden verworfen. */
export function validateHandoff(raw: unknown): HandoffResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'BAD_HANDOFF' };
  const r = raw as Record<string, unknown>;
  if (r.v !== HANDOFF_VERSION) return { ok: false, error: 'UNSUPPORTED_VERSION' };
  if (!HANDOFF_BRANCHES.includes(r.branch as HandoffBranch)) return { ok: false, error: 'BAD_BRANCH' };
  const business = cleanText(r.business_name, 120);
  if (!business) return { ok: false, error: 'BAD_BUSINESS_NAME' };
  let handoffTarget: string | null = null;
  if (r.handoff_target !== undefined && r.handoff_target !== null && r.handoff_target !== '') {
    handoffTarget = cleanText(r.handoff_target, 120);
    if (!handoffTarget) return { ok: false, error: 'BAD_HANDOFF_TARGET' };
  }
  let offerId: string | null = null;
  if (r.offer_id !== undefined && r.offer_id !== null) {
    if (!VOICE_STANDALONE_OFFERS.some((o) => o.id === r.offer_id)) return { ok: false, error: 'BAD_OFFER' };
    offerId = r.offer_id as string;
  }
  if (r.channel !== 'web' && r.channel !== 'telephony') return { ok: false, error: 'BAD_CHANNEL' };
  if (!HANDOFF_VOICES.includes(r.voice_id as (typeof HANDOFF_VOICES)[number])) return { ok: false, error: 'BAD_VOICE' };
  const greeting = cleanText(r.greeting, 600);
  if (!greeting) return { ok: false, error: 'BAD_GREETING' };

  const bhRaw = r.business_hours;
  if (!bhRaw || typeof bhRaw !== 'object' || Array.isArray(bhRaw)) return { ok: false, error: 'BAD_HOURS' };
  for (const k of Object.keys(bhRaw)) if (!DAYS.includes(k as Day)) return { ok: false, error: 'BAD_HOURS' };
  const hours = {} as Record<Day, Array<[string, string]>>;
  for (const d of DAYS) {
    const v = (bhRaw as Record<string, unknown>)[d] ?? [];
    if (!Array.isArray(v) || v.length > 2) return { ok: false, error: 'BAD_HOURS' };
    const spans: Array<[string, string]> = [];
    for (const span of v) {
      if (!Array.isArray(span) || span.length !== 2) return { ok: false, error: 'BAD_HOURS' };
      const [from, to] = span as unknown[];
      if (typeof from !== 'string' || typeof to !== 'string' || !TIME.test(from) || !TIME.test(to) || from >= to) {
        return { ok: false, error: 'BAD_HOURS' };
      }
      spans.push([from, to]);
    }
    hours[d] = spans;
  }

  const applyHolidays = r.apply_public_holidays === true;
  let region: string | null = null;
  if (applyHolidays) {
    if (typeof r.holiday_region !== 'string' || !REGION.test(r.holiday_region)) return { ok: false, error: 'BAD_REGION' };
    region = r.holiday_region;
  }

  const closures: VoiceOnboardingHandoff['company_closures'] = [];
  if (r.company_closures !== undefined) {
    if (!Array.isArray(r.company_closures) || r.company_closures.length > 20) return { ok: false, error: 'BAD_CLOSURES' };
    for (const c of r.company_closures as Array<Record<string, unknown>>) {
      const label = cleanText(c?.label, 80);
      if (!validDate(c?.from) || !validDate(c?.to) || (c.to as string) < (c.from as string) || !label) {
        return { ok: false, error: 'BAD_CLOSURES' };
      }
      closures.push({ from: c.from as string, to: c.to as string, label });
    }
  }

  const faq: VoiceOnboardingHandoff['faq'] = [];
  if (r.faq !== undefined) {
    if (!Array.isArray(r.faq) || r.faq.length > 8) return { ok: false, error: 'BAD_FAQ' };
    for (const f of r.faq as Array<Record<string, unknown>>) {
      const q = cleanText(f?.frage, 200);
      const a = cleanText(f?.antwort, 500);
      if (!q || !a) return { ok: false, error: 'BAD_FAQ' };
      faq.push({ frage: q, antwort: a });
    }
  }

  return {
    ok: true,
    handoff: {
      v: 1,
      branch: r.branch as HandoffBranch,
      business_name: business,
      handoff_target: handoffTarget,
      offer_id: offerId,
      channel: r.channel,
      voice_id: r.voice_id as string,
      greeting,
      business_hours: hours,
      apply_public_holidays: applyHolidays,
      holiday_region: region,
      company_closures: closures,
      faq,
      ai_disclosure_enabled: r.ai_disclosure_enabled === true,
      telephony_approved: r.telephony_approved === true,
    },
  };
}

function base64UrlToUtf8(s: string): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(s)) return null;
  try {
    const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/** Liest `#vva=…` aus `location.hash`. Kein Anker → NO_HANDOFF. */
export function parseHandoffFragment(hash: string): HandoffResult {
  const h = (hash || '').replace(/^#/, '');
  const m = /^vva=([A-Za-z0-9_-]*)$/.exec(h);
  if (!m) return { ok: false, error: 'NO_HANDOFF' };
  if (m[1].length === 0 || m[1].length > MAX_FRAGMENT_CHARS) return { ok: false, error: 'BAD_ENCODING' };
  const text = base64UrlToUtf8(m[1]);
  if (text === null) return { ok: false, error: 'BAD_ENCODING' };
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { return { ok: false, error: 'BAD_JSON' }; }
  return validateHandoff(parsed);
}

// ---- Zwischenspeicher im Browser ------------------------------------------------------------

interface StorageLike { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }

export function savePendingHandoff(store: StorageLike, h: VoiceOnboardingHandoff, now = Date.now()): void {
  store.setItem(HANDOFF_STORAGE_KEY, JSON.stringify({ saved_at: now, handoff: h }));
}

/** Gemerkte Übergabe; abgelaufene oder ungültige Einträge werden gelöscht. */
export function loadPendingHandoff(store: StorageLike, now = Date.now()): VoiceOnboardingHandoff | null {
  const raw = store.getItem(HANDOFF_STORAGE_KEY);
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as { saved_at?: unknown; handoff?: unknown };
    if (typeof p.saved_at !== 'number' || now - p.saved_at > HANDOFF_TTL_MS || p.saved_at > now + 60_000) {
      store.removeItem(HANDOFF_STORAGE_KEY);
      return null;
    }
    const v = validateHandoff(p.handoff); // erneut prüfen: localStorage ist ebenfalls Eingabe
    if (!v.ok) { store.removeItem(HANDOFF_STORAGE_KEY); return null; }
    return v.handoff;
  } catch {
    store.removeItem(HANDOFF_STORAGE_KEY);
    return null;
  }
}

export function clearPendingHandoff(store: StorageLike): void {
  store.removeItem(HANDOFF_STORAGE_KEY);
}

// ---- Übernahme in den Voice-Bot -------------------------------------------------------------

export interface BotPatch {
  greeting: string;
  config: Record<string, unknown>;
}

/**
 * Was in den Voice-Bot geschrieben wird: Begrüßung und `config.onboarding`.
 * Bestehende Konfiguration (z. B. `provider`) bleibt; `enabled`, Mandant,
 * Kanal und Kontingent werden nie aus der Übergabe gesetzt.
 */
export function botPatchFromHandoff(h: VoiceOnboardingHandoff, existingConfig: unknown, now = new Date()): BotPatch {
  const base = existingConfig && typeof existingConfig === 'object' && !Array.isArray(existingConfig)
    ? { ...(existingConfig as Record<string, unknown>) }
    : {};
  return {
    greeting: h.greeting,
    config: {
      ...base,
      onboarding: {
        source: 'voice_onboarding',
        version: h.v,
        applied_at: now.toISOString(),
        branch: h.branch,
        business_name: h.business_name,
        handoff_target: h.handoff_target,
        requested_offer_id: h.offer_id,
        requested_channel: h.channel,
        voice_id: h.voice_id,
        business_hours: h.business_hours,
        apply_public_holidays: h.apply_public_holidays,
        holiday_region: h.holiday_region,
        company_closures: h.company_closures,
        faq: h.faq,
        ai_disclosure_enabled: h.ai_disclosure_enabled,
      },
    },
  };
}

/** Angebot für den Checkout: aus der Übergabe, sonst Starter; Kanzlei/Praxis nur für die passenden Branchen. */
export function checkoutOfferFor(h: VoiceOnboardingHandoff): string {
  const elevated = ELEVATED_BRANCHES.includes(h.branch);
  if (elevated) return 'kanzlei_praxis';
  if (h.offer_id && h.offer_id !== 'kanzlei_praxis') return h.offer_id;
  return h.channel === 'telephony' ? 'professional' : 'starter';
}
