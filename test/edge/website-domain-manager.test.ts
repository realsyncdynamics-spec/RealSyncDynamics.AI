// @vitest-environment node
/**
 * P1-03: Edge Function `website-domain-manager` — eigene Domains für
 * SYNC-Pages-Kundenseiten.
 *
 * handler.ts läuft gegen ein In-Memory-Repo und einen injizierten
 * Cloudflare-Client; kein Deno, keine DB. Der Transport
 * (cloudflare-domains.ts) läuft gegen ein injiziertes fetch.
 *
 * Geprüft
 *   D1  Mandant kommt aus dem Projekt; tenant_id im Body wird ignoriert
 *   D2  Rollen: owner/admin dürfen, member/viewer → 403, Nichtmitglied → 404
 *   D3  Ohne JWT → 401; ohne Cloudflare-Zugang → 503 und nichts geschrieben
 *   D4  connect: DB-Zeile + Cloudflare-Anlage am Pages-Projekt aus der DB,
 *       DNS-Anleitung (CNAME auf <projekt>.pages.dev, Apex-Hinweis)
 *   D5  connect: Cloudflare-Fehler → Zeile wieder entfernt; fremde Domain → 409
 *   D6  connect: ungültige/eigene/Plattform-Domain → 400, ohne Cloudflare
 *   D7  refresh: Status nur aus Cloudflare; verifiziert erst bei active;
 *       verlorene Verifikation setzt dns_validated_at zurück
 *   D8  disconnect: erst Cloudflare, dann DB; Cloudflare-Fehler → Zeile bleibt
 *   D9  fremde Domain (anderes Projekt) ist für refresh/disconnect unsichtbar
 *   D10 Statusabbildung fail-closed; Transport schickt Token nur im Header
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { handleDomainManager, statusPatch, type DomainManagerDeps } from '../../supabase/functions/website-domain-manager/handler';
import {
  CloudflareDomainError,
  createCloudflareDomainsClient,
  type CloudflareDomainsClient,
} from '../../supabase/functions/website-domain-manager/cloudflare-domains';
import {
  dnsInstructions,
  isApexDomain,
  mapCloudflareDomain,
  validateCustomDomain,
  type CloudflarePagesDomain,
} from '../../supabase/functions/website-domain-manager/domains';
import {
  pagesProjectFromConfiguration,
  type DomainRepo,
  type DomainRow,
  type ProjectRef,
} from '../../supabase/functions/website-domain-manager/repo';

const TENANT = '11111111-1111-4111-8111-111111111111';
const OTHER_TENANT = '22222222-2222-4222-8222-222222222222';
const PROJECT = '33333333-3333-4333-8333-333333333333';
const OTHER_PROJECT = '55555555-5555-4555-8555-555555555555';
const OWNER = 'aaaaaaaa-0000-4000-8000-000000000001';
const MEMBER = 'aaaaaaaa-0000-4000-8000-000000000002';
const STRANGER = 'aaaaaaaa-0000-4000-8000-000000000003';
const CF_PROJECT = 'kunde-site-33333333';
const NOW = new Date('2026-12-07T12:00:00Z');

interface Store {
  projects: Map<string, ProjectRef>;
  roles: Map<string, string>;
  domains: DomainRow[];
  calls: string[];
}

function newStore(): Store {
  return {
    projects: new Map([
      [PROJECT, { id: PROJECT, tenant_id: TENANT, pages_project_name: CF_PROJECT }],
      [OTHER_PROJECT, { id: OTHER_PROJECT, tenant_id: OTHER_TENANT, pages_project_name: 'fremd-55555555' }],
    ]),
    roles: new Map([
      [`${TENANT}:${OWNER}`, 'owner'],
      [`${TENANT}:${MEMBER}`, 'member'],
      [`${OTHER_TENANT}:${STRANGER}`, 'owner'],
    ]),
    domains: [],
    calls: [],
  };
}

let seq = 0;
function memRepo(s: Store): DomainRepo {
  return {
    async getProject(id) { s.calls.push(`project:${id}`); return s.projects.get(id) ?? null; },
    async getMembershipRole(t, u) { return s.roles.get(`${t}:${u}`) ?? null; },
    async findDomain(d) { return s.domains.find((r) => r.domain === d) ?? null; },
    async insertDomain(row) {
      s.calls.push(`insert:${row.domain}`);
      if (s.domains.some((r) => r.domain === row.domain)) return { ok: false, conflict: true };
      const created: DomainRow = {
        id: `dddddddd-0000-4000-8000-${String(++seq).padStart(12, '0')}`,
        project_id: row.project_id, tenant_id: row.tenant_id, domain: row.domain, domain_type: 'custom',
        cloudflare_status: 'pending', ssl_status: 'pending', cloudflare_pages_project: row.cloudflare_pages_project,
        cloudflare_domain_id: null, dns_validated_at: null, connected_at: null, last_checked_at: null, status_message: null,
      };
      s.domains.push(created);
      return { ok: true, row: created };
    },
    async updateDomain(id, patch) {
      s.calls.push(`update:${id}`);
      const r = s.domains.find((x) => x.id === id);
      if (r) Object.assign(r, patch);
    },
    async deleteDomain(id) {
      s.calls.push(`delete:${id}`);
      s.domains = s.domains.filter((x) => x.id !== id);
    },
  };
}

interface FakeCf extends CloudflareDomainsClient {
  attached: Map<string, CloudflarePagesDomain>;
  log: string[];
  failAdd?: boolean;
  failDelete?: boolean;
  next?: CloudflarePagesDomain;
}

function fakeCf(): FakeCf {
  const cf: FakeCf = {
    attached: new Map(),
    log: [],
    async getProjectSubdomain(name) { cf.log.push(`project:${name}`); return name === CF_PROJECT || name === 'fremd-55555555' ? `${name}.pages.dev` : null; },
    async addDomain(name, domain) {
      cf.log.push(`add:${name}:${domain}`);
      if (cf.failAdd) throw new CloudflareDomainError(400, 'CLOUDFLARE_8000000', 'invalid domain');
      const d: CloudflarePagesDomain = cf.next ?? { id: 'cf-1', name: domain, status: 'pending', verification_data: { status: 'pending' }, validation_data: { status: 'initializing', method: 'http' } };
      cf.attached.set(`${name}:${domain}`, d);
      return d;
    },
    async getDomain(name, domain) { cf.log.push(`get:${name}:${domain}`); return cf.attached.get(`${name}:${domain}`) ?? null; },
    async retryDomain(name, domain) { cf.log.push(`retry:${name}:${domain}`); return cf.attached.get(`${name}:${domain}`) ?? null; },
    async deleteDomain(name, domain) {
      cf.log.push(`delete:${name}:${domain}`);
      if (cf.failDelete) throw new CloudflareDomainError(500, 'CLOUDFLARE_API_ERROR', 'boom');
      return cf.attached.delete(`${name}:${domain}`);
    },
  };
  return cf;
}

function deps(s: Store, cf: CloudflareDomainsClient | null, user: string | null = OWNER): DomainManagerDeps {
  return { authenticate: async () => user, repo: memRepo(s), cloudflare: cf, now: () => NOW };
}

function post(body: unknown): Request {
  return new Request('https://fn.example/website-domain-manager', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer test' },
    body: JSON.stringify(body),
  });
}

const connect = (domain: string, extra: Record<string, unknown> = {}) =>
  post({ action: 'connect-domain', project_id: PROJECT, domain, ...extra });

describe('website-domain-manager: Mandant, Rollen, fail-closed', () => {
  it('D1 Mandant kommt aus dem Projekt; tenant_id im Body wird ignoriert', async () => {
    const s = newStore();
    const res = await handleDomainManager(connect('www.kunde-beispiel.de', { tenant_id: OTHER_TENANT }), deps(s, fakeCf()));
    expect(res.status).toBe(201);
    expect(s.domains[0]).toMatchObject({ tenant_id: TENANT, project_id: PROJECT, cloudflare_pages_project: CF_PROJECT });
  });

  it('D1b fremder Mandant im Body öffnet kein fremdes Projekt', async () => {
    const s = newStore();
    // OWNER ist Owner in TENANT, nicht in OTHER_TENANT (Projekt OTHER_PROJECT).
    const res = await handleDomainManager(
      post({ action: 'connect-domain', project_id: OTHER_PROJECT, tenant_id: TENANT, domain: 'www.kunde-beispiel.de' }),
      deps(s, fakeCf()),
    );
    expect(res.status).toBe(404);
    expect(s.domains).toHaveLength(0);
  });

  it('D2 Rollen: member → 403, Nichtmitglied → 404, owner → 201', async () => {
    const s = newStore();
    const cf = fakeCf();
    expect((await handleDomainManager(connect('www.kunde-beispiel.de'), deps(s, cf, MEMBER))).status).toBe(403);
    expect((await handleDomainManager(connect('www.kunde-beispiel.de'), deps(s, cf, STRANGER))).status).toBe(404);
    expect(cf.log.filter((l) => l.startsWith('add:'))).toHaveLength(0);
    expect(s.domains).toHaveLength(0);
    s.roles.set(`${TENANT}:${MEMBER}`, 'admin');
    expect((await handleDomainManager(connect('www.kunde-beispiel.de'), deps(s, cf, MEMBER))).status).toBe(201);
    // Auch refresh/disconnect nur für owner/admin.
    s.roles.set(`${TENANT}:${MEMBER}`, 'viewer');
    const r = await handleDomainManager(post({ action: 'disconnect-domain', project_id: PROJECT, domain: 'www.kunde-beispiel.de' }), deps(s, cf, MEMBER));
    expect(r.status).toBe(403);
    expect(s.domains).toHaveLength(1);
  });

  it('D3 ohne JWT → 401; ohne Cloudflare-Zugang → 503, nichts geschrieben', async () => {
    const s = newStore();
    expect((await handleDomainManager(connect('www.kunde-beispiel.de'), deps(s, fakeCf(), null))).status).toBe(401);
    const res = await handleDomainManager(connect('www.kunde-beispiel.de'), deps(s, null));
    expect(res.status).toBe(503);
    const json = await res.json();
    expect(json.error.code).toBe('CLOUDFLARE_NOT_CONFIGURED');
    expect(json.error.message).toMatch(/nichts gespeichert/);
    expect(s.domains).toHaveLength(0);
    expect(s.calls.some((c) => c.startsWith('insert:'))).toBe(false);
    // Fabrik liefert ohne Token/Konto keinen Client.
    expect(createCloudflareDomainsClient('', 'token')).toBeNull();
    expect(createCloudflareDomainsClient('acc', '')).toBeNull();
  });

  it('D3b ungültige Eingaben: Aktion, project_id, Methode, Body', async () => {
    const s = newStore();
    const cf = fakeCf();
    expect((await handleDomainManager(post({ action: 'drop-table', project_id: PROJECT }), deps(s, cf))).status).toBe(400);
    expect((await handleDomainManager(post({ action: 'connect-domain', project_id: 'x' }), deps(s, cf))).status).toBe(400);
    expect((await handleDomainManager(new Request('https://fn.example/', { method: 'GET' }), deps(s, cf))).status).toBe(405);
    const big = new Request('https://fn.example/', { method: 'POST', body: 'x'.repeat(5000) });
    expect((await handleDomainManager(big, deps(s, cf))).status).toBe(413);
  });
});

describe('website-domain-manager: connect', () => {
  it('D4 legt die Domain am Pages-Projekt aus der DB an und liefert die DNS-Anleitung', async () => {
    const s = newStore();
    const cf = fakeCf();
    const res = await handleDomainManager(connect('  WWW.Kunde-Beispiel.de. ', { project_name: 'fremdes-projekt' }), deps(s, cf));
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(cf.log).toContain(`add:${CF_PROJECT}:www.kunde-beispiel.de`);
    expect(cf.log.join()).not.toContain('fremdes-projekt');
    expect(json.data.domain).toMatchObject({ domain: 'www.kunde-beispiel.de', cloudflare_status: 'validating', verified: false });
    expect(json.data.dns.kind).toBe('subdomain');
    expect(json.data.dns.records[0]).toEqual({ type: 'CNAME', name: 'www.kunde-beispiel.de', value: `${CF_PROJECT}.pages.dev`, ttl: 'Auto' });
    expect(s.domains[0]).toMatchObject({ cloudflare_domain_id: 'cf-1', ssl_status: 'pending_validation', dns_validated_at: null });
  });

  it('D4b Apex-Domain bekommt den Apex-Hinweis', async () => {
    const s = newStore();
    const res = await handleDomainManager(connect('kunde-beispiel.de'), deps(s, fakeCf()));
    const json = await res.json();
    expect(json.data.dns.kind).toBe('apex');
    expect(json.data.dns.hints.join(' ')).toMatch(/Apex-Domain/);
    expect(isApexDomain('kunde.co.uk')).toBe(true);
    expect(isApexDomain('www.kunde.co.uk')).toBe(false);
  });

  it('D4c ohne veröffentlichte Vorschau (kein Pages-Projekt) → 409, nichts geschrieben', async () => {
    const s = newStore();
    s.projects.set(PROJECT, { id: PROJECT, tenant_id: TENANT, pages_project_name: null });
    const cf = fakeCf();
    const res = await handleDomainManager(connect('www.kunde-beispiel.de'), deps(s, cf));
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe('PAGES_PROJECT_REQUIRED');
    expect(s.domains).toHaveLength(0);
    expect(cf.log.filter((l) => l.startsWith('add:'))).toHaveLength(0);
  });

  it('D5 Cloudflare lehnt ab → Zeile wird wieder entfernt', async () => {
    const s = newStore();
    const cf = fakeCf();
    cf.failAdd = true;
    const res = await handleDomainManager(connect('www.kunde-beispiel.de'), deps(s, cf));
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe('CLOUDFLARE_ERROR');
    expect(s.domains).toHaveLength(0);
    expect(s.calls.some((c) => c.startsWith('delete:'))).toBe(true);
  });

  it('D5b Domain eines anderen Projekts → 409 ohne Auskunft über den Besitzer', async () => {
    const s = newStore();
    s.domains.push({
      id: 'x', project_id: OTHER_PROJECT, tenant_id: OTHER_TENANT, domain: 'www.kunde-beispiel.de', domain_type: 'custom',
      cloudflare_status: 'active', ssl_status: 'active', cloudflare_pages_project: 'fremd-55555555', cloudflare_domain_id: 'cf-x',
      dns_validated_at: NOW.toISOString(), connected_at: null, last_checked_at: null, status_message: null,
    });
    const cf = fakeCf();
    const res = await handleDomainManager(connect('www.kunde-beispiel.de'), deps(s, cf));
    expect(res.status).toBe(409);
    const text = await res.text();
    expect(text).toContain('DOMAIN_ALREADY_EXISTS');
    expect(text).not.toContain(OTHER_TENANT);
    expect(text).not.toContain(OTHER_PROJECT);
    expect(cf.log.filter((l) => l.startsWith('add:'))).toHaveLength(0);
  });

  it('D5c Altzeile ohne Cloudflare-Anbindung wird beim Verbinden angebunden, nicht gelöscht', async () => {
    const s = newStore();
    s.domains.push({
      id: 'legacy', project_id: PROJECT, tenant_id: TENANT, domain: 'www.kunde-beispiel.de', domain_type: 'custom',
      cloudflare_status: 'validating', ssl_status: 'pending', cloudflare_pages_project: null, cloudflare_domain_id: null,
      dns_validated_at: null, connected_at: null, last_checked_at: null, status_message: null,
    });
    const cf = fakeCf();
    cf.failAdd = true;
    expect((await handleDomainManager(connect('www.kunde-beispiel.de'), deps(s, cf))).status).toBe(409);
    expect(s.domains).toHaveLength(1);
    cf.failAdd = false;
    const res = await handleDomainManager(connect('www.kunde-beispiel.de'), deps(s, cf));
    expect(res.status).toBe(201);
    expect(s.domains[0]).toMatchObject({ id: 'legacy', cloudflare_pages_project: CF_PROJECT, cloudflare_domain_id: 'cf-1' });
    expect(s.calls.some((c) => c.startsWith('insert:'))).toBe(false);
  });

  it('D6 ungültige, eigene und Plattform-Domains → 400 ohne Cloudflare', async () => {
    const s = newStore();
    const cf = fakeCf();
    for (const d of [
      '', 'localhost', 'https://kunde.de/pfad', 'kunde.de:8443', '*.kunde.de', '192.168.0.1', '-kunde.de', 'kunde..de',
      'realsyncdynamicsai.de', 'app.realsyncdynamicsai.de', 'irgendwas.pages.dev', 'x.workers.dev', 'a'.repeat(64) + '.de',
    ]) {
      const res = await handleDomainManager(connect(d), deps(s, cf));
      expect(res.status, d).toBe(400);
    }
    expect(cf.log.filter((l) => l.startsWith('add:'))).toHaveLength(0);
    expect(s.domains).toHaveLength(0);
    // Punkt-Grenze: fremde Domains mit unserem Namen als Suffix sind Kundendomains.
    expect(validateCustomDomain('meine-realsyncdynamicsai.de')).toEqual({ ok: true, domain: 'meine-realsyncdynamicsai.de' });
    expect(validateCustomDomain('xn--mller-kva.de').ok).toBe(true);
  });
});

describe('website-domain-manager: Status und Entfernen', () => {
  async function connected(s: Store, cf: FakeCf): Promise<void> {
    const res = await handleDomainManager(connect('www.kunde-beispiel.de'), deps(s, cf));
    expect(res.status).toBe(201);
  }
  const refresh = (extra: Record<string, unknown> = {}) =>
    post({ action: 'refresh-status', project_id: PROJECT, domain: 'www.kunde-beispiel.de', ...extra });

  it('D7 Status kommt nur von Cloudflare; verifiziert erst bei active', async () => {
    const s = newStore();
    const cf = fakeCf();
    await connected(s, cf);
    // Noch ausstehend.
    let json = await (await handleDomainManager(refresh(), deps(s, cf))).json();
    expect(json.data.domain.verified).toBe(false);
    // Cloudflare meldet aktiv.
    cf.attached.set(`${CF_PROJECT}:www.kunde-beispiel.de`, {
      id: 'cf-1', status: 'active', verification_data: { status: 'active' }, validation_data: { status: 'active' },
    });
    json = await (await handleDomainManager(refresh(), deps(s, cf))).json();
    expect(json.data.domain).toMatchObject({ cloudflare_status: 'active', ssl_status: 'active', verified: true });
    expect(s.domains[0]!.dns_validated_at).toBe(NOW.toISOString());
    expect(s.domains[0]!.connected_at).toBe(NOW.toISOString());
    // Alias validate-domain und check-ssl führen auf dieselbe Abfrage.
    for (const action of ['validate-domain', 'check-ssl']) {
      const r = await handleDomainManager(post({ action, project_id: PROJECT, domain: 'www.kunde-beispiel.de' }), deps(s, cf));
      expect(r.status, action).toBe(200);
    }
    // retry stößt die Prüfung bei Cloudflare neu an.
    await handleDomainManager(refresh({ retry: true }), deps(s, cf));
    expect(cf.log).toContain(`retry:${CF_PROJECT}:www.kunde-beispiel.de`);
    // Verifikation verloren (DNS geändert) → zurückgesetzt.
    cf.attached.set(`${CF_PROJECT}:www.kunde-beispiel.de`, { id: 'cf-1', status: 'pending', verification_data: { status: 'pending' } });
    json = await (await handleDomainManager(refresh(), deps(s, cf))).json();
    expect(json.data.domain.verified).toBe(false);
    expect(s.domains[0]!.dns_validated_at).toBeNull();
    // Bei Cloudflare verschwunden → failed.
    cf.attached.clear();
    json = await (await handleDomainManager(refresh(), deps(s, cf))).json();
    expect(json.data.domain).toMatchObject({ cloudflare_status: 'failed', verified: false });
  });

  it('D7b Quelltext: kein DNS-Lookup setzt einen Status', () => {
    const src = ['handler.ts', 'domains.ts', 'cloudflare-domains.ts', 'index.ts']
      .map((f) => readFileSync(resolve('supabase/functions/website-domain-manager', f), 'utf8')).join('\n');
    expect(src).not.toContain('dns.google');
    expect(src).not.toMatch(/cloudflare-acme-challenge-token|realsyncdynamics\.pages\.dev/);
  });

  it('D8 disconnect: erst Cloudflare, dann DB; Cloudflare-Fehler → Zeile bleibt', async () => {
    const s = newStore();
    const cf = fakeCf();
    await connected(s, cf);
    cf.failDelete = true;
    const failed = await handleDomainManager(post({ action: 'disconnect-domain', project_id: PROJECT, domain: 'www.kunde-beispiel.de' }), deps(s, cf));
    expect(failed.status).toBe(502);
    expect(s.domains).toHaveLength(1);
    cf.failDelete = false;
    const ok = await handleDomainManager(post({ action: 'disconnect-domain', project_id: PROJECT, domain: 'WWW.kunde-beispiel.de' }), deps(s, cf));
    expect(ok.status).toBe(200);
    expect((await ok.json()).data).toMatchObject({ status: 'removed', cloudflare_removed: true });
    expect(s.domains).toHaveLength(0);
    expect(cf.attached.size).toBe(0);
  });

  it('D9 Domain eines anderen Projekts ist für refresh/disconnect unsichtbar', async () => {
    const s = newStore();
    s.domains.push({
      id: 'x', project_id: OTHER_PROJECT, tenant_id: OTHER_TENANT, domain: 'www.fremd.de', domain_type: 'custom',
      cloudflare_status: 'active', ssl_status: 'active', cloudflare_pages_project: 'fremd-55555555', cloudflare_domain_id: 'cf-x',
      dns_validated_at: NOW.toISOString(), connected_at: null, last_checked_at: null, status_message: null,
    });
    const cf = fakeCf();
    for (const action of ['refresh-status', 'disconnect-domain']) {
      const res = await handleDomainManager(post({ action, project_id: PROJECT, domain: 'www.fremd.de' }), deps(s, cf));
      expect(res.status, action).toBe(404);
    }
    expect(s.domains).toHaveLength(1);
    expect(cf.log.filter((l) => !l.startsWith('project:'))).toHaveLength(0);
  });
});

describe('website-domain-manager: Abbildung und Transport', () => {
  it('D10 mapCloudflareDomain ist fail-closed', () => {
    expect(mapCloudflareDomain({ status: 'active', verification_data: { status: 'active' }, validation_data: { status: 'active' } }))
      .toMatchObject({ cloudflare_status: 'active', ssl_status: 'active', verified: true });
    expect(mapCloudflareDomain({ status: 'active', verification_data: { status: 'pending' } }).verified).toBe(false);
    expect(mapCloudflareDomain({ status: 'ACTIVE-ish' }).cloudflare_status).toBe('validating');
    expect(mapCloudflareDomain({ status: 'blocked' }).cloudflare_status).toBe('failed');
    expect(mapCloudflareDomain({ status: 'active', verification_data: { status: 'error', error_message: 'CNAME fehlt' } }))
      .toMatchObject({ cloudflare_status: 'failed', verified: false, status_message: 'CNAME fehlt' });
    expect(mapCloudflareDomain({ status: 'pending', validation_data: { status: 'error' } }).ssl_status).toBe('failed');
    expect(mapCloudflareDomain(null)).toMatchObject({ cloudflare_status: 'validating', ssl_status: 'pending', verified: false });
    const prev = { dns_validated_at: '2026-01-01T00:00:00.000Z', connected_at: null, cloudflare_domain_id: null } as unknown as DomainRow;
    expect(statusPatch({ status: 'active' }, prev, NOW).dns_validated_at).toBe('2026-01-01T00:00:00.000Z');
  });

  it('D10b dnsInstructions nimmt TXT nur aus der Cloudflare-Antwort', () => {
    const d = dnsInstructions('www.kunde-beispiel.de', 'p.pages.dev', { name: '_cf-custom-hostname.www.kunde-beispiel.de', value: 'abc' });
    expect(d.records.map((r) => r.type)).toEqual(['CNAME', 'TXT']);
    expect(dnsInstructions('www.kunde-beispiel.de', 'p.pages.dev').records).toHaveLength(1);
  });

  it('D10c Pages-Projektname nur aus configuration.siteos_cloudflare_project_name', () => {
    expect(pagesProjectFromConfiguration({ siteos_cloudflare_project_name: CF_PROJECT })).toBe(CF_PROJECT);
    expect(pagesProjectFromConfiguration({ siteos_cloudflare_project_name: '../x' })).toBeNull();
    expect(pagesProjectFromConfiguration({})).toBeNull();
    expect(pagesProjectFromConfiguration(null)).toBeNull();
  });

  it('D10d Transport: richtige Endpunkte, Token nur im Header, 404 → null', async () => {
    const seen: Array<{ url: string; method: string; auth: string | null; body: unknown }> = [];
    const fetchImpl = async (url: string, init: RequestInit) => {
      const headers = new Headers(init.headers);
      seen.push({ url, method: String(init.method), auth: headers.get('authorization'), body: init.body ?? null });
      if (url.endsWith('/domains/fehlt.de')) return new Response(JSON.stringify({ success: false, errors: [{ code: 8000007, message: 'not found' }] }), { status: 404 });
      if (init.method === 'POST') return new Response(JSON.stringify({ success: true, result: { id: 'cf-9', name: 'www.k.de', status: 'pending' } }));
      if (init.method === 'DELETE') return new Response(JSON.stringify({ success: true, result: null }));
      return new Response(JSON.stringify({ success: true, result: { subdomain: 'proj-1.pages.dev', status: 'active' } }));
    };
    const client = createCloudflareDomainsClient('acc-1', 'geheim-token', fetchImpl)!;
    expect(await client.getProjectSubdomain('proj-1')).toBe('proj-1.pages.dev');
    expect((await client.addDomain('proj-1', 'www.k.de')).id).toBe('cf-9');
    expect(await client.getDomain('proj-1', 'fehlt.de')).toBeNull();
    expect(await client.deleteDomain('proj-1', 'www.k.de')).toBe(true);
    expect(await client.deleteDomain('proj-1', 'fehlt.de')).toBe(false);
    expect(seen[1]).toMatchObject({
      url: 'https://api.cloudflare.com/client/v4/accounts/acc-1/pages/projects/proj-1/domains',
      method: 'POST',
      auth: 'Bearer geheim-token',
      body: JSON.stringify({ name: 'www.k.de' }),
    });
    expect(seen.every((x) => !x.url.includes('geheim-token'))).toBe(true);
    const failing = createCloudflareDomainsClient('acc-1', 'geheim-token', async () =>
      new Response(JSON.stringify({ success: false, errors: [{ code: 8000018, message: 'already exists' }] }), { status: 409 }))!;
    await expect(failing.addDomain('proj-1', 'www.k.de')).rejects.toMatchObject({ code: 'CLOUDFLARE_8000018', status: 409 });
  });
});
