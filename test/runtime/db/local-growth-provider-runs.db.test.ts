/**
 * S-3 Local Growth: Provider-Läufe, Budget-Reservierung und Ergebnisse gegen
 * echtes PostgreSQL. Migration 20261214130000_local_growth_provider_runs.sql.
 *
 * Abnahme (Auftrag S-3, Freigabe E-LG-6):
 *   L1  Reservierung vor dem Aufruf; gleicher request_hash → duplicate
 *   L2  fehlgeschlagener Lauf blockiert die Wiederholung nicht
 *   L3  Lauf- und Monatsbudget (Summe aus lg_provider_runs, je Provider)
 *   L4  verwaiste Reservierungen → abandoned, Kosten bleiben gebucht
 *   L5  Vormonat zählt nicht; Mindestabstand → rate_limited
 *   L6  finish schreibt Ergebnisse mit tenant/run aus dem Lauf, NULL bleibt NULL
 *   L7  RLS: nur eigener Mandant lesbar, Schreiben/RPC nur service_role
 *   L8  parallele Reservierungen überziehen das Monatsbudget nicht
 *
 * Läuft in CI (Migration validation, REQUIRE_DB_TESTS=1) gegen das voll
 * migrierte Schema. Parallelitätstest nutzt eigene Sitzungen und räumt auf.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { Client } from 'pg';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeDb, getDbUrl, openDb, requireDbOrFail, type DbCtx } from './db-helpers';

const MIGRATION = join(__dirname, '../../../supabase/migrations/20261214130000_local_growth_provider_runs.sql');
const ROLLBACK = join(__dirname, '../../../supabase/rollback/20261214130000_local_growth_provider_runs.sql');
const sql = readFileSync(MIGRATION, 'utf8');
const SERVER_CLAIMS = { role: 'service_role' };
const KW_ENDPOINT = '/v3/keywords_data/google_ads/search_volume/live';

const hash = (s: string) => createHash('sha256').update(s).digest('hex');

describe('S-3 / SQL-Vertrag (statisch)', () => {
  it('nur additiv: kein DROP TABLE, kein DELETE, kein ALTER fremder Tabellen, kein Cron', () => {
    expect(sql).not.toMatch(/DROP\s+TABLE/i);
    expect(sql).not.toMatch(/DELETE\s+FROM/i);
    expect(sql).not.toMatch(/ALTER\s+TABLE\s+public\.(?!lg_)/i);
    expect(sql).not.toMatch(/cron\.schedule/);
  });

  it('RLS auf allen drei Tabellen, Schreiben nur service_role', () => {
    for (const t of ['lg_provider_runs', 'lg_keyword_metrics', 'lg_serp_snapshots']) {
      expect(sql).toContain(`ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;`);
      expect(sql).toContain(`REVOKE ALL ON public.${t} FROM PUBLIC, anon, authenticated;`);
      expect(sql).toContain(`GRANT SELECT ON public.${t} TO authenticated;`);
      expect(sql).toMatch(new RegExp(`ON public\\.${t} FOR SELECT TO authenticated\\s+USING \\(public\\.is_tenant_member\\(tenant_id\\)\\)`));
    }
  });

  it('RPCs nur für service_role; Sperre je Provider VOR dem Lesen der Monatssumme', () => {
    for (const fn of ['lg_reserve_provider_run', 'lg_finish_provider_run']) {
      expect(sql).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${fn}\\([^)]*\\)\\s+FROM PUBLIC, anon, authenticated;`));
      expect(sql).toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${fn}\\([^)]*\\)\\s+TO service_role;`));
    }
    const reserve = sql.slice(sql.indexOf('CREATE OR REPLACE FUNCTION public.lg_reserve_provider_run('), sql.indexOf('CREATE OR REPLACE FUNCTION public.lg_finish_provider_run('));
    const lock = reserve.indexOf('pg_advisory_xact_lock(');
    expect(lock).toBeGreaterThan(-1);
    expect(lock).toBeLessThan(reserve.indexOf('SUM('));
    expect(lock).toBeLessThan(reserve.indexOf('INSERT INTO public.lg_provider_runs'));
  });

  it('Messwerte ohne Default 0; Rollback-Datei vorhanden', () => {
    expect(sql).not.toMatch(/(search_volume|cpc_usd|competition_index|competition)\s+[A-Z(),0-9]+[^\n]*DEFAULT\s+0/i);
    expect(readFileSync(ROLLBACK, 'utf8')).toContain('DROP TABLE IF EXISTS public.lg_provider_runs;');
  });
});

const d = requireDbOrFail('local-growth-provider-runs') ? describe : describe.skip;

interface ReserveRow { outcome: string; run_id: string | null; existing_status: string | null; month_spent_usd: string }

async function fixtureTenant(client: Client): Promise<{ tenantId: string; userId: string }> {
  const t = await client.query<{ id: string }>(`INSERT INTO public.tenants (name) VALUES ($1) RETURNING id`, [`lg_s3_${randomUUID().slice(0, 8)}`]);
  const u = await client.query<{ id: string }>(`INSERT INTO auth.users (email) VALUES ($1) RETURNING id`, [`lg_s3_${randomUUID()}@example.com`]);
  await client.query(`INSERT INTO public.memberships (tenant_id, user_id, role) VALUES ($1, $2, 'owner')`, [t.rows[0]!.id, u.rows[0]!.id]);
  return { tenantId: t.rows[0]!.id, userId: u.rows[0]!.id };
}

function reserveSql(client: Client, a: { tenant: string; hash: string; reserved: number; run?: number; month?: number; interval?: number; stale?: number; user?: string | null }) {
  return client.query<ReserveRow>(
    `SELECT * FROM public.lg_reserve_provider_run($1, 'dataforseo', 'keywords', $2, $3, $4, $5, $6, $7, $8, $9)`,
    [a.tenant, KW_ENDPOINT, a.hash, a.reserved, a.run ?? 1, a.month ?? 10, a.user ?? null, a.interval ?? 0, a.stale ?? 600],
  );
}

d('S-3 / Reservierung, Budget, Ergebnisse (echtes PostgreSQL)', () => {
  let ctx: DbCtx;
  beforeEach(async () => {
    ctx = await openDb();
    // Isolation vom Bestand: Monatssumme ist je Provider global.
    await ctx.client.query(`DELETE FROM public.lg_provider_runs WHERE provider = 'dataforseo'`);
  });
  afterEach(async () => closeDb(ctx));

  const asServer = <T>(fn: () => Promise<T>) => ctx.withClaims(SERVER_CLAIMS, fn);

  it('L1/L2: reserved → duplicate; nach failed wieder reservierbar', async () => {
    const { tenantId } = await fixtureTenant(ctx.client);
    const h = hash('l1');
    const first = await asServer(() => reserveSql(ctx.client, { tenant: tenantId, hash: h, reserved: 0.09 }));
    expect(first.rows[0]).toMatchObject({ outcome: 'reserved' });
    const runId = first.rows[0]!.run_id!;
    const dup = await asServer(() => reserveSql(ctx.client, { tenant: tenantId, hash: h, reserved: 0.09 }));
    expect(dup.rows[0]).toMatchObject({ outcome: 'duplicate', run_id: runId, existing_status: 'reserved' });

    const fin = await asServer(() => ctx.client.query(
      `SELECT public.lg_finish_provider_run($1, $2, 'failed', 0.09, 'reservation_fallback', 'http_503', '[]'::jsonb, '[]'::jsonb) AS ok`,
      [runId, tenantId],
    ));
    expect(fin.rows[0].ok).toBe(true);
    const again = await asServer(() => reserveSql(ctx.client, { tenant: tenantId, hash: h, reserved: 0.09 }));
    expect(again.rows[0]!.outcome).toBe('reserved');
    expect(Number(again.rows[0]!.month_spent_usd)).toBeCloseTo(0.09, 6);
  });

  it('L3: Laufbudget und Monatsbudget (offene Reservierung zählt mit)', async () => {
    const { tenantId } = await fixtureTenant(ctx.client);
    expect((await asServer(() => reserveSql(ctx.client, { tenant: tenantId, hash: hash('a'), reserved: 0.2, run: 0.1 }))).rows[0]!.outcome).toBe('budget_exceeded_run');
    expect((await asServer(() => reserveSql(ctx.client, { tenant: tenantId, hash: hash('b'), reserved: 0.09, month: 0.1 }))).rows[0]!.outcome).toBe('reserved');
    const over = await asServer(() => reserveSql(ctx.client, { tenant: tenantId, hash: hash('c'), reserved: 0.09, month: 0.1 }));
    expect(over.rows[0]).toMatchObject({ outcome: 'budget_exceeded_month' });
    expect(Number(over.rows[0]!.month_spent_usd)).toBeCloseTo(0.09, 6);
  });

  it('L4/L5: verwaist → abandoned mit Kosten; Vormonat zählt nicht; Mindestabstand', async () => {
    const { tenantId } = await fixtureTenant(ctx.client);
    const r = await asServer(() => reserveSql(ctx.client, { tenant: tenantId, hash: hash('stale'), reserved: 0.05 }));
    await ctx.client.query(`UPDATE public.lg_provider_runs SET started_at = now() - interval '1 hour' WHERE id = $1`, [r.rows[0]!.run_id]);
    const next = await asServer(() => reserveSql(ctx.client, { tenant: tenantId, hash: hash('stale'), reserved: 0.05, stale: 600 }));
    expect(next.rows[0]!.outcome).toBe('reserved');
    const old = await ctx.client.query(`SELECT status, cost_usd, error_code FROM public.lg_provider_runs WHERE id = $1`, [r.rows[0]!.run_id]);
    expect(old.rows[0]).toMatchObject({ status: 'abandoned', error_code: 'stale_reservation' });
    expect(Number(old.rows[0].cost_usd)).toBeCloseTo(0.05, 6);

    await ctx.client.query(`UPDATE public.lg_provider_runs SET started_at = date_trunc('month', now()) - interval '1 day'`);
    const fresh = await asServer(() => reserveSql(ctx.client, { tenant: tenantId, hash: hash('new-month'), reserved: 0.05, month: 0.06, interval: 5000 }));
    expect(fresh.rows[0]).toMatchObject({ outcome: 'reserved' });
    expect(Number(fresh.rows[0]!.month_spent_usd)).toBe(0);
    const tooSoon = await asServer(() => reserveSql(ctx.client, { tenant: tenantId, hash: hash('soon'), reserved: 0.001, interval: 5000 }));
    expect(tooSoon.rows[0]!.outcome).toBe('rate_limited');
  });

  it('L6: finish übernimmt tenant/run aus dem Lauf, NULL bleibt NULL, nur einmal', async () => {
    const a = await fixtureTenant(ctx.client);
    const b = await fixtureTenant(ctx.client);
    const r = await asServer(() => reserveSql(ctx.client, { tenant: a.tenantId, hash: hash('l6'), reserved: 0.09 }));
    const runId = r.rows[0]!.run_id!;
    const rows = [
      { tenant_id: b.tenantId, keyword: 'gartenpflege testort', location_code: 1000001, location_name: null, language: 'de', search_volume: null, cpc_usd: null, competition: null, competition_index: null, monthly_searches: null, source: 'dataforseo:google_ads', collected_at: '2026-12-14T12:00:00Z' },
      { keyword: 'entrümpelung testort', location_code: 1000001, location_name: null, language: 'de', search_volume: 0, cpc_usd: 1.5, competition: 'LOW', competition_index: 12, monthly_searches: [{ year: 2026, month: 11, search_volume: null }], source: 'dataforseo:google_ads', collected_at: '2026-12-14T12:00:00Z' },
    ];
    const wrongTenant = await asServer(() => ctx.client.query(
      `SELECT public.lg_finish_provider_run($1, $2, 'succeeded', 0.075, 'response', NULL, $3::jsonb, '[]'::jsonb) AS ok`,
      [runId, b.tenantId, JSON.stringify(rows)],
    ));
    expect(wrongTenant.rows[0].ok).toBe(false);
    const ok = await asServer(() => ctx.client.query(
      `SELECT public.lg_finish_provider_run($1, $2, 'succeeded', 0.075, 'response', NULL, $3::jsonb, '[]'::jsonb) AS ok`,
      [runId, a.tenantId, JSON.stringify(rows)],
    ));
    expect(ok.rows[0].ok).toBe(true);
    const stored = await ctx.client.query(
      `SELECT tenant_id, run_id, keyword, search_volume, cpc_usd, competition, monthly_searches FROM public.lg_keyword_metrics WHERE run_id = $1 ORDER BY keyword`,
      [runId],
    );
    expect(stored.rows).toHaveLength(2);
    for (const row of stored.rows) expect(row).toMatchObject({ tenant_id: a.tenantId, run_id: runId });
    expect(stored.rows[0]).toMatchObject({ keyword: 'entrümpelung testort', search_volume: '0', competition: 'LOW' });
    expect(stored.rows[1]).toMatchObject({ keyword: 'gartenpflege testort', search_volume: null, cpc_usd: null, competition: null, monthly_searches: null });
    const run = await ctx.client.query(`SELECT status, cost_usd, cost_basis FROM public.lg_provider_runs WHERE id = $1`, [runId]);
    expect(run.rows[0]).toMatchObject({ status: 'succeeded', cost_basis: 'response' });
    expect(Number(run.rows[0].cost_usd)).toBeCloseTo(0.075, 6);
    const twice = await asServer(() => ctx.client.query(
      `SELECT public.lg_finish_provider_run($1, $2, 'succeeded', 0, 'response', NULL, $3::jsonb, '[]'::jsonb) AS ok`,
      [runId, a.tenantId, JSON.stringify(rows)],
    ));
    expect(twice.rows[0].ok).toBe(false);
  });

  it('L7: RLS — Mitglied liest nur eigenen Mandanten; kein Schreiben, keine RPC für authenticated', async () => {
    const a = await fixtureTenant(ctx.client);
    const b = await fixtureTenant(ctx.client);
    await asServer(() => reserveSql(ctx.client, { tenant: a.tenantId, hash: hash('ra'), reserved: 0.01 }));
    await asServer(() => reserveSql(ctx.client, { tenant: b.tenantId, hash: hash('rb'), reserved: 0.01 }));

    const seen = await ctx.withClaims({ sub: a.userId, role: 'authenticated' }, () =>
      ctx.client.query<{ tenant_id: string }>(`SELECT tenant_id FROM public.lg_provider_runs`));
    expect(seen.rows.map((r) => r.tenant_id)).toEqual([a.tenantId]);

    await expect(ctx.withClaims({ sub: a.userId, role: 'authenticated' }, () => ctx.client.query(
      `INSERT INTO public.lg_provider_runs (tenant_id, provider, operation, endpoint, reserved_usd, request_hash) VALUES ($1, 'dataforseo', 'keywords', $2, 0, $3)`,
      [a.tenantId, KW_ENDPOINT, hash('x')],
    ))).rejects.toThrow(/permission denied/);
    await expect(ctx.withClaims({ sub: a.userId, role: 'authenticated' }, () =>
      ctx.client.query(`UPDATE public.lg_provider_runs SET cost_usd = 0 WHERE tenant_id = $1`, [a.tenantId]))).rejects.toThrow(/permission denied/);
    await expect(ctx.withClaims({ sub: a.userId, role: 'authenticated' }, () =>
      reserveSql(ctx.client, { tenant: a.tenantId, hash: hash('y'), reserved: 0 }))).rejects.toThrow(/permission denied/);
    await expect(ctx.withClaims({ sub: a.userId, role: 'authenticated' }, () =>
      ctx.client.query(`SELECT tenant_id FROM public.lg_keyword_metrics`))).resolves.toBeDefined();
  });
});

d('S-3 / parallele Reservierungen (eigene Sitzungen)', () => {
  it('L8: 8 parallele Reservierungen bei Platz für eine → genau eine reserviert', async () => {
    const url = getDbUrl()!;
    const admin = new Client({ connectionString: url });
    await admin.connect();
    const sessions: Client[] = [];
    let tenantId: string | null = null;
    let userId: string | null = null;
    try {
      await admin.query(`DELETE FROM public.lg_provider_runs WHERE provider = 'dataforseo'`);
      ({ tenantId, userId } = await fixtureTenant(admin));
      for (let i = 0; i < 8; i++) {
        const c = new Client({ connectionString: url });
        await c.connect();
        await c.query(`SELECT set_config('request.jwt.claims', $1, false)`, [JSON.stringify(SERVER_CLAIMS)]);
        await c.query('SET ROLE service_role');
        sessions.push(c);
      }
      const results = await Promise.all(sessions.map((s, i) => reserveSql(s, { tenant: tenantId!, hash: hash(`par-${i}`), reserved: 0.09, month: 0.1 })));
      const outcomes = results.map((r) => r.rows[0]!.outcome);
      expect(outcomes.filter((o) => o === 'reserved')).toHaveLength(1);
      expect(outcomes.filter((o) => o === 'budget_exceeded_month')).toHaveLength(7);
    } finally {
      await Promise.all(sessions.map((s) => s.end().catch(() => {})));
      if (tenantId) {
        await admin.query(`DELETE FROM public.lg_provider_runs WHERE tenant_id = $1`, [tenantId]);
        await admin.query(`DELETE FROM public.memberships WHERE tenant_id = $1`, [tenantId]);
        await admin.query(`DELETE FROM public.tenants WHERE id = $1`, [tenantId]);
      }
      if (userId) await admin.query(`DELETE FROM auth.users WHERE id = $1`, [userId]);
      await admin.end();
    }
  });
});
