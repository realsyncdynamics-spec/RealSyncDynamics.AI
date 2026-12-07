/**
 * P1-09 Löschkonzept für Anfragen (Migrationen 20261207191500 + 20261207191600)
 * gegen das voll migrierte Schema, unter echten Rollen (authenticated mit
 * JWT-Claims, service_role):
 *   - Frist je Eingang nur 30/60/90/180/365, Standard 180, nur Owner/Admin
 *   - delete_after serverseitig aus der Frist, nie aus dem Aufruf
 *   - Fristwechsel berechnet Bestand ab Eingang neu und wird protokolliert
 *   - Löschlauf und manuelle Löschung schreiben Prüfpfad ohne Inhalte
 *   - Status-RPC erkennt den eingeplanten pg_cron-Job
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeDb, openDb, requireDbOrFail, type DbCtx } from './db-helpers';

const d = requireDbOrFail('site-inquiry-retention') ? describe : describe.skip;

const SERVICE_CLAIMS = JSON.stringify({ sub: null, role: 'service_role' });

d('site_inquiries Löschkonzept (DB)', () => {
  let ctx: DbCtx | null = null;
  const ids = {} as {
    tA: string; tB: string; owner: string; editor: string; ownerB: string; pA: string; bA: string;
  };
  const q = <T extends Record<string, unknown> = Record<string, unknown>>(sql: string, p: unknown[] = []) =>
    ctx!.client.query<T>(sql, p);

  /**
   * Führt fn unter einer Rolle aus. Erfolgreiche Wirkung bleibt (RELEASE),
   * ein Fehler wird zurückgerollt und weitergereicht. Danach gilt wieder der
   * Testaufbau (Superuser mit service_role-Claims).
   */
  async function as<T>(role: 'authenticated' | 'service_role' | 'anon', sub: string | null, fn: () => Promise<T>): Promise<T> {
    const sp = `sp_${Math.random().toString(36).slice(2, 10)}`;
    await q(`SAVEPOINT ${sp}`);
    try {
      await q(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub, role })]);
      await q(`SET LOCAL ROLE ${role}`);
      const out = await fn();
      await q(`RESET ROLE`);
      await q(`RELEASE SAVEPOINT ${sp}`);
      await q(`SELECT set_config('request.jwt.claims', $1, true)`, [SERVICE_CLAIMS]);
      return out;
    } catch (err) {
      await q(`ROLLBACK TO SAVEPOINT ${sp}`);
      await q(`RESET ROLE`);
      throw err;
    }
  }

  async function sqlState(fn: () => Promise<unknown>): Promise<string | null> {
    try {
      await fn();
      return null;
    } catch (e) {
      return (e as { code?: string }).code ?? 'unknown';
    }
  }

  async function addInquiry(createdDaysAgo: number, extra: { deleteAfter?: string } = {}): Promise<string> {
    const { rows } = await q<{ id: string }>(
      `INSERT INTO public.site_inquiries
         (tenant_id, website_project_id, binding_id, form_ref, form_kind,
          contact_name, contact_email, message, created_at, delete_after)
       VALUES ($1, $2, $3, 'kontakt', 'contact-form', 'Erika Muster', 'erika@kunde.example',
               'Bitte um Rückruf', now() - make_interval(days => $4::int),
               COALESCE($5::timestamptz, now() + interval '9999 days'))
       RETURNING id`,
      [ids.tA, ids.pA, ids.bA, createdDaysAgo, extra.deleteAfter ?? null],
    );
    return rows[0]!.id;
  }

  async function events(type: string) {
    const { rows } = await q<{ payload: Record<string, unknown>; source: string; severity: string }>(
      `SELECT payload, source, severity FROM public.runtime_events
        WHERE tenant_id = $1 AND type = $2 ORDER BY tenant_seq`,
      [ids.tA, type],
    );
    return rows;
  }

  beforeEach(async () => {
    ctx = await openDb();
    await q(`SELECT set_config('request.jwt.claims', $1, true)`, [SERVICE_CLAIMS]);
    const tenant = async (n: string) =>
      (await q<{ id: string }>(`INSERT INTO public.tenants(name) VALUES ($1) RETURNING id`, [n])).rows[0]!.id;
    const user = async () =>
      (await q<{ id: string }>(`INSERT INTO auth.users(email) VALUES ($1) RETURNING id`, [
        `ret_${Date.now()}_${Math.random().toString(36).slice(2, 10)}@example.com`,
      ])).rows[0]!.id;
    ids.tA = await tenant(`ret-A-${Date.now()}`);
    ids.tB = await tenant(`ret-B-${Date.now()}`);
    ids.owner = await user();
    ids.editor = await user();
    ids.ownerB = await user();
    await q(
      `INSERT INTO public.memberships(tenant_id, user_id, role)
       VALUES ($1, $3, 'owner'), ($1, $4, 'editor'), ($2, $5, 'owner')`,
      [ids.tA, ids.tB, ids.owner, ids.editor, ids.ownerB],
    );
    ids.pA = (await q<{ id: string }>(
      `INSERT INTO public.website_projects(tenant_id, name, industry, status)
       VALUES ($1, 'Projekt A', 'dienstleister', 'live') RETURNING id`, [ids.tA],
    )).rows[0]!.id;
    ids.bA = (await q<{ id: string }>(
      `INSERT INTO public.site_inbox_bindings(tenant_id, website_project_id, enabled)
       VALUES ($1, $2, true) RETURNING id`, [ids.tA, ids.pA],
    )).rows[0]!.id;
  });
  afterEach(async () => { await closeDb(ctx); ctx = null; });

  it('Standardfrist 180 Tage; delete_after kommt aus der Frist, nicht vom Aufrufer', async () => {
    const { rows: b } = await q<{ retention_days: number }>(
      `SELECT retention_days FROM public.site_inbox_bindings WHERE id = $1`, [ids.bA]);
    expect(b[0]!.retention_days).toBe(180);

    // Über den echten Annahmeweg (service_role).
    const created = await as('service_role', null, () => q<{ outcome: string; inquiry_id: string }>(
      `SELECT * FROM public.submit_site_inquiry($1, NULL, 'kontakt', 'contact-form', 'N', 'n@kunde.example',
         NULL, 'Hallo', NULL, '{}'::jsonb, NULL, NULL, NULL, true)`, [ids.bA]));
    expect(created.rows[0]!.outcome).toBe('created');
    // Vergleich in SQL: Kalendertage unabhängig von Sommerzeit der Sitzung.
    const days = async (id: string, n: number) => (await q<{ ok: boolean }>(
      `SELECT delete_after = created_at + make_interval(days => $2::int) AS ok
         FROM public.site_inquiries WHERE id = $1`, [id, n])).rows[0]!.ok;
    expect(await days(created.rows[0]!.inquiry_id, 180)).toBe(true);

    // Ein mitgelieferter Wert wird überschrieben.
    const id = await addInquiry(0, { deleteAfter: '2999-01-01T00:00:00Z' });
    expect(await days(id, 180)).toBe(true);
  });

  it('nur erlaubte Fristen; nur Owner/Admin des Mandanten dürfen sie ändern', async () => {
    const bad = await sqlState(() => as('authenticated', ids.owner, () =>
      q(`UPDATE public.site_inbox_bindings SET retention_days = 45 WHERE id = $1`, [ids.bA]))));
    expect(bad).toBe('23514');

    // Editor desselben Mandanten und Owner eines fremden Mandanten: keine Wirkung.
    for (const u of [ids.editor, ids.ownerB]) {
      const res = await as('authenticated', u, async () => {
        try {
          return (await q(`UPDATE public.site_inbox_bindings SET retention_days = 30 WHERE id = $1`, [ids.bA])).rowCount;
        } catch (e) {
          return (e as { code?: string }).code;
        }
      });
      expect([0, '42501']).toContain(res);
    }
    const { rows } = await q<{ retention_days: number }>(
      `SELECT retention_days FROM public.site_inbox_bindings WHERE id = $1`, [ids.bA]);
    expect(rows[0]!.retention_days).toBe(180);
    expect(await events('site_inbox.retention_changed')).toHaveLength(0);

    for (const days of [30, 60, 90, 365, 180]) {
      await as('authenticated', ids.owner, () =>
        q(`UPDATE public.site_inbox_bindings SET retention_days = $2 WHERE id = $1`, [ids.bA, days]));
    }
    expect(await events('site_inbox.retention_changed')).toHaveLength(5);
  });

  it('Fristwechsel berechnet Bestand ab Eingang neu und protokolliert ohne Inhalte', async () => {
    const old = await addInquiry(60);
    const fresh = await addInquiry(1);
    await as('authenticated', ids.owner, () =>
      q(`UPDATE public.site_inbox_bindings SET retention_days = 30 WHERE id = $1`, [ids.bA]));

    const { rows } = await q<{ id: string; is30: boolean; due: boolean }>(
      `SELECT id, delete_after = created_at + interval '30 days' AS is30, delete_after <= now() AS due
         FROM public.site_inquiries WHERE binding_id = $1`, [ids.bA]);
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.get(old)!.is30).toBe(true);
    expect(byId.get(fresh)!.is30).toBe(true);
    expect(byId.get(old)!.due).toBe(true);
    expect(byId.get(fresh)!.due).toBe(false);

    const ev = await events('site_inbox.retention_changed');
    expect(ev).toHaveLength(1);
    expect(ev[0]!.source).toBe('site_inbox');
    expect(ev[0]!.payload).toEqual({
      binding_id: ids.bA,
      website_project_id: ids.pA,
      old_retention_days: 180,
      new_retention_days: 30,
      inquiries_recomputed: 2,
      inquiries_now_due: 1,
      actor_user_id: ids.owner,
    });
  });

  it('Löschlauf löscht nur Abgelaufenes und schreibt Prüfpfad ohne personenbezogene Inhalte', async () => {
    await addInquiry(200); // 180 Tage Standard → abgelaufen
    await addInquiry(190);
    const keep = await addInquiry(10);

    const n = await as('service_role', null, () =>
      q<{ n: number }>(`SELECT public.purge_expired_site_inquiries() AS n`));
    expect(n.rows[0]!.n).toBe(2);
    const { rows } = await q<{ id: string }>(`SELECT id FROM public.site_inquiries WHERE binding_id = $1`, [ids.bA]);
    expect(rows.map((r) => r.id)).toEqual([keep]);

    const ev = await events('site_inbox.inquiries_deleted');
    expect(ev).toHaveLength(1);
    expect(ev[0]!.payload).toEqual({
      trigger: 'retention_schedule',
      count: 2,
      binding_id: ids.bA,
      website_project_id: ids.pA,
    });
    const text = JSON.stringify(ev);
    expect(text).not.toMatch(/Erika|erika@|Rückruf/);

    // Nichts Abgelaufenes → kein Leereintrag.
    await as('service_role', null, () => q(`SELECT public.purge_expired_site_inquiries()`));
    expect(await events('site_inbox.inquiries_deleted')).toHaveLength(1);
  });

  it('manuelle Löschung nur durch Owner/Admin, protokolliert mit handelnder Person', async () => {
    const id = await addInquiry(3);
    const denied = await as('authenticated', ids.editor, async () =>
      (await q(`DELETE FROM public.site_inquiries WHERE id = $1`, [id])).rowCount);
    expect(denied).toBe(0);
    expect(await events('site_inbox.inquiries_deleted')).toHaveLength(0);

    const ok = await as('authenticated', ids.owner, async () =>
      (await q(`DELETE FROM public.site_inquiries WHERE id = $1`, [id])).rowCount);
    expect(ok).toBe(1);
    const ev = await events('site_inbox.inquiries_deleted');
    expect(ev).toHaveLength(1);
    expect(ev[0]!.payload).toEqual({
      trigger: 'manual',
      count: 1,
      binding_id: ids.bA,
      website_project_id: ids.pA,
      actor_user_id: ids.owner,
    });
  });

  it('interne Funktionen sind für Clients gesperrt; Status-RPC nur für angemeldete Nutzer', async () => {
    for (const fn of [
      'SELECT public.purge_expired_site_inquiries()',
      `SELECT public.site_inbox_audit('${ids.tA}'::uuid, 'site_inbox.x', '{}'::jsonb)`,
    ]) {
      expect(await sqlState(() => as('authenticated', ids.owner, () => q(fn)))).toBe('42501');
    }
    expect(await sqlState(() => as('anon', null, () =>
      q(`SELECT * FROM public.site_inquiry_retention_status()`)))).toBe('42501');

    const st = await as('authenticated', ids.editor, () =>
      q<{ auto_purge_scheduled: boolean; schedule: string | null }>(`SELECT * FROM public.site_inquiry_retention_status()`));
    expect(st.rows[0]).toMatchObject({ auto_purge_scheduled: true, schedule: '41 3 * * *' });
  });

  it('Cron-Job ruft den Löschlauf täglich auf; ohne Job meldet der Status „nicht eingeplant“', async () => {
    const { rows } = await q<{ schedule: string; command: string }>(
      `SELECT schedule, command FROM cron.job WHERE jobname = 'site-inquiry-retention-daily'`);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.schedule).toBe('41 3 * * *');
    expect(rows[0]!.command).toContain('public.purge_expired_site_inquiries()');

    await q(`SELECT cron.unschedule('site-inquiry-retention-daily')`);
    const st = await as('authenticated', ids.owner, () =>
      q<{ auto_purge_scheduled: boolean }>(`SELECT * FROM public.site_inquiry_retention_status()`));
    expect(st.rows[0]!.auto_purge_scheduled).toBe(false);
  });

  it('Löschung über Projekt-Kaskade wird als cascade protokolliert', async () => {
    await addInquiry(2);
    await q(`DELETE FROM public.website_projects WHERE id = $1`, [ids.pA]);
    const ev = await events('site_inbox.inquiries_deleted');
    expect(ev).toHaveLength(1);
    expect(ev[0]!.payload).toMatchObject({ trigger: 'cascade', count: 1 });
  });
});
