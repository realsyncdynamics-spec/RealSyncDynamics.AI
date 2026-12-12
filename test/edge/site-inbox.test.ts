// @vitest-environment node
/**
 * P1-01: Edge Function `site-inbox` (Anfragen-Inbox für SYNC Pages).
 *
 * handler.ts läuft gegen ein In-Memory-Repo und einen injizierten
 * Turnstile-Prüfer; kein Deno, kein Netz, keine DB.
 *
 * Geprüft
 *   S1  Gültige Anfrage (JSON) → 201, Mandant/Projekt aus resolve, Antwort ohne IDs
 *   S2  tenant_id / website_project_id im Body werden ignoriert
 *   S3  Unbekannte / nicht aufgelöste site_ref → 404, nichts geschrieben
 *   S4  Ohne Turnstile-Secret → 503 vor jeder Arbeit
 *   S5  Turnstile fehlt → 400; Turnstile ungültig → 403; beides ohne resolve
 *   S6  Honeypot → 400 ohne resolve
 *   S7  Einwilligung: Pflicht nur, wenn der Blueprint Einwilligungstext führt;
 *       Text wird als Nachweis gespeichert
 *   S8  Nur deklarierte Felder; Pflichtfelder, E-Mail-Format
 *   S9  Formular nicht im veröffentlichten Blueprint → 404
 *   S10 Größenlimit 413, Content-Type 415, GET 405, OPTIONS CORS
 *   S11 Rate-Limits: Isolate → 429 vor Turnstile; DB je Binding → 429
 *   S12 Idempotenz über nonce → 200 duplicate
 *   S13 form-urlencoded → 303 auf DB-URL (kein offener Redirect, nur erwartete Domains)
 *   S14 Turnstile-Verifier: ohne Secret / Netzfehler fail-closed
 *   S15 Dateien bleiben vitest-importierbar; Mail-TODO ohne Implementierung
 *   S16 Turnstile-Hostname passt nicht zur deployment_url → 403, nichts geschrieben
 *   S17 Turnstile-Action fehlt/falsch → 403, nichts geschrieben
 *   S18 Annahme ausschließlich über die atomare RPC submit_site_inquiry
 *   S19 Teillimit je IP-Hash und Binding; IP nur gesalzen gehasht, ohne Salz gar nicht
 *   S20 Reservierte Hüllfeldnamen werden nie als Inhaltsfeld gelesen
 *   S21 P1-03: verifizierte Kundendomain → Turnstile akzeptiert, Redirect dorthin;
 *       unverifizierte/fremde Domain → 403; Lesefehler → nur *.pages.dev
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  handleSiteInbox,
  RATE_LIMIT_PER_HOUR_PER_IP,
  RATE_LIMIT_PER_HOUR_PER_SITE,
  type HandlerDeps,
} from '../../supabase/functions/site-inbox/handler';
import { mapSubmitRow, type NewInquiry, type ResolvedSite, type SiteInboxRepo } from '../../supabase/functions/site-inbox/repo';
import {
  formSpecFromBlueprint,
  hashClientIp,
  parseBody,
  RESERVED_FIELD_NAMES,
  returnUrl,
  validateFields,
} from '../../supabase/functions/site-inbox/logic';
import {
  checkTurnstileBinding,
  createTurnstileVerifier,
  expectedTurnstileHostnames,
  SITE_INBOX_TURNSTILE_ACTION,
} from '../../supabase/functions/site-inbox/turnstile';
import { INBOX_RESERVED_FIELD_NAMES, INBOX_TURNSTILE_ACTION } from '../../packages/siteos-core/src/index';
import { resetAnonRateLimits } from '../../supabase/functions/_shared/anonRateLimit';

const SITE_REF = 'AbCdEfGhIjKlMnOpQrStUvWx';
const OTHER_REF = 'ZyXwVuTsRqPoNmLkJiHgFeDc';
const TENANT = '11111111-1111-4111-8111-111111111111';
const PROJECT = '33333333-3333-4333-8333-333333333333';
const BINDING = '44444444-4444-4444-8444-444444444444';
const CONSENT = 'Ich stimme der Verarbeitung meiner Angaben zu.';
const DEPLOYMENT_URL = 'https://a1b2c3d4.kunde-site.pages.dev/';
const SITE_HOST = 'a1b2c3d4.kunde-site.pages.dev';
const SALT = 'salz-nur-fuer-tests';

const BLUEPRINT = {
  pages: [
    {
      path: '/',
      blocks: [
        { id: 'site--hero--0', kind: 'hero', content: {} },
        { id: 'site--contact-form--1', kind: 'contact-form', content: { fields: ['name', 'email', 'message'], consentText: CONSENT } },
        { id: 'site--booking--2', kind: 'booking', content: { fields: ['name', 'email', 'phone', 'slot'] } },
      ],
    },
  ],
};

type StoredRow = NewInquiry & { id: string; tenant_id: string; website_project_id: string };

interface Store {
  sites: Map<string, ResolvedSite>;
  /** Verifizierte Kundendomains je Projekt (Nachbildung site_verified_custom_domains). */
  verified?: Map<string, string[]>;
  verifiedError?: boolean;
  blueprint: unknown;
  rows: StoredRow[];
  calls: string[];
  recent?: number;
}

function newStore(): Store {
  const s: Store = { sites: new Map(), blueprint: BLUEPRINT, rows: [], calls: [] };
  s.sites.set(SITE_REF, { binding_id: BINDING, tenant_id: TENANT, website_project_id: PROJECT, deployment_url: DEPLOYMENT_URL });
  return s;
}

let seq = 0;
function memRepo(s: Store): SiteInboxRepo {
  return {
    async resolveSite(ref) { s.calls.push('resolve'); return s.sites.get(ref) ?? null; },
    async verifiedDomains(projectId) {
      s.calls.push(`verified:${projectId}`);
      if (s.verifiedError) throw new Error('db down');
      return s.verified?.get(projectId) ?? [];
    },
    async loadPublishedBlueprint(tenantId, projectId) {
      s.calls.push(`blueprint:${tenantId}:${projectId}`);
      return s.blueprint;
    },
    // Nachbildung von public.submit_site_inquiry: Mandant/Projekt aus dem
    // Binding, Idempotenz, Limits je Binding und je IP-Hash, dann INSERT.
    async submitInquiry(i) {
      s.calls.push('submit');
      const site = [...s.sites.values()].find((x) => x.binding_id === i.binding_id);
      if (!site) return { status: 'not_found' };
      const dup = i.nonce ? s.rows.find((r) => r.binding_id === i.binding_id && r.nonce === i.nonce) : undefined;
      if (dup) return { status: 'duplicate', id: dup.id };
      const forBinding = s.rows.filter((r) => r.binding_id === i.binding_id);
      if ((s.recent ?? forBinding.length) >= RATE_LIMIT_PER_HOUR_PER_SITE) return { status: 'rate_limited', scope: 'binding' };
      if (i.ip_hash && forBinding.filter((r) => r.ip_hash === i.ip_hash).length >= RATE_LIMIT_PER_HOUR_PER_IP) {
        return { status: 'rate_limited', scope: 'ip' };
      }
      const id = `aaaaaaaa-0000-4000-8000-${String(++seq).padStart(12, '0')}`;
      s.rows.push({ ...i, id, tenant_id: site.tenant_id, website_project_id: site.website_project_id });
      return { status: 'created', id };
    },
  };
}

function deps(s: Store, over: Partial<HandlerDeps> = {}): HandlerDeps {
  return {
    repo: memRepo(s),
    turnstileSecret: 'secret-test',
    verifyTurnstile: async (token) => {
      s.calls.push('turnstile');
      return { success: token === 'ok-token', errorCodes: [], hostname: SITE_HOST, action: SITE_INBOX_TURNSTILE_ACTION };
    },
    ipHashSalt: SALT,
    anonLimit: () => ({ allowed: true }),
    now: () => new Date('2026-12-07T10:00:00Z'),
    ...over,
  };
}

function validBody(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    site_ref: SITE_REF,
    form_ref: 'site--contact-form--1',
    nonce: 'n0nce-abcdefghijklmnop',
    'cf-turnstile-response': 'ok-token',
    name: 'Erika Muster',
    email: 'erika@example.de',
    message: 'Ich hätte gern ein Angebot.',
    consent: true,
    company_website: '',
    ...over,
  };
}

function post(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request('https://fn.example/site-inbox', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.7', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

beforeEach(() => resetAnonRateLimits());

describe('site-inbox handler', () => {
  it('S1 nimmt eine gültige Anfrage an; Mandant/Projekt kommen aus resolve', async () => {
    const s = newStore();
    const res = await handleSiteInbox(post(validBody()), deps(s));
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json).toMatchObject({ ok: true, status: 'received' });
    expect(JSON.stringify(json)).not.toContain(TENANT);
    expect(JSON.stringify(json)).not.toContain(PROJECT);
    expect(s.rows).toHaveLength(1);
    const row = s.rows[0];
    expect(row).toMatchObject({
      tenant_id: TENANT, website_project_id: PROJECT, binding_id: BINDING,
      form_ref: 'site--contact-form--1', form_kind: 'contact-form',
      contact_name: 'Erika Muster', contact_email: 'erika@example.de',
      message: 'Ich hätte gern ein Angebot.', turnstile_verified: true,
    });
    expect(s.calls).toContain(`blueprint:${TENANT}:${PROJECT}`);
  });

  it('S2 ignoriert tenant_id / website_project_id aus dem Body', async () => {
    const s = newStore();
    const res = await handleSiteInbox(post(validBody({
      tenant_id: '99999999-9999-4999-8999-999999999999',
      website_project_id: '88888888-8888-4888-8888-888888888888',
      binding_id: 'evil',
    })), deps(s));
    expect(res.status).toBe(201);
    expect(s.rows[0].tenant_id).toBe(TENANT);
    expect(s.rows[0].website_project_id).toBe(PROJECT);
    expect(s.rows[0].binding_id).toBe(BINDING);
    expect(s.rows[0].extra_fields).toEqual({});
  });

  it('S3 unbekannte site_ref → 404, nichts geschrieben', async () => {
    const s = newStore();
    const res = await handleSiteInbox(post(validBody({ site_ref: OTHER_REF })), deps(s));
    expect(res.status).toBe(404);
    expect(s.rows).toHaveLength(0);
    const bad = await handleSiteInbox(post(validBody({ site_ref: 'kurz' })), deps(s));
    expect(bad.status).toBe(400);
  });

  it('S4 ohne Turnstile-Secret → 503 vor jeder Arbeit', async () => {
    const s = newStore();
    const res = await handleSiteInbox(post(validBody()), deps(s, { turnstileSecret: '' }));
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe('NOT_CONFIGURED');
    expect(s.calls).toEqual([]);
  });

  it('S5 fehlender oder ungültiger Turnstile-Token → abgelehnt, ohne resolve', async () => {
    const s = newStore();
    const missing = await handleSiteInbox(post(validBody({ 'cf-turnstile-response': '' })), deps(s));
    expect(missing.status).toBe(400);
    expect((await missing.json()).error.code).toBe('TURNSTILE_REQUIRED');
    const wrong = await handleSiteInbox(post(validBody({ 'cf-turnstile-response': 'bad' })), deps(s));
    expect(wrong.status).toBe(403);
    expect(s.calls).not.toContain('resolve');
    expect(s.rows).toHaveLength(0);
  });

  it('S6 Honeypot → 400 ohne Turnstile und resolve', async () => {
    const s = newStore();
    const res = await handleSiteInbox(post(validBody({ company_website: 'https://spam.example' })), deps(s));
    expect(res.status).toBe(400);
    expect(s.calls).toEqual([]);
  });

  it('S7 Einwilligung Pflicht laut Blueprint; Text als Nachweis gespeichert', async () => {
    const s = newStore();
    const noConsent = await handleSiteInbox(post(validBody({ consent: false })), deps(s));
    expect(noConsent.status).toBe(400);
    expect((await noConsent.json()).error.message).toBe('consent required');
    expect(s.rows).toHaveLength(0);

    const ok = await handleSiteInbox(post(validBody()), deps(s));
    expect(ok.status).toBe(201);
    expect(s.rows[0].consent_text).toBe(CONSENT);
    expect(s.rows[0].consent_at).toBe('2026-12-07T10:00:00.000Z');

    // Terminformular ohne Einwilligungstext: keine Einwilligung nötig/gespeichert.
    const booking = await handleSiteInbox(post({
      site_ref: SITE_REF, form_ref: 'site--booking--2', 'cf-turnstile-response': 'ok-token',
      name: 'Max', email: 'max@example.de', phone: '+49 30 123456', slot: '2026-12-10T09:00',
    }), deps(s));
    expect(booking.status).toBe(201);
    const last = s.rows[s.rows.length - 1];
    expect(last).toMatchObject({ form_kind: 'booking', consent_at: null, consent_text: null, preferred_slot: '2026-12-10T09:00' });
  });

  it('S8 nur deklarierte Felder, Pflichtfelder und E-Mail-Format', async () => {
    const s = newStore();
    const res = await handleSiteInbox(post(validBody({ phone: '+49 1', notes: 'x' })), deps(s));
    expect(res.status).toBe(201);
    expect(s.rows[0].contact_phone).toBeNull();
    expect(s.rows[0].extra_fields).toEqual({});

    const missing = await handleSiteInbox(post(validBody({ message: '  ', nonce: 'n0nce-zzzzzzzzzzzzzzzz' })), deps(s));
    expect(missing.status).toBe(400);
    const badMail = await handleSiteInbox(post(validBody({ email: 'kein-mail', nonce: 'n0nce-yyyyyyyyyyyyyyyy' })), deps(s));
    expect(badMail.status).toBe(400);
    expect(s.rows).toHaveLength(1);
  });

  it('S9 Formular nicht im veröffentlichten Blueprint → 404', async () => {
    const s = newStore();
    const res = await handleSiteInbox(post(validBody({ form_ref: 'site--hero--0' })), deps(s));
    expect(res.status).toBe(404);
    s.blueprint = null;
    const none = await handleSiteInbox(post(validBody()), deps(s));
    expect(none.status).toBe(404);
    expect(s.rows).toHaveLength(0);
  });

  it('S10 Größe, Content-Type, Methode, CORS', async () => {
    const s = newStore();
    const big = await handleSiteInbox(post(validBody({ message: 'x'.repeat(17 * 1024) })), deps(s));
    expect(big.status).toBe(413);
    const text = await handleSiteInbox(post('hallo', { 'content-type': 'text/plain' }), deps(s));
    expect(text.status).toBe(415);
    const get = await handleSiteInbox(new Request('https://fn.example/site-inbox'), deps(s));
    expect(get.status).toBe(405);
    const opt = await handleSiteInbox(new Request('https://fn.example/site-inbox', { method: 'OPTIONS' }), deps(s));
    expect(opt.headers.get('Access-Control-Allow-Methods')).toBe('POST, OPTIONS');
    expect(s.rows).toHaveLength(0);
  });

  it('S11 Rate-Limits: Isolate vor Turnstile, DB je Binding', async () => {
    const s = newStore();
    const iso = await handleSiteInbox(post(validBody()), deps(s, { anonLimit: () => ({ allowed: false }) }));
    expect(iso.status).toBe(429);
    expect(s.calls).toEqual([]);

    s.recent = RATE_LIMIT_PER_HOUR_PER_SITE;
    const db = await handleSiteInbox(post(validBody()), deps(s));
    expect(db.status).toBe(429);
    expect(s.rows).toHaveLength(0);
  });

  it('S12 Doppel-Submit mit gleicher nonce → 200 duplicate', async () => {
    const s = newStore();
    expect((await handleSiteInbox(post(validBody()), deps(s))).status).toBe(201);
    const again = await handleSiteInbox(post(validBody()), deps(s));
    expect(again.status).toBe(200);
    expect((await again.json()).status).toBe('duplicate');
    expect(s.rows).toHaveLength(1);
  });

  it('S13 form-urlencoded → 303 auf die URL aus der DB, nicht auf Referer', async () => {
    const s = newStore();
    const form = new URLSearchParams({
      site_ref: SITE_REF, form_ref: 'site--contact-form--1', 'cf-turnstile-response': 'ok-token',
      name: 'Erika', email: 'erika@example.de', message: 'Hallo dort', consent: 'on',
    });
    const res = await handleSiteInbox(post(form.toString(), {
      'content-type': 'application/x-www-form-urlencoded',
      referer: 'https://evil.example/',
    }), deps(s));
    expect(res.status).toBe(303);
    expect(res.headers.get('Location')).toBe(`${DEPLOYMENT_URL}?anfrage=eingegangen`);
    expect(s.rows).toHaveLength(1);

    const fail = await handleSiteInbox(post(new URLSearchParams({ ...Object.fromEntries(form), consent: '' }).toString(), {
      'content-type': 'application/x-www-form-urlencoded',
    }), deps(s));
    expect(fail.status).toBe(303);
    expect(fail.headers.get('Location')).toBe(`${DEPLOYMENT_URL}?anfrage=fehler`);
    expect(returnUrl('http://unsicher.example/', 'eingegangen')).toBeNull();
    expect(returnUrl(null, 'fehler')).toBeNull();
    // deployment_url ist für Mandantenmitglieder beschreibbar → nur erwartete Domains.
    expect(returnUrl('https://evil.example/', 'eingegangen')).toBeNull();
    expect(returnUrl('https://pages.dev.evil.example/', 'eingegangen')).toBeNull();
    expect(returnUrl('https://user:pw@x.pages.dev/', 'eingegangen')).toBeNull();
    expect(returnUrl('https://x.pages.dev:8443/', 'eingegangen')).toBeNull();
  });

  it('S13b unerwartete deployment_url → kein Redirect, JSON-Antwort', async () => {
    const s = newStore();
    s.sites.set(SITE_REF, { binding_id: BINDING, tenant_id: TENANT, website_project_id: PROJECT, deployment_url: 'https://evil.example/' });
    const form = new URLSearchParams({
      site_ref: SITE_REF, form_ref: 'site--contact-form--1', 'cf-turnstile-response': 'ok-token',
      name: 'Erika', email: 'erika@example.de', message: 'Hallo dort', consent: 'on',
    });
    const res = await handleSiteInbox(post(form.toString(), { 'content-type': 'application/x-www-form-urlencoded' }), deps(s, {
      verifyTurnstile: async () => ({ success: true, errorCodes: [], hostname: 'evil.example', action: SITE_INBOX_TURNSTILE_ACTION }),
    }));
    expect(res.status).toBe(201);
    expect(res.headers.get('Location')).toBeNull();
  });

  it('S16 Turnstile-Hostname passt nicht zur Seite → 403, nichts geschrieben', async () => {
    const s = newStore();
    const res = await handleSiteInbox(post(validBody()), deps(s, {
      verifyTurnstile: async () => ({ success: true, errorCodes: [], hostname: 'fremde-seite.pages.dev', action: SITE_INBOX_TURNSTILE_ACTION }),
    }));
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe('TURNSTILE_FAILED');
    const noHost = await handleSiteInbox(post(validBody()), deps(s, {
      verifyTurnstile: async () => ({ success: true, errorCodes: [], hostname: null, action: SITE_INBOX_TURNSTILE_ACTION }),
    }));
    expect(noHost.status).toBe(403);
    // Seite ohne deployment_url: kein erwarteter Hostname → fail-closed.
    s.sites.set(SITE_REF, { binding_id: BINDING, tenant_id: TENANT, website_project_id: PROJECT, deployment_url: null });
    const noUrl = await handleSiteInbox(post(validBody()), deps(s));
    expect(noUrl.status).toBe(403);
    expect(s.rows).toHaveLength(0);
    expect(s.calls).not.toContain('submit');
  });

  it('S16b Produktions-Alias desselben Pages-Projekts wird akzeptiert', async () => {
    const s = newStore();
    const res = await handleSiteInbox(post(validBody()), deps(s, {
      verifyTurnstile: async () => ({ success: true, errorCodes: [], hostname: 'kunde-site.pages.dev', action: SITE_INBOX_TURNSTILE_ACTION }),
    }));
    expect(res.status).toBe(201);
    expect(expectedTurnstileHostnames(DEPLOYMENT_URL)).toEqual([SITE_HOST, 'kunde-site.pages.dev']);
    expect(expectedTurnstileHostnames('https://kunde.example.de/')).toEqual(['kunde.example.de']);
    expect(expectedTurnstileHostnames('http://a.b.pages.dev/')).toEqual([]);
    expect(expectedTurnstileHostnames(null)).toEqual([]);
  });

  it('S17 Turnstile-Action fehlt oder falsch → 403, nichts geschrieben', async () => {
    const s = newStore();
    for (const action of [null, 'audit_copilot', 'SITE-INBOX']) {
      const res = await handleSiteInbox(post(validBody()), deps(s, {
        verifyTurnstile: async () => ({ success: true, errorCodes: [], hostname: SITE_HOST, action }),
      }));
      expect(res.status, String(action)).toBe(403);
    }
    expect(s.rows).toHaveLength(0);
    expect(INBOX_TURNSTILE_ACTION).toBe(SITE_INBOX_TURNSTILE_ACTION);
    expect(checkTurnstileBinding({ success: true, errorCodes: [], hostname: SITE_HOST, action: 'x' }, DEPLOYMENT_URL))
      .toEqual({ ok: false, reason: 'action' });
  });

  it('S18 Annahme ausschließlich über die atomare RPC submit_site_inquiry', async () => {
    const s = newStore();
    await handleSiteInbox(post(validBody()), deps(s));
    expect(s.calls.filter((c) => c === 'submit')).toHaveLength(1);
    const repo = readFileSync(resolve('supabase/functions/site-inbox/repo.ts'), 'utf8');
    expect(repo).toContain("admin.rpc('submit_site_inquiry'");
    expect(repo).not.toMatch(/from\('site_inquiries'\)/);
    // RPC-Ergebnisse: Unbekanntes → error (fail-closed).
    expect(mapSubmitRow({ outcome: 'created', inquiry_id: 'x' })).toEqual({ status: 'created', id: 'x' });
    expect(mapSubmitRow({ outcome: 'rate_limited_ip' })).toEqual({ status: 'rate_limited', scope: 'ip' });
    expect(mapSubmitRow({ outcome: 'created' })).toEqual({ status: 'error', message: 'missing id' });
    expect(mapSubmitRow(null).status).toBe('error');
    // Binding zwischen Auflösung und Annahme abgeschaltet → 404.
    const gone = newStore();
    const handler = deps(gone);
    handler.repo = { ...handler.repo, submitInquiry: async () => ({ status: 'not_found' as const }) };
    const res = await handleSiteInbox(post(validBody()), handler);
    expect(res.status).toBe(404);
  });

  it('S19 Teillimit je IP-Hash und Binding; IP nie im Klartext', async () => {
    const s = newStore();
    for (let n = 0; n < RATE_LIMIT_PER_HOUR_PER_IP; n++) {
      const res = await handleSiteInbox(post(validBody({ nonce: `n0nce-ip-${String(n).padStart(10, '0')}` })), deps(s));
      expect(res.status).toBe(201);
    }
    const blocked = await handleSiteInbox(post(validBody({ nonce: 'n0nce-ip-blockiert-xx' })), deps(s));
    expect(blocked.status).toBe(429);
    // Andere IP auf demselben Binding kommt durch.
    const other = await handleSiteInbox(post(validBody({ nonce: 'n0nce-ip-andere-ip-xx' }), { 'cf-connecting-ip': '198.51.100.9' }), deps(s));
    expect(other.status).toBe(201);

    const expected = await hashClientIp('203.0.113.7', SALT);
    expect(expected).toMatch(/^[0-9a-f]{64}$/);
    expect(s.rows[0].ip_hash).toBe(expected);
    expect(JSON.stringify(s.rows)).not.toContain('203.0.113.7');
    expect(await hashClientIp('203.0.113.7', 'anderes-salz')).not.toBe(expected);

    // Ohne Salz: kein Hash, kein Klartext.
    const t = newStore();
    await handleSiteInbox(post(validBody()), deps(t, { ipHashSalt: '' }));
    expect(t.rows[0].ip_hash).toBeNull();
    expect(await hashClientIp('unknown', SALT)).toBeNull();
  });

  it('S20 reservierte Hüllfeldnamen werden nie als Inhaltsfeld gelesen', async () => {
    const s = newStore();
    s.blueprint = {
      pages: [{ path: '/', blocks: [{ id: 'f1', kind: 'contact-form', content: {
        fields: ['name', 'site_ref', 'form_ref', 'nonce', 'consent', 'company_website', 'cf-turnstile-response', 'tenant_id', 'Nonce'],
      } }] }],
    };
    const spec = formSpecFromBlueprint(s.blueprint, 'f1');
    expect(spec?.fields).toEqual(['name']);
    const res = await handleSiteInbox(post(validBody({ form_ref: 'f1' })), deps(s));
    expect(res.status).toBe(201);
    expect(s.rows[0].extra_fields).toEqual({});
    expect([...RESERVED_FIELD_NAMES].sort()).toEqual([...INBOX_RESERVED_FIELD_NAMES].sort());
  });
});

describe('site-inbox P1-03: Kundendomains', () => {
  const CUSTOM = 'www.kunde-beispiel.de';
  const solvedOn = (hostname: string | null) => async () =>
    ({ success: true, errorCodes: [], hostname, action: SITE_INBOX_TURNSTILE_ACTION });
  const formBody = () => new URLSearchParams({
    site_ref: SITE_REF, form_ref: 'site--contact-form--1', 'cf-turnstile-response': 'ok-token',
    name: 'Erika', email: 'erika@example.de', message: 'Hallo dort', consent: 'on',
  }).toString();

  it('S21a verifizierte Kundendomain: Turnstile akzeptiert, Projekt-ID aus resolve', async () => {
    const s = newStore();
    s.verified = new Map([[PROJECT, [CUSTOM]]]);
    const res = await handleSiteInbox(post(validBody()), deps(s, { verifyTurnstile: solvedOn('WWW.Kunde-Beispiel.de') }));
    expect(res.status).toBe(201);
    expect(s.calls).toContain(`verified:${PROJECT}`);
    expect(s.rows).toHaveLength(1);
  });

  it('S21b unverifizierte Domain (nicht in der Liste) → 403, nichts geschrieben', async () => {
    const s = newStore();
    s.verified = new Map([[PROJECT, []]]);
    const res = await handleSiteInbox(post(validBody()), deps(s, { verifyTurnstile: solvedOn(CUSTOM) }));
    expect(res.status).toBe(403);
    expect(s.rows).toHaveLength(0);
    expect(s.calls).not.toContain('submit');
  });

  it('S21c verifizierte Domain eines FREMDEN Projekts → 403', async () => {
    const s = newStore();
    s.verified = new Map([['99999999-9999-4999-8999-999999999999', [CUSTOM]]]);
    const res = await handleSiteInbox(post(validBody()), deps(s, { verifyTurnstile: solvedOn(CUSTOM) }));
    expect(res.status).toBe(403);
    expect(s.rows).toHaveLength(0);
  });

  it('S21d Lesefehler der Domainliste → fail-closed: nur *.pages.dev gilt', async () => {
    const s = newStore();
    s.verified = new Map([[PROJECT, [CUSTOM]]]);
    s.verifiedError = true;
    const custom = await handleSiteInbox(post(validBody()), deps(s, { verifyTurnstile: solvedOn(CUSTOM) }));
    expect(custom.status).toBe(403);
    const pages = await handleSiteInbox(post(validBody({ nonce: 'n0nce-pages-dev-xxxxxx' })), deps(s));
    expect(pages.status).toBe(201);
  });

  it('S21e ohne deployment_url zählen auch verifizierte Domains nicht', async () => {
    const s = newStore();
    s.verified = new Map([[PROJECT, [CUSTOM]]]);
    s.sites.set(SITE_REF, { binding_id: BINDING, tenant_id: TENANT, website_project_id: PROJECT, deployment_url: null });
    const res = await handleSiteInbox(post(validBody()), deps(s, { verifyTurnstile: solvedOn(CUSTOM) }));
    expect(res.status).toBe(403);
    expect(expectedTurnstileHostnames(null, [CUSTOM])).toEqual([]);
  });

  it('S21f Redirect ohne Skript: auf die verifizierte Kundendomain, sonst *.pages.dev', async () => {
    const s = newStore();
    s.verified = new Map([[PROJECT, [CUSTOM]]]);
    const res = await handleSiteInbox(post(formBody(), {
      'content-type': 'application/x-www-form-urlencoded',
      referer: 'https://evil.example/',
    }), deps(s, { verifyTurnstile: solvedOn(CUSTOM) }));
    expect(res.status).toBe(303);
    expect(res.headers.get('Location')).toBe(`https://${CUSTOM}/?anfrage=eingegangen`);

    // Auf *.pages.dev gelöst → Rücksprung bleibt auf der deployment_url.
    const t = newStore();
    t.verified = new Map([[PROJECT, [CUSTOM]]]);
    const pages = await handleSiteInbox(post(formBody(), { 'content-type': 'application/x-www-form-urlencoded' }), deps(t));
    expect(pages.headers.get('Location')).toBe(`${DEPLOYMENT_URL}?anfrage=eingegangen`);
  });

  it('S21g returnUrl: nur verifizierte Hosts, nie Fremd- oder Sonderhosts', () => {
    const v = [CUSTOM];
    expect(returnUrl(DEPLOYMENT_URL, 'fehler', { host: CUSTOM, verifiedDomains: v })).toBe(`https://${CUSTOM}/?anfrage=fehler`);
    expect(returnUrl(DEPLOYMENT_URL, 'fehler', { host: 'evil.example', verifiedDomains: v })).toBe(`${DEPLOYMENT_URL}?anfrage=fehler`);
    expect(returnUrl(DEPLOYMENT_URL, 'fehler', { host: 'evil.example', verifiedDomains: [] })).toBe(`${DEPLOYMENT_URL}?anfrage=fehler`);
    expect(returnUrl(DEPLOYMENT_URL, 'fehler', { host: 'evil.example/x', verifiedDomains: ['evil.example/x'] })).toBe(`${DEPLOYMENT_URL}?anfrage=fehler`);
    expect(returnUrl(DEPLOYMENT_URL, 'fehler', { host: 'a@evil.example', verifiedDomains: ['a@evil.example'] })).toBe(`${DEPLOYMENT_URL}?anfrage=fehler`);
    // Kundendomain hebt die Prüfung der deployment_url nicht auf.
    expect(returnUrl('https://evil.example/', 'fehler', { host: CUSTOM, verifiedDomains: v })).toBeNull();
  });

  it('S21h Hostnamensliste: bereinigt, ohne Duplikate, ungültige Einträge fallen weg', () => {
    expect(expectedTurnstileHostnames(DEPLOYMENT_URL, [CUSTOM, 'WWW.KUNDE-BEISPIEL.DE', '*.evil.example', 'evil.example:443', '', 'x']))
      .toEqual([SITE_HOST, 'kunde-site.pages.dev', CUSTOM]);
    expect(checkTurnstileBinding({ success: true, errorCodes: [], hostname: CUSTOM, action: SITE_INBOX_TURNSTILE_ACTION }, DEPLOYMENT_URL))
      .toEqual({ ok: false, reason: 'hostname' });
    expect(checkTurnstileBinding({ success: true, errorCodes: [], hostname: CUSTOM, action: SITE_INBOX_TURNSTILE_ACTION }, DEPLOYMENT_URL, [CUSTOM]))
      .toEqual({ ok: true });
    const repo = readFileSync(resolve('supabase/functions/site-inbox/repo.ts'), 'utf8');
    expect(repo).toContain("admin.rpc('site_verified_custom_domains'");
  });
});

describe('site-inbox logic', () => {
  it('formSpecFromBlueprint liest Felder und Einwilligung nur aus Formular-Blöcken', () => {
    expect(formSpecFromBlueprint(BLUEPRINT, 'site--contact-form--1')).toEqual({
      formRef: 'site--contact-form--1', kind: 'contact-form', fields: ['name', 'email', 'message'], consentText: CONSENT,
    });
    expect(formSpecFromBlueprint(BLUEPRINT, 'site--booking--2')?.consentText).toBeNull();
    expect(formSpecFromBlueprint(BLUEPRINT, 'site--hero--0')).toBeNull();
    expect(formSpecFromBlueprint(BLUEPRINT, 'fehlt')).toBeNull();
    expect(formSpecFromBlueprint(BLUEPRINT, '<script>')).toBeNull();
    expect(formSpecFromBlueprint(null, 'site--booking--2')).toBeNull();
  });

  it('parseBody verwirft verschachtelte Werte', () => {
    const r = parseBody('application/json', JSON.stringify({ a: 'x', b: { c: 1 }, d: [1], e: true }));
    expect(r.ok && r.raw).toEqual({ a: 'x', e: true });
  });

  it('validateFields kappt Freitext und übernimmt Zusatzfelder nur, wenn deklariert', () => {
    const spec = { formRef: 'f', kind: 'contact-form' as const, fields: ['name', 'firma'], consentText: null };
    const r = validateFields(spec, { name: 'n'.repeat(500), firma: 'ACME', fremd: 'x' });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.fields.contact_name?.length).toBe(200);
      expect(r.fields.extra_fields).toEqual({ firma: 'ACME' });
    }
  });
});

describe('site-inbox Turnstile-Verifier', () => {
  it('S14 ohne Secret, bei Netzfehler oder HTTP-Fehler fail-closed', async () => {
    let called = false;
    const noSecret = createTurnstileVerifier('', async () => { called = true; return new Response('{}'); });
    expect((await noSecret('t', '1.2.3.4', null)).success).toBe(false);
    expect(called).toBe(false);

    const netErr = createTurnstileVerifier('s', async () => { throw new Error('offline'); });
    expect((await netErr('t', '1.2.3.4', null)).success).toBe(false);

    const http = createTurnstileVerifier('s', async () => new Response('x', { status: 500 }));
    expect((await http('t', '1.2.3.4', null)).success).toBe(false);

    let sent = '';
    const ok = createTurnstileVerifier('s', async (_url, init) => {
      sent = String(init.body);
      return new Response(JSON.stringify({ success: true, hostname: 'kunde.example.de', action: 'site-inbox' }));
    });
    const res = await ok('tok', '1.2.3.4', 'nonce-1');
    expect(res.success).toBe(true);
    expect(res.action).toBe('site-inbox');
    expect(res.hostname).toBe('kunde.example.de');
    expect(sent).toContain('secret=s');
    expect(sent).toContain('response=tok');
    expect(sent).toContain('idempotency_key=nonce-1');
  });
});

describe('site-inbox Struktur', () => {
  const dir = resolve('supabase/functions/site-inbox');

  it('S15 handler/logic/repo ohne Deno/jsr; Mail nur als Schnittstelle', () => {
    for (const f of ['handler.ts', 'logic.ts', 'repo.ts', 'turnstile.ts', 'notify.ts']) {
      const src = readFileSync(resolve(dir, f), 'utf8');
      expect(src, f).not.toMatch(/from 'jsr:|Deno\./);
    }
    const notify = readFileSync(resolve(dir, 'notify.ts'), 'utf8');
    expect(notify).toContain('wartet auf Owner-Entscheidung Mailweg');
    expect(notify).not.toMatch(/fetch\(|resend|smtp|sendgrid/i);
    const index = readFileSync(resolve(dir, 'index.ts'), 'utf8');
    expect(index).toContain("Deno.env.get('TURNSTILE_SECRET_KEY')");
    expect(index).not.toMatch(/notifier:\s*[a-z]/);
    const config = readFileSync(resolve('supabase/config.toml'), 'utf8');
    expect(config).toMatch(/\[functions\.site-inbox\]\nverify_jwt = false/);
  });

  it('Migration: RLS je Mandant, kein anon-Zugriff, Löschfrist, nichts Destruktives', () => {
    const sql = readFileSync(resolve('supabase/migrations/20261207150500_site_inbox.sql'), 'utf8');
    expect(sql).toContain('ALTER TABLE public.site_inquiries ENABLE ROW LEVEL SECURITY');
    expect(sql).toMatch(/ON public\.site_inquiries FOR SELECT TO authenticated\s+USING \(public\.is_tenant_member\(tenant_id\)\)/);
    expect(sql).toContain('REVOKE ALL ON public.site_inquiries FROM PUBLIC, anon, authenticated;');
    expect(sql).not.toMatch(/GRANT [^;]*ON public\.site_inquiries TO [^;]*anon/);
    expect(sql).not.toMatch(/GRANT (INSERT|UPDATE)[^;]*ON public\.site_inquiries TO authenticated/);
    expect(sql).toContain('delete_after');
    expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.resolve_site_inbox(TEXT) TO service_role;');
    expect(sql).not.toMatch(/DROP TABLE|TRUNCATE|ALTER TABLE public\.(?!site_)/i);
    expect(sql).not.toMatch(/cron\.schedule/i);
  });

  it('Migration: Löschen einzelner Anfragen nur Owner/Admin', () => {
    const sql = readFileSync(resolve('supabase/migrations/20261207150500_site_inbox.sql'), 'utf8');
    expect(sql).toMatch(/ON public\.site_inquiries FOR DELETE TO authenticated\s+USING \(public\.is_tenant_owner_or_admin\(tenant_id\)\)/);
    expect(sql).not.toMatch(/FOR DELETE[^;]*is_tenant_member/);
    expect(sql).toContain('GRANT DELETE ON public.site_inquiries TO authenticated;');
    // Mitglieder lesen spaltenweise, ip_hash bleibt unsichtbar.
    const select = sql.match(/GRANT SELECT \(([^)]*)\) ON public\.site_inquiries TO authenticated;/);
    expect(select).not.toBeNull();
    expect(select![1]).not.toContain('ip_hash');
    expect(select![1]).toContain('delete_after');
    expect(sql).not.toMatch(/GRANT SELECT ON public\.site_inquiries TO authenticated/);
  });

  it('Migration: submit_site_inquiry atomar, SECURITY DEFINER, nur service_role', () => {
    const sql = readFileSync(resolve('supabase/migrations/20261207150500_site_inbox.sql'), 'utf8');
    const fn = sql.slice(sql.indexOf('CREATE OR REPLACE FUNCTION public.submit_site_inquiry('));
    const body = fn.slice(0, fn.indexOf('$$;') + 3);
    expect(body).toContain('SECURITY DEFINER');
    expect(body).toContain('SET search_path = public, pg_temp');
    expect(body).toContain('pg_advisory_xact_lock');
    expect(body).toMatch(/IF v_count >= 30 THEN/);
    expect(body).toMatch(/IF v_count >= 5 THEN/);
    expect(RATE_LIMIT_PER_HOUR_PER_SITE).toBe(30);
    expect(RATE_LIMIT_PER_HOUR_PER_IP).toBe(5);
    expect(body).toContain('INSERT INTO public.site_inquiries');
    // Mandant/Projekt aus dem Binding, nicht aus Parametern.
    expect(body).not.toMatch(/p_tenant_id|p_website_project_id/);
    expect(body).toMatch(/AND b\.enabled\s+AND p\.status = 'live'/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.submit_site_inquiry\([^)]*\)\s+FROM PUBLIC, anon, authenticated;/);
    const grants = [...sql.matchAll(/GRANT EXECUTE ON FUNCTION public\.submit_site_inquiry\([^)]*\)\s+TO ([a-z_, ]+);/g)].map((m) => m[1]);
    expect(grants).toEqual(['service_role']);
    expect(sql).toMatch(/ip_hash\s+TEXT CHECK \(ip_hash IS NULL OR ip_hash ~ '\^\[0-9a-f\]\{64\}\$'\)/);
  });

  it('Registry: Eintrag als preview mit existierenden Belegen', async () => {
    const { getImplementation } = await import('../../src/product/implementation-status');
    const item = getImplementation('sync-pages-inbox')!;
    expect(item.status).toBe('preview');
    expect(item.showOnRoadmap).toBe(false);
    for (const e of item.evidence) {
      expect(readFileSync(resolve(e.split('#')[0]), 'utf8').length, e).toBeGreaterThan(0);
    }
  });
});
