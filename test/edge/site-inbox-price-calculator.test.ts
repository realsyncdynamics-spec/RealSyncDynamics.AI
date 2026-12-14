// @vitest-environment node
/**
 * MA-01: Preisrechner-Anfragen über den bestehenden Eingang `site-inbox`.
 *
 * handler.ts gegen ein In-Memory-Repo (Nachbildung von resolve_site_inbox /
 * submit_site_inquiry), kein Deno, kein Netz, keine DB.
 *
 *   A1  Anfrage-Übergabe: 201, gespeichert als `contact-form` mit Leistung,
 *       Menge und serverseitig berechnetem Richtpreis
 *   A2  Richtpreis aus dem Body wird nie übernommen
 *   A3  Mandantentrennung: Mandant/Projekt nur aus resolve(site_ref); Body-IDs
 *       ignoriert; zwei Mandanten mit gleicher Block-ID bleiben getrennt und
 *       rechnen je mit ihrem eigenen veröffentlichten Blueprint
 *   A4  Ungültige Auswahl / Menge → 400, nichts gespeichert (fail-closed)
 *   A5  Preisänderung im veröffentlichten Blueprint gilt, nicht die der Seite
 *   A6  Löschkonzept: gleicher Annahmeweg (RPC) und gleiche Tabelle mit
 *       `delete_after` Standard 180 Tage
 *   A7  Dashboard-Kennzeichnung „Preisanfrage"
 *   A8  formSpecFromBlueprint kennt den Preisrechner; reservierte Namen
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { handleSiteInbox, type HandlerDeps } from '../../supabase/functions/site-inbox/handler';
import type { NewInquiry, ResolvedSite, SiteInboxRepo } from '../../supabase/functions/site-inbox/repo';
import { formSpecFromBlueprint, isReservedFieldName, storedFormKind } from '../../supabase/functions/site-inbox/logic';
import { SITE_INBOX_TURNSTILE_ACTION } from '../../supabase/functions/site-inbox/turnstile';
import { resetAnonRateLimits } from '../../supabase/functions/_shared/anonRateLimit';
import { inquiryKindLabel } from '../../src/features/site-inbox/api';

const REF_A = 'AbCdEfGhIjKlMnOpQrStUvWx';
const REF_B = 'ZyXwVuTsRqPoNmLkJiHgFeDc';
const TENANT_A = '11111111-1111-4111-8111-111111111111';
const TENANT_B = '22222222-2222-4222-8222-222222222222';
const PROJECT_A = '33333333-3333-4333-8333-333333333333';
const PROJECT_B = '55555555-5555-4555-8555-555555555555';
const BINDING_A = '44444444-4444-4444-8444-444444444444';
const BINDING_B = '66666666-6666-4666-8666-666666666666';
const HOST_A = 'maler-a.pages.dev';
const HOST_B = 'maler-b.pages.dev';
const FORM = 'root--price-calculator--7';
const CONSENT = 'Ich stimme der Verarbeitung meiner Angaben zu.';

function blueprintWith(items: unknown[]): unknown {
  return {
    pages: [{
      path: '/',
      blocks: [
        { id: 'root--hero--1', kind: 'hero', content: {} },
        { id: FORM, kind: 'price-calculator', content: { fields: ['name', 'email'], consentText: CONSENT, items } },
      ],
    }],
  };
}

const ITEMS_A = [
  { label: 'Wand streichen', unit: 'm²', priceMin: 12, priceMax: 18 },
  { label: 'Ungültig', unit: 'm²', priceMin: 30, priceMax: 10 },
];
const ITEMS_B = [{ label: 'Dach decken', unit: 'm²', priceMin: 80, priceMax: 120 }];

type Row = NewInquiry & { id: string; tenant_id: string; website_project_id: string };

interface Store {
  sites: Map<string, ResolvedSite>;
  blueprints: Map<string, unknown>;
  rows: Row[];
  calls: string[];
  host: string;
}

function newStore(): Store {
  const s: Store = { sites: new Map(), blueprints: new Map(), rows: [], calls: [], host: HOST_A };
  s.sites.set(REF_A, { binding_id: BINDING_A, tenant_id: TENANT_A, website_project_id: PROJECT_A, deployment_url: `https://${HOST_A}/` });
  s.sites.set(REF_B, { binding_id: BINDING_B, tenant_id: TENANT_B, website_project_id: PROJECT_B, deployment_url: `https://${HOST_B}/` });
  s.blueprints.set(`${TENANT_A}:${PROJECT_A}`, blueprintWith(ITEMS_A));
  s.blueprints.set(`${TENANT_B}:${PROJECT_B}`, blueprintWith(ITEMS_B));
  return s;
}

let seq = 0;
function memRepo(s: Store): SiteInboxRepo {
  return {
    async resolveSite(ref) { s.calls.push(`resolve:${ref}`); return s.sites.get(ref) ?? null; },
    async loadPublishedBlueprint(tenantId, projectId) {
      s.calls.push(`blueprint:${tenantId}:${projectId}`);
      return s.blueprints.get(`${tenantId}:${projectId}`) ?? null;
    },
    async submitInquiry(i) {
      s.calls.push('submit');
      const site = [...s.sites.values()].find((x) => x.binding_id === i.binding_id);
      if (!site) return { status: 'not_found' };
      const id = `bbbbbbbb-0000-4000-8000-${String(++seq).padStart(12, '0')}`;
      s.rows.push({ ...i, id, tenant_id: site.tenant_id, website_project_id: site.website_project_id });
      return { status: 'created', id };
    },
  };
}

function deps(s: Store): HandlerDeps {
  return {
    repo: memRepo(s),
    turnstileSecret: 'secret-test',
    verifyTurnstile: async (token) => ({
      success: token === 'ok-token', errorCodes: [], hostname: s.host, action: SITE_INBOX_TURNSTILE_ACTION,
    }),
    ipHashSalt: 'salz',
    anonLimit: () => ({ allowed: true }),
    now: () => new Date('2026-12-13T10:00:00Z'),
  };
}

function body(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    site_ref: REF_A,
    form_ref: FORM,
    nonce: `n0nce-${String(++seq).padStart(16, '0')}`,
    'cf-turnstile-response': 'ok-token',
    name: 'Erika Muster',
    email: 'erika@example.de',
    leistung: '0',
    menge: '12,5',
    consent: true,
    company_website: '',
    ...over,
  };
}

function post(b: unknown): Request {
  return new Request('https://fn.example/site-inbox', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.9' },
    body: JSON.stringify(b),
  });
}

beforeEach(() => resetAnonRateLimits());

describe('site-inbox: Preisrechner', () => {
  it('A1 übergibt die Anfrage mit serverseitig berechnetem Richtpreis', async () => {
    const s = newStore();
    const res = await handleSiteInbox(post(body()), deps(s));
    expect(res.status).toBe(201);
    expect(s.rows).toHaveLength(1);
    expect(s.rows[0]).toMatchObject({
      tenant_id: TENANT_A,
      website_project_id: PROJECT_A,
      binding_id: BINDING_A,
      form_ref: FORM,
      form_kind: 'contact-form',
      contact_name: 'Erika Muster',
      consent_text: CONSENT,
    });
    expect(s.rows[0].extra_fields).toEqual({
      leistung: 'Wand streichen',
      menge: '12,5 m²',
      richtpreis: '150,00 € – 225,00 € (unverbindliche schätzung)',
    });
  });

  it('A2 ignoriert einen Richtpreis aus dem Body', async () => {
    const s = newStore();
    const res = await handleSiteInbox(post(body({ richtpreis: '1 €', leistung: '0', menge: '1' })), deps(s));
    expect(res.status).toBe(201);
    expect(s.rows[0].extra_fields.richtpreis).toBe('12,00 € – 18,00 € (unverbindliche schätzung)');
  });

  it('A3 Mandant nur aus resolve; Body-IDs ignoriert; zwei Mandanten getrennt', async () => {
    const s = newStore();
    const resA = await handleSiteInbox(post(body({
      tenant_id: TENANT_B, website_project_id: PROJECT_B, binding_id: BINDING_B,
    })), deps(s));
    expect(resA.status).toBe(201);
    expect(s.rows[0]).toMatchObject({ tenant_id: TENANT_A, website_project_id: PROJECT_A, binding_id: BINDING_A });
    expect(s.calls).toContain(`blueprint:${TENANT_A}:${PROJECT_A}`);
    expect(s.calls).not.toContain(`blueprint:${TENANT_B}:${PROJECT_B}`);

    // Gleiche Block-ID beim zweiten Mandanten: dessen eigener Blueprint zählt.
    s.host = HOST_B;
    const resB = await handleSiteInbox(post(body({ site_ref: REF_B, menge: '2' })), deps(s));
    expect(resB.status).toBe(201);
    expect(s.rows[1]).toMatchObject({ tenant_id: TENANT_B, website_project_id: PROJECT_B, binding_id: BINDING_B });
    expect(s.rows[1].extra_fields).toEqual({
      leistung: 'Dach decken',
      menge: '2 m²',
      richtpreis: '160,00 € – 240,00 € (unverbindliche schätzung)',
    });
  });

  it('A3b Turnstile-Token einer anderen Seite wird nicht eingelöst', async () => {
    const s = newStore();
    s.host = HOST_B;
    const res = await handleSiteInbox(post(body({ site_ref: REF_A })), deps(s));
    expect(res.status).toBe(403);
    expect(s.rows).toHaveLength(0);
  });

  it.each([
    ['ungültige Leistung', { leistung: '1' }],
    ['Leistung außerhalb', { leistung: '5' }],
    ['Leistung fehlt', { leistung: undefined }],
    ['Menge 0', { menge: '0' }],
    ['Menge zu groß', { menge: '100001' }],
    ['Menge Text', { menge: 'viel' }],
  ])('A4 %s → 400, nichts gespeichert', async (_name, over) => {
    const s = newStore();
    const res = await handleSiteInbox(post(body(over)), deps(s));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('VALIDATION');
    expect(s.rows).toHaveLength(0);
    expect(s.calls).not.toContain('submit');
  });

  it('A5 rechnet mit dem veröffentlichten Blueprint', async () => {
    const s = newStore();
    s.blueprints.set(`${TENANT_A}:${PROJECT_A}`, blueprintWith([{ label: 'Wand streichen', unit: 'm²', priceMin: 20, priceMax: 20 }]));
    const res = await handleSiteInbox(post(body({ menge: '3' })), deps(s));
    expect(res.status).toBe(201);
    expect(s.rows[0].extra_fields.richtpreis).toBe('60,00 € (unverbindliche schätzung)');
  });

  it('A6 Löschkonzept: gleicher Annahmeweg und Tabelle mit delete_after 180 Tage', async () => {
    const s = newStore();
    await handleSiteInbox(post(body()), deps(s));
    expect(s.calls.filter((c) => c === 'submit')).toHaveLength(1);
    const migration = readFileSync(resolve('supabase/migrations/20261207150500_site_inbox.sql'), 'utf8');
    expect(migration).toMatch(/delete_after\s+TIMESTAMPTZ NOT NULL DEFAULT \(now\(\) \+ interval '180 days'\)/);
    expect(migration).toMatch(/form_kind\s+TEXT NOT NULL CHECK \(form_kind IN \('contact-form', 'booking'\)\)/);
    expect(storedFormKind('price-calculator')).toBe('contact-form');
    expect(storedFormKind('booking')).toBe('booking');
  });

  it('A7 Dashboard kennzeichnet Preisanfragen', () => {
    expect(inquiryKindLabel({ form_kind: 'contact-form', extra_fields: { richtpreis: '1 €' } })).toBe('Preisanfrage');
    expect(inquiryKindLabel({ form_kind: 'contact-form', extra_fields: {} })).toBe('Kontakt');
    expect(inquiryKindLabel({ form_kind: 'booking', extra_fields: {} })).toBe('Terminwunsch');
  });

  it('A8 formSpecFromBlueprint und reservierte Namen', () => {
    const spec = formSpecFromBlueprint(blueprintWith(ITEMS_A), FORM);
    expect(spec).toMatchObject({ kind: 'price-calculator', fields: ['name', 'email'], consentText: CONSENT });
    expect(spec?.priceItems).toHaveLength(2);
    // Ein Blueprint-Feld namens „richtpreis" wird nie als Inhaltsfeld gelesen.
    const forged = { pages: [{ blocks: [{ id: FORM, kind: 'price-calculator', content: { fields: ['name', 'richtpreis', 'leistung', 'menge'], items: ITEMS_A } }] }] };
    expect(formSpecFromBlueprint(forged, FORM)?.fields).toEqual(['name']);
    for (const name of ['leistung', 'menge', 'richtpreis']) expect(isReservedFieldName(name)).toBe(true);
  });
});
