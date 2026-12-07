/**
 * website_projects: Veroeffentlichungsspalten nur serverseitig schreibbar
 * (Migration 20261207153000, Befund aus der Sicherheitspruefung zu PR #2599).
 *
 * Geprueft unter echten Rollen (authenticated mit JWT-Claims, service_role).
 * Laeuft nur mit gesetztem TEST_DB_URL gegen das voll migrierte Schema.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeDb, getDbUrl, openDb, type DbCtx } from './db-helpers';

const dbUrl = getDbUrl();
if (!dbUrl && process.env.REQUIRE_DB_TESTS === '1') {
  describe('website_projects publish guard', () => {
    it('TEST_DB_URL muss gesetzt sein, wenn REQUIRE_DB_TESTS=1', () => {
      throw new Error('REQUIRE_DB_TESTS=1, aber TEST_DB_URL fehlt.');
    });
  });
}
const d = dbUrl ? describe : describe.skip;

const GUARD = /nur serverseitig schreibbar|nur als draft angelegt|darf nicht geaendert werden/;

d('website_projects: Veroeffentlichungsspalten nur serverseitig', () => {
  let ctx: DbCtx | null = null;
  const ids = {} as { tA: string; tB: string; uA: string; pA: string };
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

  async function expectGuardDenied(role: 'authenticated', sql: string, params: unknown[] = []): Promise<void> {
    let err: { code?: string; message?: string } | null = null;
    await as(role, ids.uA, async () => {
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

  beforeEach(async () => {
    ctx = await openDb();
    const tenant = async (n: string) =>
      (await q<{ id: string }>(`INSERT INTO public.tenants(name) VALUES ($1) RETURNING id`, [n])).rows[0]!.id;
    ids.tA = await tenant(`wp-A-${Date.now()}`);
    ids.tB = await tenant(`wp-B-${Date.now()}`);
    ids.uA = (await q<{ id: string }>(`INSERT INTO auth.users(email) VALUES ($1) RETURNING id`, [
      `wp_${Date.now()}_${Math.random().toString(36).slice(2, 10)}@example.com`,
    ])).rows[0]!.id;
    // Mitglied in beiden Mandanten: deckt den Umzug per tenant_id ab.
    // Rolle 'admin': erlaubt sowohl im voll migrierten Schema
    // (memberships_role_check aus 20260621000000) als auch im lokalen Bootstrap.
    // Auch ein Admin darf die Spalten nicht direkt setzen — Veroeffentlichung
    // laeuft nur ueber siteos/publish-production (service_role).
    await q(`INSERT INTO public.memberships(tenant_id, user_id, role) VALUES ($1,$3,'admin'),($2,$3,'admin')`,
      [ids.tA, ids.tB, ids.uA]);
    // Als Superuser angelegt (Testaufbau): ein bereits veroeffentlichtes Projekt.
    ids.pA = (await q<{ id: string }>(
      `INSERT INTO public.website_projects(tenant_id, name, industry, status, deployment_url, preview_url, configuration)
       VALUES ($1, 'Projekt A', 'dienstleister', 'preview', NULL, 'https://preview.example.pages.dev',
               '{"theme":"dark","siteos_slug":"projekt-a","siteos_cloudflare_project_name":"rs-projekt-a"}'::jsonb)
       RETURNING id`, [ids.tA],
    )).rows[0]!.id;
  });
  afterEach(async () => { await closeDb(ctx); ctx = null; });

  it('Trigger ist angelegt, SECURITY INVOKER und mit gesetztem search_path', async () => {
    const { rows } = await q<{ tgname: string; prosecdef: boolean; proconfig: string[] | null }>(
      `SELECT t.tgname, p.prosecdef, p.proconfig
         FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
        WHERE t.tgrelid = 'public.website_projects'::regclass
          AND t.tgname = 'website_projects_guard_publish_columns'`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.prosecdef).toBe(false);
    expect((rows[0]!.proconfig ?? []).join(',')).toMatch(/search_path=/);
  });

  it('Client-Pfad TenantCustomDomainPanel: INSERT als draft bleibt erlaubt', async () => {
    const n = await as('authenticated', ids.uA, async () =>
      (await q(`INSERT INTO public.website_projects(tenant_id, name, industry, status)
                VALUES ($1, 'Neu', 'dienstleister', 'draft') RETURNING id`, [ids.tA])).rowCount);
    expect(n).toBe(1);
  });

  it('INSERT ohne status (Default draft) bleibt erlaubt', async () => {
    const n = await as('authenticated', ids.uA, async () =>
      (await q(`INSERT INTO public.website_projects(tenant_id, name, industry)
                VALUES ($1, 'Neu', 'dienstleister') RETURNING id`, [ids.tA])).rowCount);
    expect(n).toBe(1);
  });

  it('INSERT direkt als live wird abgelehnt', async () => {
    await expectGuardDenied('authenticated',
      `INSERT INTO public.website_projects(tenant_id, name, industry, status) VALUES ($1, 'X', 'dienstleister', 'live')`,
      [ids.tA]);
  });

  it('INSERT mit deployment_url / preview_url / cloudflare_project_id / compliance_score wird abgelehnt', async () => {
    for (const col of ['deployment_url', 'preview_url', 'cloudflare_project_id']) {
      await expectGuardDenied('authenticated',
        `INSERT INTO public.website_projects(tenant_id, name, industry, status, ${col})
         VALUES ($1, 'X', 'dienstleister', 'draft', 'https://evil.example')`, [ids.tA]);
    }
    await expectGuardDenied('authenticated',
      `INSERT INTO public.website_projects(tenant_id, name, industry, compliance_score)
       VALUES ($1, 'X', 'dienstleister', 100)`, [ids.tA]);
  });

  it('INSERT mit configuration.siteos_* wird abgelehnt, andere Konfiguration nicht', async () => {
    await expectGuardDenied('authenticated',
      `INSERT INTO public.website_projects(tenant_id, name, industry, configuration)
       VALUES ($1, 'X', 'dienstleister', '{"siteos_last_preview":{"deployment_id":"x"}}'::jsonb)`, [ids.tA]);
    const n = await as('authenticated', ids.uA, async () =>
      (await q(`INSERT INTO public.website_projects(tenant_id, name, industry, configuration)
                VALUES ($1, 'X', 'dienstleister', '{"theme":"light"}'::jsonb)`, [ids.tA])).rowCount);
    expect(n).toBe(1);
  });

  it('UPDATE von Inhaltsspalten bleibt fuer Mitglieder erlaubt', async () => {
    const n = await as('authenticated', ids.uA, async () =>
      (await q(`UPDATE public.website_projects
                   SET name = 'Neu', description = 'Text',
                       configuration = configuration || '{"theme":"light"}'::jsonb
                 WHERE id = $1`, [ids.pA])).rowCount);
    expect(n).toBe(1);
  });

  it('UPDATE mit unveraenderten Werten der geschuetzten Spalten bleibt erlaubt', async () => {
    const n = await as('authenticated', ids.uA, async () =>
      (await q(`UPDATE public.website_projects
                   SET status = status, deployment_url = deployment_url, configuration = configuration
                 WHERE id = $1`, [ids.pA])).rowCount);
    expect(n).toBe(1);
  });

  it('UPDATE status=live ohne Veroeffentlichung wird abgelehnt', async () => {
    await expectGuardDenied('authenticated',
      `UPDATE public.website_projects SET status = 'live' WHERE id = $1`, [ids.pA]);
  });

  it('UPDATE deployment_url / preview_url / cloudflare_project_id / last_deployed_at wird abgelehnt', async () => {
    await expectGuardDenied('authenticated',
      `UPDATE public.website_projects SET deployment_url = 'https://evil.example' WHERE id = $1`, [ids.pA]);
    await expectGuardDenied('authenticated',
      `UPDATE public.website_projects SET preview_url = NULL WHERE id = $1`, [ids.pA]);
    await expectGuardDenied('authenticated',
      `UPDATE public.website_projects SET cloudflare_project_id = 'fremd' WHERE id = $1`, [ids.pA]);
    await expectGuardDenied('authenticated',
      `UPDATE public.website_projects SET last_deployed_at = now() WHERE id = $1`, [ids.pA]);
  });

  it('UPDATE von configuration.siteos_* wird abgelehnt (aendern, entfernen, Nicht-Objekt)', async () => {
    await expectGuardDenied('authenticated',
      `UPDATE public.website_projects
          SET configuration = jsonb_set(configuration, '{siteos_cloudflare_project_name}', '"fremdes-projekt"')
        WHERE id = $1`, [ids.pA]);
    await expectGuardDenied('authenticated',
      `UPDATE public.website_projects SET configuration = configuration - 'siteos_slug' WHERE id = $1`, [ids.pA]);
    await expectGuardDenied('authenticated',
      `UPDATE public.website_projects SET configuration = '[]'::jsonb WHERE id = $1`, [ids.pA]);
  });

  it('UPDATE von tenant_id wird abgelehnt, auch wenn das Mitglied in beiden Mandanten ist', async () => {
    await expectGuardDenied('authenticated',
      `UPDATE public.website_projects SET tenant_id = $2 WHERE id = $1`, [ids.pA, ids.tB]);
  });

  it('service_role (Edge Function publish-production) darf veroeffentlichen', async () => {
    const row = await as('service_role', null, async () =>
      (await q<{ status: string; deployment_url: string }>(
        `UPDATE public.website_projects
            SET status = 'live', deployment_url = 'https://projekt-a.pages.dev', last_deployed_at = now(),
                cloudflare_project_id = 'cf-1',
                configuration = configuration || '{"siteos_last_production":{"deployment_id":"d1"}}'::jsonb
          WHERE id = $1 RETURNING status, deployment_url`, [ids.pA])).rows[0]);
    expect(row).toEqual({ status: 'live', deployment_url: 'https://projekt-a.pages.dev' });
  });

  it('service_role (project-bind) darf mit configuration.siteos_* anlegen', async () => {
    const n = await as('service_role', null, async () =>
      (await q(`INSERT INTO public.website_projects(tenant_id, name, industry, status, configuration)
                VALUES ($1, 'Bind', 'dienstleister', 'draft', '{"siteos_slug":"bind"}'::jsonb)`, [ids.tA])).rowCount);
    expect(n).toBe(1);
  });
});
