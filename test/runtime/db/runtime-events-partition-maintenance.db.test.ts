/**
 * OPS-01 — Partitionspflege für den Prüfpfad `runtime_events` (DB-Integration).
 *
 * Migration 20261207204100: `runtime_events_ensure_future_partitions(int)`
 * hält den laufenden + die nächsten 12 Monate (UTC) als Partition vor, ein
 * täglicher pg_cron-Job ruft sie auf. Ohne das scheitern INSERTs, sobald der
 * Monat keine Partition hat (keine DEFAULT-Partition).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  closeDb,
  createTenantWithMember,
  getDbUrl,
  openDb,
  type DbCtx,
} from './db-helpers';

const skip = !getDbUrl();
const d = skip ? describe.skip : describe;

const FN = 'public.runtime_events_ensure_future_partitions(integer)';
const JOB = 'runtime-events-partition-maintenance-daily';

function monthSuffix(offset: number): string {
  const now = new Date();
  const m = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1));
  return m.toISOString().slice(0, 7).replace('-', '');
}

d('OPS-01 / runtime_events Partitionspflege (DB)', () => {
  let ctx: DbCtx | null = null;
  beforeEach(async () => { ctx = await openDb(); });
  afterEach(async () => { await closeDb(ctx); ctx = null; });

  async function partitionNames(): Promise<Set<string>> {
    const r = await ctx!.client.query<{ relname: string }>(`
      SELECT c.relname
        FROM pg_inherits i
        JOIN pg_class c ON c.oid = i.inhrelid
       WHERE i.inhparent = 'public.runtime_events'::regclass
    `);
    return new Set(r.rows.map((x) => x.relname));
  }

  it('nach der Migration sind der laufende und die naechsten 12 Monate partitioniert', async () => {
    // Erst sicherstellen (Monatswechsel seit Migrationslauf), dann pruefen.
    await ctx!.client.query(`SELECT public.runtime_events_ensure_future_partitions(12)`);
    const names = await partitionNames();
    for (let m = 0; m <= 12; m++) {
      expect(names.has(`runtime_events_${monthSuffix(m)}`)).toBe(true);
    }
  });

  it('ist idempotent: zweiter Aufruf legt nichts an und wirft nicht', async () => {
    await ctx!.client.query(`SELECT public.runtime_events_ensure_future_partitions(12)`);
    const before = (await partitionNames()).size;
    const r = await ctx!.client.query<{ n: number }>(
      `SELECT public.runtime_events_ensure_future_partitions(12) AS n`,
    );
    expect(r.rows[0]!.n).toBe(0);
    expect((await partitionNames()).size).toBe(before);
  });

  it('legt fehlende Monate an (Horizont 14) und aktiviert RLS auf der neuen Partition', async () => {
    const r = await ctx!.client.query<{ n: number }>(
      `SELECT public.runtime_events_ensure_future_partitions(14) AS n`,
    );
    expect(r.rows[0]!.n).toBeGreaterThanOrEqual(1);
    const rls = await ctx!.client.query<{ relrowsecurity: boolean }>(
      `SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass($1)`,
      [`public.runtime_events_${monthSuffix(14)}`],
    );
    expect(rls.rows[0]!.relrowsecurity).toBe(true);
  });

  it('INSERT in Monat +12 landet in der passenden Partition', async () => {
    const { tenantId } = await createTenantWithMember(ctx!);
    const now = new Date();
    const ts = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 12, 15));
    const r = await ctx!.client.query<{ relname: string }>(`
      WITH inserted AS (
        INSERT INTO public.runtime_events
          (tenant_id, type, severity, source, review_status, payload, ts)
        VALUES ($1, 'ops01.partition', 'info', 'integration-test', 'auto',
                '{}'::jsonb, $2::timestamptz)
        RETURNING tableoid
      )
      SELECT tableoid::regclass::text AS relname FROM inserted
    `, [tenantId, ts.toISOString()]);
    expect(r.rows[0]!.relname).toContain(`runtime_events_${monthSuffix(12)}`);
  });

  it('weist ungueltige Horizonte ab (22023)', async () => {
    for (const bad of [-1, 37]) {
      await ctx!.client.query('SAVEPOINT bad_arg');
      await expect(
        ctx!.client.query(`SELECT public.runtime_events_ensure_future_partitions($1)`, [bad]),
      ).rejects.toMatchObject({ code: '22023' });
      await ctx!.client.query('ROLLBACK TO SAVEPOINT bad_arg');
    }
  });

  it('ist nur fuer service_role ausfuehrbar, nicht fuer anon/authenticated/PUBLIC', async () => {
    const r = await ctx!.client.query<{ role: string; ok: boolean }>(`
      SELECT r AS role, has_function_privilege(r, '${FN}', 'EXECUTE') AS ok
        FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) AS r
    `);
    const byRole = Object.fromEntries(r.rows.map((x) => [x.role, x.ok]));
    expect(byRole).toEqual({ anon: false, authenticated: false, service_role: true });

    const sec = await ctx!.client.query<{ prosecdef: boolean; proconfig: string[] }>(
      `SELECT prosecdef, proconfig FROM pg_proc WHERE oid = '${FN}'::regprocedure`,
    );
    expect(sec.rows[0]!.prosecdef).toBe(true);
    expect(sec.rows[0]!.proconfig).toEqual(
      expect.arrayContaining(['search_path=public, pg_temp', 'TimeZone=UTC']),
    );
  });

  it('authenticated wird beim Aufruf abgewiesen (42501)', async () => {
    const { userId } = await createTenantWithMember(ctx!);
    await expect(
      ctx!.withClaims({ sub: userId }, () =>
        ctx!.client.query(`SELECT public.runtime_events_ensure_future_partitions(12)`),
      ),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('die Monatspartitionen schliessen lueckenlos aneinander an', async () => {
    await ctx!.client.query(`SELECT public.runtime_events_ensure_future_partitions(12)`);
    const r = await ctx!.client.query<{ relname: string }>(`
      WITH b AS (
        SELECT c.relname, bnd[1]::timestamptz AS lo, bnd[2]::timestamptz AS hi
          FROM pg_inherits i
          JOIN pg_class c ON c.oid = i.inhrelid
          CROSS JOIN LATERAL regexp_match(
            pg_get_expr(c.relpartbound, c.oid),
            $re$FROM \\('([^']+)'\\) TO \\('([^']+)'\\)$re$
          ) AS bnd
         WHERE i.inhparent = 'public.runtime_events'::regclass
      ), o AS (
        SELECT relname, lo, lag(hi) OVER (ORDER BY lo) AS prev_hi FROM b
      )
      SELECT relname FROM o WHERE prev_hi IS NOT NULL AND prev_hi <> lo
    `);
    expect(r.rows.map((x) => x.relname)).toEqual([]);
  });

  it('legt keine DEFAULT-Partition an', async () => {
    const r = await ctx!.client.query<{ n: string }>(`
      SELECT count(*)::text AS n
        FROM pg_inherits i
        JOIN pg_class c ON c.oid = i.inhrelid
       WHERE i.inhparent = 'public.runtime_events'::regclass
         AND pg_get_expr(c.relpartbound, c.oid) = 'DEFAULT'
    `);
    expect(r.rows[0]!.n).toBe('0');
  });

  it('registriert den taeglichen Cron-Job (sofern cron.job existiert)', async () => {
    const has = await ctx!.client.query<{ ok: boolean }>(
      `SELECT to_regclass('cron.job') IS NOT NULL AS ok`,
    );
    if (!has.rows[0]!.ok) {
      // Lokaler Bootstrap ohne cron-Stub; in CI existiert cron.job immer.
      console.warn('OPS-01: cron.job fehlt in dieser Test-DB — Job-Pruefung uebersprungen');
      return;
    }
    const r = await ctx!.client.query<{ schedule: string; command: string }>(
      `SELECT schedule, command FROM cron.job WHERE jobname = $1`,
      [JOB],
    );
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]!.schedule).toBe('41 2 * * *');
    expect(r.rows[0]!.command).toContain('runtime_events_ensure_future_partitions(12)');
  });
});
