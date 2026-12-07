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
 *   S13 form-urlencoded → 303 auf DB-URL (kein offener Redirect)
 *   S14 Turnstile-Verifier: ohne Secret / Netzfehler fail-closed
 *   S15 Dateien bleiben vitest-importierbar; Mail-TODO ohne Implementierung
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { handleSiteInbox, RATE_LIMIT_PER_HOUR_PER_SITE, type HandlerDeps } from '../../supabase/functions/site-inbox/handler';
import type { NewInquiry, ResolvedSite, SiteInboxRepo } from '../../supabase/functions/site-inbox/repo';
import { formSpecFromBlueprint, parseBody, returnUrl, validateFields } from '../../supabase/functions/site-inbox/logic';
import { createTurnstileVerifier } from '../../supabase/functions/site-inbox/turnstile';
import { resetAnonRateLimits } from '../../supabase/functions/_shared/anonRateLimit';

const SITE_REF = 'AbCdEfGhIjKlMnOpQrStUvWx';
const OTHER_REF = 'ZyXwVuTsRqPoNmLkJiHgFeDc';
const TENANT = '11111111-1111-4111-8111-111111111111';
const PROJECT = '33333333-3333-4333-8333-333333333333';
const BINDING = '44444444-4444-4444-8444-444444444444';
const CONSENT = 'Ich stimme der Verarbeitung meiner Angaben zu.';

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

interface Store {
  sites: Map<string, ResolvedSite>;
  blueprint: unknown;
  rows: Array<NewInquiry & { id: string }>;
  calls: string[];
  recent?: number;
}

function newStore(): Store {
  const s: Store = { sites: new Map(), blueprint: BLUEPRINT, rows: [], calls: [] };
  s.sites.set(SITE_REF, { binding_id: BINDING, tenant_id: TENANT, website_project_id: PROJECT, deployment_url: 'https://kunde.example.de/' });
  return s;
}

let seq = 0;
function memRepo(s: Store): SiteInboxRepo {
  return {
    async resolveSite(ref) { s.calls.push('resolve'); return s.sites.get(ref) ?? null; },
    async loadPublishedBlueprint(tenantId, projectId) {
      s.calls.push(`blueprint:${tenantId}:${projectId}`);
      return s.blueprint;
    },
    async countRecent() { s.calls.push('count'); return s.recent ?? s.rows.length; },
    async insertInquiry(i) {
      s.calls.push('insert');
      const dup = i.nonce ? s.rows.find((r) => r.binding_id === i.binding_id && r.nonce === i.nonce) : undefined;
      if (dup) return { ok: false, reason: 'duplicate', id: dup.id };
      const id = `aaaaaaaa-0000-4000-8000-${String(++seq).padStart(12, '0')}`;
      s.rows.push({ ...i, id });
      return { ok: true, id };
    },
  };
}

function deps(s: Store, over: Partial<HandlerDeps> = {}): HandlerDeps {
  return {
    repo: memRepo(s),
    turnstileSecret: 'secret-test',
    verifyTurnstile: async (token) => {
      s.calls.push('turnstile');
      return { success: token === 'ok-token', errorCodes: [], hostname: 'kunde.example.de' };
    },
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
    expect(res.headers.get('Location')).toBe('https://kunde.example.de/?anfrage=eingegangen');
    expect(s.rows).toHaveLength(1);

    const fail = await handleSiteInbox(post(new URLSearchParams({ ...Object.fromEntries(form), consent: '' }).toString(), {
      'content-type': 'application/x-www-form-urlencoded',
    }), deps(s));
    expect(fail.status).toBe(303);
    expect(fail.headers.get('Location')).toBe('https://kunde.example.de/?anfrage=fehler');
    expect(returnUrl('http://unsicher.example/', 'eingegangen')).toBeNull();
    expect(returnUrl(null, 'fehler')).toBeNull();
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
      return new Response(JSON.stringify({ success: true, hostname: 'kunde.example.de' }));
    });
    const res = await ok('tok', '1.2.3.4', 'nonce-1');
    expect(res.success).toBe(true);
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
    const sql = readFileSync(resolve('supabase/migrations/20261207143000_site_inbox.sql'), 'utf8');
    expect(sql).toContain('ALTER TABLE public.site_inquiries ENABLE ROW LEVEL SECURITY');
    expect(sql).toMatch(/ON public\.site_inquiries FOR SELECT TO authenticated\s+USING \(public\.is_tenant_member\(tenant_id\)\)/);
    expect(sql).toContain('REVOKE ALL ON public.site_inquiries FROM PUBLIC, anon, authenticated;');
    expect(sql).not.toMatch(/GRANT [^;]*ON public\.site_inquiries TO [^;]*anon/);
    expect(sql).not.toMatch(/GRANT (INSERT|UPDATE|DELETE)[^;]*ON public\.site_inquiries TO authenticated/);
    expect(sql).toContain('delete_after');
    expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.resolve_site_inbox(TEXT) TO service_role;');
    expect(sql).not.toMatch(/DROP TABLE|TRUNCATE|ALTER TABLE public\.(?!site_)/i);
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
