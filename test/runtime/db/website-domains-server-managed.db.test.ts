/**
 * P1-03: website_domains nur serverseitig schreibbar; verifizierte
 * Kundendomains nur fuer service_role lesbar (Migration 20261207170000).
 *
 * Geprueft unter echten Rollen (authenticated mit JWT-Claims, service_role).
 * Laeuft nur mit gesetztem TEST_DB_URL gegen das voll migrierte Schema.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeDb, getDbUrl, openDb, type DbCtx } from './db-helpers';

const dbUrl = getDbUrl();
if (!dbUrl && process.env.REQUIRE_DB_TESTS === '1') {
  describe('website_domains server-managed', () => {
    it('TEST_DB_URL muss gesetzt sein, wenn REQUIRE_DB_TESTS=1', () => {
      throw new Error('REQUIRE_DB_TESTS=1, aber TEST_DB_URL fehlt.');
    });
  });
}
const d = dbUrl ? describe : describe.skip;

const GUARD = /nur serverseitig schreibbar|passt nicht zum Mandanten/;

d('website_domains: Kundendomains nur serverseitig (P1-03)', () => {
  let ctx: DbCtx | null = null;
  const ids = {} as { tA: string; tB: string; uA: string; pA: string; pB: string };
  const q = <T extends Record<string, unknown> = Record<string, unknown>>(sql: string, p: unknown[] = []) =>
    ctx!.client.query<T>(sql, p);

  /** Fuehrt fn unter der Rolle aus; Wirkung wird danach verworfen. */
  async function as<T>(role: 'authenticated' | 'service_role', sub: string | null, fn: () => Promise<T>): Promise<T> {
    const sp = `sp_${Math.random().toString(36).slice(2, 10)}`;
    await q(`SAVEPOINT ${sp}`);
    try {
      await q(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub, role })]);
      await q(`SET LOCAL ROLE ${role}`);
      return await fn();
    } finally {
      await q(`ROLLBACK TO SAVEPOINT ${sp}`);
      await q(`RESET ROLE`);
    }
  }

  async function expectDenied(role: 'authenticated' | 'service_role', sql: string, params: unknown[] = []): Promise<void> {
    let err: { code?: string; message?: string } | null = null;
    await as(role, role === 'authenticated' ? ids.uA : null, async () => {
      try {
        await q(sql, params);
      } catch (e) {
        err = e as { code?: string; message?: string };
      }
    });
    expect(err, `erwartet Ablehnung: ${sql}`).not.toBeNull();
    expect(err!.code).toBe('42501');
    expect(err!.message).toMatch(GUARD);
  }

  /** Als Superuser (Testaufbau) eine Domain anlegen. */
  async function domain(project: string, tenant: string, name: string, over: Record<string, unknown> = {}): Promise<void> {
    const v = {
      domain_type: 'custom', cloudflare_status: 'active', dns_validated: true, pages: 'rs-projekt-a', is_active: true, ...over,
    } as { domain_type: string; cloudflare_status: string; dns_validated: boolean; pages: string | null; is_active: boolean };
    await q(
      `INSERT INTO public.website_domains(project_id, tenant_id, domain, domain_type, cloudflare_status,
                                           dns_validated_at, cloudflare_pages_project, is_active)
       VALUES ($1, $2, $3, $4, $5, CASE WHEN $6 THEN now() END, $7, $8)`,
      [project, tenant, name, v.domain_type, v.cloudflare_status, v.dns_validated, v.pages, v.is_active],
    );
  }

  beforeEach(async () => {
    ctx = await openDb();
    const tenant = async (n: string) =>
      (await q<{ id: string }>(`INSERT INTO public.tenants(name) VALUES ($1) RETURNING id`, [n])).rows[0]!.id;
    ids.tA = await tenant(`wd-A-${Date.now()}`);
    ids.tB = await tenant(`wd-B-${Date.now()}`);
    ids.uA = (await q<{ id: string }>(`INSERT INTO auth.users(email) VALUES ($1) RETURNING id`, [
      `wd_${Date.now()}_${Math.random().toString(36).slice(2, 10)}@example.com`,
    ])).rows[0]!.id;
    // Admin in beiden Mandanten: deckt den Umzug per tenant_id/project_id ab.
    // Auch ein Admin darf Status und Zuordnung nicht direkt setzen.
    await q(`INSERT INTO public.memberships(tenant_id, user_id, role) VALUES ($1,$3,'admin'),($2,$3,'admin')`,
      [ids.tA, ids.tB, ids.uA]);
    const project = async (tenant: string, cf: string) =>
      (await q<{ id: string }>(
        `INSERT INTO public.website_projects(tenant_id, name, industry, status, deployment_url, configuration)
         VALUES ($1, 'Projekt', 'dienstleister', 'live', 'https://abc.' || $2 || '.pages.dev',
                 jsonb_build_object('siteos_cloudflare_project_name', $2::text))
         RETURNING id`, [tenant, cf],
      )).rows[0]!.id;
    ids.pA = await project(ids.tA, 'rs-projekt-a');
    ids.pB = await project(ids.tB, 'rs-projekt-b');
    await domain(ids.pA, ids.tA, 'www.verifiziert.de');
    await domain(ids.pA, ids.tA, 'www.ausstehend.de', { cloudflare_status: 'validating', dns_validated: false });
  });
  afterEach(async () => { await closeDb(ctx); ctx = null; });

  it('Trigger sind angelegt; Schreibsperre ist SECURITY INVOKER mit search_path', async () => {
    const { rows } = await q<{ tgname: string; prosecdef: boolean; proconfig: string[] | null }>(
      `SELECT t.tgname, p.prosecdef, p.proconfig
         FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
        WHERE t.tgrelid = 'public.website_domains'::regclass
          AND t.tgname IN ('website_domains_server_only', 'website_domains_tenant_matches_project')
        ORDER BY t.tgname`,
    );
    expect(rows.map((r) => r.tgname)).toEqual(['website_domains_server_only', 'website_domains_tenant_matches_project']);
    expect(rows[0]!.prosecdef).toBe(false);
    for (const r of rows) expect((r.proconfig ?? []).join(',')).toMatch(/search_path=/);
  });

  it('Mitglieder lesen die Domains ihres Mandanten weiterhin (RLS)', async () => {
    const n = await as('authenticated', ids.uA, async () =>
      (await q(`SELECT 1 FROM public.website_domains WHERE project_id = $1`, [ids.pA])).rowCount);
    expect(n).toBe(2);
  });

  it('Mitglied kann den Verifikationsstatus nicht setzen', async () => {
    await expectDenied('authenticated',
      `UPDATE public.website_domains SET cloudflare_status = 'active', dns_validated_at = now(), ssl_status = 'active'
        WHERE domain = 'www.ausstehend.de'`);
    await expectDenied('authenticated',
      `UPDATE public.website_domains SET cloudflare_pages_project = 'fremd' WHERE domain = 'www.verifiziert.de'`);
  });

  it('Mitglied kann die Zuordnung nicht aendern (project_id/tenant_id)', async () => {
    await expectDenied('authenticated',
      `UPDATE public.website_domains SET project_id = $1, tenant_id = $2 WHERE domain = 'www.verifiziert.de'`, [ids.pB, ids.tB]);
  });

  it('Mitglied kann keine Domain direkt anlegen (beanspruchen) oder loeschen', async () => {
    await expectDenied('authenticated',
      `INSERT INTO public.website_domains(project_id, tenant_id, domain) VALUES ($1, $2, 'www.geklaut.de')`, [ids.pA, ids.tA]);
    await expectDenied('authenticated',
      `DELETE FROM public.website_domains WHERE domain = 'www.verifiziert.de'`);
  });

  it('service_role setzt den Status (Edge Function website-domain-manager)', async () => {
    const row = await as('service_role', null, async () =>
      (await q<{ cloudflare_status: string }>(
        `UPDATE public.website_domains SET cloudflare_status = 'active', dns_validated_at = now(), ssl_status = 'active'
          WHERE domain = 'www.ausstehend.de' RETURNING cloudflare_status`)).rows[0]);
    expect(row).toEqual({ cloudflare_status: 'active' });
  });

  it('auch service_role kann eine Domain keinem fremden Mandanten zuordnen', async () => {
    await expectDenied('service_role',
      `INSERT INTO public.website_domains(project_id, tenant_id, domain) VALUES ($1, $2, 'www.mix.de')`, [ids.pA, ids.tB]);
    await expectDenied('service_role',
      `UPDATE public.website_domains SET tenant_id = $1 WHERE domain = 'www.verifiziert.de'`, [ids.tB]);
  });

  it('site_verified_custom_domains: nur verifiziert, eigenes Projekt, aktuelles Pages-Projekt', async () => {
    await domain(ids.pA, ids.tA, 'www.altes-projekt.de', { pages: 'rs-altes-projekt' });
    await domain(ids.pA, ids.tA, 'www.ohne-nachweis.de', { dns_validated: false });
    await domain(ids.pA, ids.tA, 'www.inaktiv.de', { is_active: false });
    await domain(ids.pA, ids.tA, 'app.realsync-sub.de', { domain_type: 'subdomain' });
    await domain(ids.pB, ids.tB, 'www.fremd.de', { pages: 'rs-projekt-b' });
    const rows = await as('service_role', null, async () =>
      (await q<{ domain: string }>(`SELECT domain FROM public.site_verified_custom_domains($1)`, [ids.pA])).rows);
    expect(rows.map((r) => r.domain)).toEqual(['www.verifiziert.de']);
    const other = await as('service_role', null, async () =>
      (await q<{ domain: string }>(`SELECT domain FROM public.site_verified_custom_domains($1)`, [ids.pB])).rows);
    expect(other.map((r) => r.domain)).toEqual(['www.fremd.de']);
  });

  it('site_verified_custom_domains ist fuer authenticated nicht ausfuehrbar', async () => {
    let err: { code?: string } | null = null;
    await as('authenticated', ids.uA, async () => {
      try {
        await q(`SELECT * FROM public.site_verified_custom_domains($1)`, [ids.pA]);
      } catch (e) {
        err = e as { code?: string };
      }
    });
    expect(err).not.toBeNull();
    expect(err!.code).toBe('42501');
  });

  it('Loeschen eines Projekts raeumt seine Domains weiter per CASCADE ab', async () => {
    await q(`DELETE FROM public.website_projects WHERE id = $1`, [ids.pA]);
    const { rowCount } = await q(`SELECT 1 FROM public.website_domains WHERE project_id = $1`, [ids.pA]);
    expect(rowCount).toBe(0);
  });
});
