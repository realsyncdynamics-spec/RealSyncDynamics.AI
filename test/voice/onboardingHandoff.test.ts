import { describe, expect, it } from 'vitest';
import {
  HANDOFF_STORAGE_KEY,
  HANDOFF_TTL_MS,
  botPatchFromHandoff,
  checkoutOfferFor,
  clearPendingHandoff,
  loadPendingHandoff,
  parseHandoffFragment,
  savePendingHandoff,
  validateHandoff,
} from '../../src/features/voice/onboardingHandoff';

const VALID = {
  v: 1,
  source: 'voice.realsyncdynamicsai.de/onboarding',
  branch: 'trades',
  business_name: 'SHK Meisterbetrieb Rennsteig',
  handoff_target: 'Bereitschaftsdienst +49 3679 000111',
  offer_id: 'professional',
  channel: 'telephony',
  voice_id: 'castor',
  greeting: 'Guten Tag! Sie sprechen mit dem KI-Sprachassistenten von SHK Meisterbetrieb Rennsteig.',
  business_hours: { mon: [['08:00', '18:00']], tue: [['08:00', '18:00']], wed: [], thu: [], fri: [], sat: [], sun: [] },
  apply_public_holidays: true,
  holiday_region: 'TH',
  company_closures: [{ from: '2026-12-24', to: '2027-01-02', label: 'Betriebsferien' }],
  faq: [{ frage: 'Notdienst?', antwort: 'Ja, rund um die Uhr.' }],
  ai_disclosure_enabled: true,
  telephony_approved: true,
};

function encode(obj: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return '#vva=' + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

class MemStore {
  map = new Map<string, string>();
  getItem(k: string) { return this.map.has(k) ? this.map.get(k)! : null; }
  setItem(k: string, v: string) { this.map.set(k, v); }
  removeItem(k: string) { this.map.delete(k); }
}

describe('parseHandoffFragment', () => {
  it('liest einen gültigen Anker aus dem Onboarding (UTF-8, base64url)', () => {
    const r = parseHandoffFragment(encode(VALID));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.handoff.business_name).toBe('SHK Meisterbetrieb Rennsteig');
    expect(r.handoff.business_hours.mon).toEqual([['08:00', '18:00']]);
    expect(r.handoff.company_closures[0].label).toBe('Betriebsferien');
    expect((r.handoff as unknown as Record<string, unknown>).source).toBe(undefined);
  });

  it('ohne Anker, mit falscher Kodierung oder kaputtem JSON → Fehler', () => {
    expect(parseHandoffFragment('')).toEqual({ ok: false, error: 'NO_HANDOFF' });
    expect(parseHandoffFragment('#andere=1')).toEqual({ ok: false, error: 'NO_HANDOFF' });
    expect(parseHandoffFragment('#vva=')).toEqual({ ok: false, error: 'BAD_ENCODING' });
    expect(parseHandoffFragment('#vva=' + 'A'.repeat(13 * 1024))).toEqual({ ok: false, error: 'BAD_ENCODING' });
    expect(parseHandoffFragment('#vva=bm9wZQ')).toEqual({ ok: false, error: 'BAD_JSON' });
  });
});

describe('validateHandoff', () => {
  it('lehnt unbekannte Werte, falsche Zeiten, Daten und Längen ab', () => {
    expect(validateHandoff({ ...VALID, v: 2 })).toEqual({ ok: false, error: 'UNSUPPORTED_VERSION' });
    expect(validateHandoff({ ...VALID, branch: 'casino' })).toEqual({ ok: false, error: 'BAD_BRANCH' });
    expect(validateHandoff({ ...VALID, offer_id: 'gratis' })).toEqual({ ok: false, error: 'BAD_OFFER' });
    expect(validateHandoff({ ...VALID, channel: 'sms' })).toEqual({ ok: false, error: 'BAD_CHANNEL' });
    expect(validateHandoff({ ...VALID, voice_id: 'x' })).toEqual({ ok: false, error: 'BAD_VOICE' });
    expect(validateHandoff({ ...VALID, greeting: 'x'.repeat(601) })).toEqual({ ok: false, error: 'BAD_GREETING' });
    expect(validateHandoff({ ...VALID, business_hours: { mon: [['18:00', '08:00']] } })).toEqual({ ok: false, error: 'BAD_HOURS' });
    expect(validateHandoff({ ...VALID, business_hours: { feiertag: [] } })).toEqual({ ok: false, error: 'BAD_HOURS' });
    expect(validateHandoff({ ...VALID, holiday_region: 'Thüringen' })).toEqual({ ok: false, error: 'BAD_REGION' });
    expect(validateHandoff({ ...VALID, company_closures: [{ from: '2027-01-02', to: '2026-12-24', label: 'x' }] })).toEqual({ ok: false, error: 'BAD_CLOSURES' });
    expect(validateHandoff({ ...VALID, faq: new Array(9).fill(VALID.faq[0]) })).toEqual({ ok: false, error: 'BAD_FAQ' });
  });

  it('übernimmt keine Steuerfelder wie Mandant, Freischaltung oder Kontingent', () => {
    const r = validateHandoff({ ...VALID, tenant_id: 't-fremd', enabled: true, monthly_minutes: 99999, role: 'owner' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const keys = Object.keys(r.handoff);
    for (const k of ['tenant_id', 'enabled', 'monthly_minutes', 'role']) expect(keys).not.toContain(k);
  });

  it('bereinigt Steuerzeichen und Zeilenumbrüche', () => {
    const r = validateHandoff({ ...VALID, business_name: '  Muster\n\u0007GmbH  ' });
    expect(r.ok && r.handoff.business_name).toBe('Muster GmbH');
  });
});

describe('Zwischenspeicher', () => {
  it('merkt, lädt und löscht; prüft beim Laden erneut', () => {
    const store = new MemStore();
    const h = (parseHandoffFragment(encode(VALID)) as { ok: true; handoff: never }).handoff;
    savePendingHandoff(store, h, 1_000);
    expect(loadPendingHandoff(store, 2_000)?.business_name).toBe('SHK Meisterbetrieb Rennsteig');
    clearPendingHandoff(store);
    expect(loadPendingHandoff(store, 2_000)).toBeNull();

    store.setItem(HANDOFF_STORAGE_KEY, JSON.stringify({ saved_at: 1_000, handoff: { ...VALID, branch: 'casino' } }));
    expect(loadPendingHandoff(store, 2_000)).toBeNull();
    expect(store.getItem(HANDOFF_STORAGE_KEY)).toBeNull();
  });

  it('verfällt nach 7 Tagen', () => {
    const store = new MemStore();
    const h = (parseHandoffFragment(encode(VALID)) as { ok: true; handoff: never }).handoff;
    savePendingHandoff(store, h, 0);
    expect(loadPendingHandoff(store, HANDOFF_TTL_MS + 1)).toBeNull();
    expect(store.getItem(HANDOFF_STORAGE_KEY)).toBeNull();
  });
});

describe('botPatchFromHandoff', () => {
  it('setzt Begrüßung und config.onboarding, behält bestehende Konfiguration', () => {
    const h = (parseHandoffFragment(encode(VALID)) as { ok: true; handoff: never }).handoff;
    const p = botPatchFromHandoff(h, { provider: 'grok', onboarding: { alt: true } }, new Date('2026-12-12T10:00:00Z'));
    expect(p.greeting).toBe(VALID.greeting);
    expect(p.config.provider).toBe('grok');
    const ob = p.config.onboarding as Record<string, unknown>;
    expect(ob.source).toBe('voice_onboarding');
    expect(ob.applied_at).toBe('2026-12-12T10:00:00.000Z');
    expect(ob.alt).toBeUndefined();
    expect(Object.keys(p)).toEqual(['greeting', 'config']);
  });
});

describe('checkoutOfferFor', () => {
  it('Kanzlei/Praxis nur für die passenden Branchen, sonst nach Wunsch oder Kanal', () => {
    const h = (parseHandoffFragment(encode(VALID)) as { ok: true; handoff: never }).handoff as Parameters<typeof checkoutOfferFor>[0];
    expect(checkoutOfferFor(h)).toBe('professional');
    expect(checkoutOfferFor({ ...h, offer_id: 'kanzlei_praxis' })).toBe('professional');
    expect(checkoutOfferFor({ ...h, offer_id: null, channel: 'web' })).toBe('starter');
    expect(checkoutOfferFor({ ...h, branch: 'medical_practice', offer_id: 'starter' })).toBe('kanzlei_praxis');
  });
});

describe('voiceOnboardingHandoffEnabled', () => {
  it('nur exakt "true" schaltet frei (Default aus)', async () => {
    const { voiceOnboardingHandoffEnabled } = await import('../../src/config/voice-onboarding');
    expect(voiceOnboardingHandoffEnabled(undefined)).toBe(false);
    expect(voiceOnboardingHandoffEnabled('1')).toBe(false);
    expect(voiceOnboardingHandoffEnabled(' TRUE ')).toBe(true);
  });
});
