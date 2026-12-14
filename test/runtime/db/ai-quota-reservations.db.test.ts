/**
 * D2 (PR #2523, AP-PR-02): atomare, idempotente KI-Kontingent-Reservierung
 * des ai-gateway gegen echtes PostgreSQL.
 *
 * Migration 20261205120000_ai_quota_reservations.sql. Was zählt — Advisory-
 * Lock je Mandant+Metrik, Idempotenz über (tenant_id, request_id, metric),
 * settle/release genau einmal, RLS, SECURITY DEFINER, Rechte — ist SQL und
 * nur gegen echtes Postgres prüfbar.
 *
 * Abnahmekriterien (Dominik, AP-PR-02 / D2):
 *   A1  12 parallele reserve-Aufrufe bei Rest 1 → genau 1 allow
 *   A2  zweite Sitzung wartet sichtbar auf die Sperre der ersten
 *   A3  gleiche request_id (auch parallel) → eine Reservierung
 *   A4  settle bucht den echten Verbrauch genau einmal in usage_events
 *   A5  release gibt frei, bucht nichts; settle nach release bucht nichts
 *   A6  D1 = A: fehlender Plan-Schlüssel → keine Planprüfung, globale
 *       hard_limit greift trotzdem
 *   A7  abgelaufene Reservierungen zählen nicht; Sweep setzt 'expired'
 *   A8  fremder Mandant per RLS gesperrt; nur service_role schreibt/ruft auf
 *
 * Parallelitätstests brauchen festgeschriebene Fixtures und eigene Sitzungen
 * (Muster cost-ledger-atomic-reserve.db.test.ts); sie räumen selbst auf.
 * CI mit REQUIRE_DB_TESTS=1 scheitert, wenn die DB fehlt.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  closeDb,
  createTenantWithMember,
  getDbUrl,
  openDb,
  requireDbOrFail,
  type DbCtx,
} from './db-helpers';

const MIGRATION = join(__dirname, '../../../supabase/migrations/20261205120000_ai_quota_reservations.sql');
const sql = readFileSync(MIGRATION, 'utf8');

const CALLS = 'limit.ai_calls_monthly';
const TOKENS = 'limit.ai_tokens_monthly';
const SERVER_CLAIMS = JSON.stringify({ role: 'service_role', sub: null });

interface ReserveRow {
  decision: string;
  reason: string | null;
  metric: string | null;
  current_total: string | null;
  open_reserved: string | null;
  limit_value: string | null;
  limit_source: string | null;
}

describe('D2 / SQL-Vertrag (statisch)', () => {
  const reserve = sql.slice(
    sql.indexOf('CREATE OR REPLACE FUNCTION public.ai_quota_reserve('),
    sql.indexOf('CREATE OR REPLACE FUNCTION public.ai_quota_settle('),
  );

  it('sperrt je Mandant+Metrik VOR dem Lesen von Bestand, Limits und Reservierungen', () => {
    const lock = reserve.indexOf('pg_advisory_xact_lock(');
    expect(lock).toBeGreaterThan(-1);
    expect(lock).toBeLessThan(reserve.indexOf('FROM public.ai_quota_reservations r'));
    expect(lock).toBeLessThan(reserve.indexOf('public.tenant_entitlements(p_tenant_id)'));
    expect(lock).toBeLessThan(reserve.indexOf('FROM public.usage_totals t'));
    expect(reserve).toContain("'ai_quota:' || p_tenant_id::text || ':' || v_metric");
  });

  it('nur additiv: kein DROP TABLE, kein DELETE, kein ALTER bestehender Tabellen', () => {
    expect(sql).not.toMatch(/DROP\s+TABLE/i);
    expect(sql).not.toMatch(/DELETE\s+FROM/i);
    expect(sql).not.toMatch(/ALTER\s+TABLE\s+public\.(?!ai_quota_reservations)/i);
    expect(sql).not.toMatch(/cron\.schedule/);
  });

  it('Funktionen nur für service_role', () => {
    for (const fn of ['ai_quota_reserve', 'ai_quota_settle', 'ai_quota_release', 'ai_quota_sweep_expired']) {
      expect(sql).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${fn}\\([^)]*\\)\\s+FROM PUBLIC, anon, authenticated;`));
      expect(sql).toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${fn}\\([^)]*\\)\\s+TO service_role;`));
    }
  });
});

const d = requireDbOrFail('ai-quota-reservations') ? describe : describe.skip;

// ── Fixtures ───────────────────────────────────────────────────────────

/** Wegwerf-Produkt mit Entitlements, per manuellem Grant an einen Mandanten. */
async function grantLimits(client: Client, tenantId: string, limits: Array<[string, number]>): Promise<string> {
  const price = `test_d2_${Math.random().toString(36).slice(2, 10)}`;
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO public.products (stripe_price_id, name) VALUES ($1, $1) RETURNING id`,
    [price],
  );
  const productId = rows[0]!.id;
  for (const [key, value] of limits) {
    await client.query(
      `INSERT INTO public.product_entitlements (product_id, entitlement_id, value)
       SELECT $1, e.id, $3 FROM public.entitlements e WHERE e.key = $2`,
      [productId, key, value],
    );
  }
  await client.query(
    `INSERT INTO public.entitlement_grants
       (tenant_id, product_id, plan_key, source, purchase_reference, status, quantity)
     VALUES ($1, $2, 'starter', 'manual', $3, 'active', 1)`,
    [tenantId, productId, price],
  );
  return productId;
}

async function bookUsage(client: Client, tenantId: string, key: string, delta: number): Promise<void> {
  await client.query(
    `INSERT INTO public.usage_events (tenant_id, entitlement_key, delta) VALUES ($1, $2, $3)`,
    [tenantId, key, delta],
  );
}

async function effectiveLimit(client: Client, tenantId: string, key: string): Promise<number | null> {
  await client.query(`SELECT set_config('request.jwt.claims', $1, false)`, [SERVER_CLAIMS]);
  const { rows } = await client.query<{ value: number }>(
    `SELECT value FROM public.tenant_entitlements($1) WHERE key = $2`,
    [tenantId, key],
  );
  await client.query(`SELECT set_config('request.jwt.claims', '{}', false)`);
  return rows.length ? rows[0]!.value : null;
}

/** Eigene Sitzung als service_role (Autocommit), wie der Admin-Client der Edge Function. */
async function serverSession(url: string): Promise<Client> {
  const c = new Client({ connectionString: url });
  await c.connect();
  await c.query("SET statement_timeout = '10s'");
  await c.query(`SELECT set_config('request.jwt.claims', $1, false)`, [SERVER_CLAIMS]);
  await c.query('SET ROLE service_role');
  return c;
}

interface Committed { tenantId: string; productId: string | null }

async function committedTenant(admin: Client, limits: Array<[string, number]>, usedCalls: number): Promise<Committed> {
  const t = await admin.query<{ id: string }>(
    `INSERT INTO public.tenants (name) VALUES ($1) RETURNING id`,
    ['test_d2_' + Math.random().toString(36).slice(2)],
  );
  const tenantId = t.rows[0]!.id;
  const productId = limits.length ? await grantLimits(admin, tenantId, limits) : null;
  if (usedCalls > 0) await bookUsage(admin, tenantId, CALLS, usedCalls);
  return { tenantId, productId };
}

async function cleanup(admin: Client, c: Committed | null): Promise<void> {
  if (!c) return;
  await admin.query(`DELETE FROM public.ai_quota_reservations WHERE tenant_id = $1`, [c.tenantId]);
  await admin.query(`DELETE FROM public.entitlement_grants WHERE tenant_id = $1`, [c.tenantId]);
  await admin.query(`DELETE FROM public.usage_events WHERE tenant_id = $1`, [c.tenantId]);
  await admin.query(`DELETE FROM public.usage_totals WHERE tenant_id = $1`, [c.tenantId]);
  await admin.query(`DELETE FROM public.subscriptions WHERE tenant_id = $1`, [c.tenantId]);
  await admin.query(`DELETE FROM public.tenants WHERE id = $1`, [c.tenantId]);
  if (c.productId) {
    await admin.query(`DELETE FROM public.product_entitlements WHERE product_id = $1`, [c.productId]);
    await admin.query(`DELETE FROM public.products WHERE id = $1`, [c.productId]);
  }
}

// ── Parallelität (eigene Sitzungen, festgeschriebene Fixtures) ─────────

d('D2 / parallele Reservierungen (echtes PostgreSQL)', () => {
  it('A1: 12 parallele reserve-Aufrufe bei Rest 1 → genau einer erfolgreich', async () => {
    const url = getDbUrl()!;
    const admin = new Client({ connectionString: url });
    await admin.connect();
    let fixture: Committed | null = null;
    const sessions: Client[] = [];
    try {
      fixture = await committedTenant(admin, [[CALLS, 10], [TOKENS, 1_000_000]], 9);
      expect(await effectiveLimit(admin, fixture.tenantId, CALLS), 'Fixture: Plan-Limit 10').toBe(10);

      for (let i = 0; i < 12; i++) sessions.push(await serverSession(url));
      const results = await Promise.all(sessions.map((s, i) => s.query<ReserveRow>(
        `SELECT * FROM public.ai_quota_reserve($1, $2, 1, 50)`,
        [fixture!.tenantId, `par-${i}`],
      )));
      const decisions = results.map((r) => r.rows[0]!.decision).sort();
      expect(decisions.filter((x) => x === 'allow')).toHaveLength(1);
      expect(decisions.filter((x) => x === 'deny')).toHaveLength(11);

      const open = await admin.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM public.ai_quota_reservations
          WHERE tenant_id = $1 AND metric = $2 AND status = 'reserved'`,
        [fixture.tenantId, CALLS],
      );
      expect(open.rows[0]!.n).toBe(1);
    } finally {
      await Promise.all(sessions.map((s) => s.end().catch(() => {})));
      await cleanup(admin, fixture);
      await admin.end();
    }
  });

  it('A2: zweite Sitzung wartet sichtbar auf die Sperre und lehnt nach dem Commit ab', async () => {
    const url = getDbUrl()!;
    const admin = new Client({ connectionString: url });
    const first = new Client({ connectionString: url });
    const second = new Client({ connectionString: url });
    await Promise.all([admin.connect(), first.connect(), second.connect()]);
    let fixture: Committed | null = null;
    let firstTx = false;
    let running: Promise<unknown> | null = null;
    try {
      fixture = await committedTenant(admin, [[CALLS, 1], [TOKENS, 1_000_000]], 0);
      const pid = async (c: Client) => (await c.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
      const firstPid = await pid(first);
      const secondPid = await pid(second);
      for (const c of [first, second]) {
        await c.query("SET statement_timeout = '10s'");
        await c.query(`SELECT set_config('request.jwt.claims', $1, false)`, [SERVER_CLAIMS]);
        await c.query('SET ROLE service_role');
      }

      await first.query('BEGIN ISOLATION LEVEL READ COMMITTED');
      firstTx = true;
      const r1 = await first.query<ReserveRow>(`SELECT * FROM public.ai_quota_reserve($1, 'blk-1', 1, 10)`, [fixture.tenantId]);
      expect(r1.rows[0]!.decision).toBe('allow');

      const secondQuery = second.query<ReserveRow>(`SELECT * FROM public.ai_quota_reserve($1, 'blk-2', 1, 10)`, [fixture.tenantId]);
      running = secondQuery;
      let blocked = false;
      for (let i = 0; i < 40 && !blocked; i++) {
        const r = await admin.query<{ b: boolean }>('SELECT $1::int = ANY(pg_blocking_pids($2::int)) AS b', [firstPid, secondPid]);
        blocked = r.rows[0]!.b;
        if (!blocked) await new Promise((res) => setTimeout(res, 25));
      }
      expect(blocked, 'zweite Sitzung muss auf die Sperre der ersten warten').toBe(true);

      await first.query('COMMIT');
      firstTx = false;
      const r2 = await secondQuery;
      running = null;
      expect(r2.rows[0]!.decision).toBe('deny');
      expect(r2.rows[0]!.limit_source).toBe('plan');
    } finally {
      if (firstTx) await first.query('ROLLBACK').catch(() => {});
      if (running) await running.catch(() => {});
      await Promise.all([first.end(), second.end()]);
      await cleanup(admin, fixture);
      await admin.end();
    }
  });

  it('A3: dieselbe request_id parallel → genau eine Reservierung, Rest existing', async () => {
    const url = getDbUrl()!;
    const admin = new Client({ connectionString: url });
    await admin.connect();
    let fixture: Committed | null = null;
    const sessions: Client[] = [];
    try {
      fixture = await committedTenant(admin, [], 0); // D1: keine ai-Schlüssel → keine Planprüfung
      for (let i = 0; i < 10; i++) sessions.push(await serverSession(url));
      const results = await Promise.all(sessions.map((s) => s.query<ReserveRow>(
        `SELECT * FROM public.ai_quota_reserve($1, 'same-request', 1, 50)`,
        [fixture!.tenantId],
      )));
      const decisions = results.map((r) => r.rows[0]!.decision);
      expect(decisions.filter((x) => x === 'allow')).toHaveLength(1);
      expect(decisions.filter((x) => x === 'existing')).toHaveLength(9);
      const rows = await admin.query<{ metric: string }>(
        `SELECT metric FROM public.ai_quota_reservations WHERE tenant_id = $1 ORDER BY metric`,
        [fixture.tenantId],
      );
      expect(rows.rows.map((r) => r.metric)).toEqual([CALLS, TOKENS]);
    } finally {
      await Promise.all(sessions.map((s) => s.end().catch(() => {})));
      await cleanup(admin, fixture);
      await admin.end();
    }
  });
});

// ── Semantik (eine Transaktion je Test, ROLLBACK am Ende) ──────────────

d('D2 / reserve, settle, release, Ablauf, RLS', () => {
  let ctx: DbCtx;

  beforeEach(async () => {
    ctx = await openDb();
  });

  afterEach(async () => {
    await closeDb(ctx);
  });

  const asServer = <T>(fn: () => Promise<T>) => ctx.withClaims({ role: 'service_role' }, fn);
  const reserve = (tenantId: string, requestId: string, calls: number, tokens: number) =>
    asServer(async () => (await ctx.client.query<ReserveRow>(
      `SELECT * FROM public.ai_quota_reserve($1, $2, $3, $4)`, [tenantId, requestId, calls, tokens],
    )).rows[0]!);
  const settle = (tenantId: string, requestId: string, calls: number, tokens: number) =>
    asServer(async () => (await ctx.client.query<{ decision: string }>(
      `SELECT * FROM public.ai_quota_settle($1, $2, $3, $4, '{"source":"test"}'::jsonb)`, [tenantId, requestId, calls, tokens],
    )).rows[0]!.decision);
  const release = (tenantId: string, requestId: string) =>
    asServer(async () => (await ctx.client.query<{ decision: string }>(
      `SELECT * FROM public.ai_quota_release($1, $2, 'MODEL_ERROR')`, [tenantId, requestId],
    )).rows[0]!.decision);
  const events = async (tenantId: string) => (await ctx.client.query<{ entitlement_key: string; delta: number; rid: string }>(
    `SELECT entitlement_key, delta, metadata->>'request_id' AS rid FROM public.usage_events
      WHERE tenant_id = $1 ORDER BY entitlement_key, created_at`, [tenantId],
  )).rows;

  it('A3 (sequenziell): zweiter reserve mit gleicher request_id → existing, keine zweite Zeile', async () => {
    const { tenantId } = await createTenantWithMember(ctx);
    await grantLimits(ctx.client, tenantId, [[CALLS, 5], [TOKENS, 1000]]);
    expect((await reserve(tenantId, 'r1', 1, 400)).decision).toBe('allow');
    const again = await reserve(tenantId, 'r1', 1, 400);
    expect(again.decision).toBe('existing');
    expect(again.reason).toBe('reserved');
    const { rows } = await ctx.client.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM public.ai_quota_reservations WHERE tenant_id = $1`, [tenantId],
    );
    expect(rows[0]!.n).toBe(2); // eine Reservierung = je eine Zeile für Aufrufe und Tokens
  });

  it('offene Reservierungen zählen mit: Token-Limit greift vor dem Provider-Verbrauch', async () => {
    const { tenantId } = await createTenantWithMember(ctx);
    await grantLimits(ctx.client, tenantId, [[CALLS, 100], [TOKENS, 1000]]);
    expect((await reserve(tenantId, 'a', 1, 400)).decision).toBe('allow');
    expect((await reserve(tenantId, 'b', 1, 400)).decision).toBe('allow');
    const denied = await reserve(tenantId, 'c', 1, 400);
    expect(denied).toMatchObject({ decision: 'deny', metric: TOKENS, limit_source: 'plan' });
    expect(Number(denied.open_reserved)).toBe(800);
    // Ablehnung legt nichts an (alles oder nichts über beide Metriken).
    const { rows } = await ctx.client.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM public.ai_quota_reservations WHERE tenant_id = $1 AND request_id = 'c'`, [tenantId],
    );
    expect(rows[0]!.n).toBe(0);
  });

  it('A4: settle bucht den echten Verbrauch genau einmal und gibt den Rest frei', async () => {
    const { tenantId } = await createTenantWithMember(ctx);
    await grantLimits(ctx.client, tenantId, [[CALLS, 5], [TOKENS, 1000]]);
    await reserve(tenantId, 'r1', 1, 900);
    expect((await reserve(tenantId, 'r2', 1, 900)).decision).toBe('deny');
    expect(await settle(tenantId, 'r1', 1, 150)).toBe('settled');
    expect(await settle(tenantId, 'r1', 1, 150)).toBe('already_settled');
    expect(await events(tenantId)).toEqual([
      { entitlement_key: CALLS, delta: 1, rid: 'r1' },
      { entitlement_key: TOKENS, delta: 150, rid: 'r1' },
    ]);
    const { rows } = await ctx.client.query<{ metric: string; status: string; settled: string }>(
      `SELECT metric, status, settled::text FROM public.ai_quota_reservations WHERE tenant_id = $1 AND request_id = 'r1' ORDER BY metric`, [tenantId],
    );
    expect(rows).toEqual([
      { metric: CALLS, status: 'settled', settled: '1' },
      { metric: TOKENS, status: 'settled', settled: '150' },
    ]);
    // 150 gebucht + 800 neu ≤ 1000: der nicht verbrauchte Rest ist frei.
    expect((await reserve(tenantId, 'r3', 1, 800)).decision).toBe('allow');
  });

  it('A5: release gibt frei ohne Buchung; Wiederholung und settle danach buchen nichts', async () => {
    const { tenantId } = await createTenantWithMember(ctx);
    await grantLimits(ctx.client, tenantId, [[CALLS, 1], [TOKENS, 1000]]);
    await reserve(tenantId, 'r1', 1, 10);
    expect((await reserve(tenantId, 'r2', 1, 10)).decision).toBe('deny');
    expect(await release(tenantId, 'r1')).toBe('released');
    expect(await release(tenantId, 'r1')).toBe('already_released');
    expect(await settle(tenantId, 'r1', 1, 10)).toBe('released');
    expect(await events(tenantId)).toEqual([]);
    expect((await reserve(tenantId, 'r2', 1, 10)).decision).toBe('allow');
    expect(await release(tenantId, 'unbekannt')).toBe('not_found');
    expect(await settle(tenantId, 'unbekannt', 1, 1)).toBe('not_found');
  });

  it('A6: fehlender Plan-Schlüssel → keine Planprüfung; globale hard_limit greift trotzdem', async () => {
    const { tenantId } = await createTenantWithMember(ctx);
    // Neuer Mandant: Plan ohne limit.ai_* (z. B. free_audit/starter) — Vorbedingung prüfen.
    const ents = await asServer(async () => (await ctx.client.query<{ key: string }>(
      `SELECT key FROM public.tenant_entitlements($1) WHERE key IN ($2, $3)`, [tenantId, CALLS, TOKENS],
    )).rows);
    expect(ents, 'Fixture-Vorbedingung: keine limit.ai_*-Schlüssel').toEqual([]);
    await bookUsage(ctx.client, tenantId, CALLS, 1_000_000);
    expect((await reserve(tenantId, 'x1', 1, 999_999)).decision).toBe('allow');

    // Globale Grenze nur in dieser Transaktion (ROLLBACK am Ende).
    await ctx.client.query(
      `INSERT INTO public.usage_limits_config (entitlement_key, hard_limit) VALUES ($1, 1000001)
       ON CONFLICT (entitlement_key) DO UPDATE SET hard_limit = EXCLUDED.hard_limit`, [CALLS],
    );
    const denied = await reserve(tenantId, 'x2', 1, 1);
    expect(denied).toMatchObject({ decision: 'deny', metric: CALLS, limit_source: 'global' });
  });

  it('Plan 0 = kein Kontingent; -1 = unbegrenzt', async () => {
    const zero = await createTenantWithMember(ctx);
    await grantLimits(ctx.client, zero.tenantId, [[CALLS, 0], [TOKENS, -1]]);
    expect((await reserve(zero.tenantId, 'z', 1, 1)).decision).toBe('deny');
    const unl = await createTenantWithMember(ctx);
    await grantLimits(ctx.client, unl.tenantId, [[CALLS, -1], [TOKENS, -1]]);
    await bookUsage(ctx.client, unl.tenantId, CALLS, 5_000_000);
    expect((await reserve(unl.tenantId, 'u', 1, 1_000_000)).decision).toBe('allow');
  });

  it('ungültige Argumente → Exception (Gateway: 503), keine Zeile', async () => {
    const { tenantId } = await createTenantWithMember(ctx);
    await expect(reserve(tenantId, '', 1, 1)).rejects.toThrow(/invalid arguments/);
    await expect(reserve(tenantId, 'n', -1, 1)).rejects.toThrow(/invalid arguments/);
    await expect(reserve(tenantId, 'n', 0, 0)).rejects.toThrow(/invalid arguments/);
  });

  it('A7: abgelaufene Reservierung zählt nicht; Sweep setzt expired, spätes settle bucht echt', async () => {
    const { tenantId } = await createTenantWithMember(ctx);
    await grantLimits(ctx.client, tenantId, [[CALLS, 1], [TOKENS, 1000]]);
    await reserve(tenantId, 'old', 1, 10);
    await ctx.client.query(
      `UPDATE public.ai_quota_reservations SET expires_at = now() - interval '1 second'
        WHERE tenant_id = $1 AND request_id = 'old'`, [tenantId],
    );
    expect((await reserve(tenantId, 'new', 1, 10)).decision).toBe('allow');
    const swept = await asServer(async () => (await ctx.client.query<{ n: number }>(
      `SELECT public.ai_quota_sweep_expired() AS n`,
    )).rows[0]!.n);
    expect(swept).toBeGreaterThanOrEqual(2);
    const { rows } = await ctx.client.query<{ status: string }>(
      `SELECT DISTINCT status FROM public.ai_quota_reservations WHERE tenant_id = $1 AND request_id = 'old'`, [tenantId],
    );
    expect(rows).toEqual([{ status: 'expired' }]);
    expect(await settle(tenantId, 'old', 1, 7)).toBe('settled');
    expect((await events(tenantId)).map((e) => e.delta)).toEqual([1, 7]);
  });

  it('A8: Mitglied sieht nur eigene Reservierungen; fremder Mandant per RLS gesperrt', async () => {
    const a = await createTenantWithMember(ctx);
    const b = await createTenantWithMember(ctx);
    await reserve(a.tenantId, 'ra', 1, 10);
    const seenByA = await ctx.withClaims({ sub: a.userId, role: 'authenticated' }, async () =>
      (await ctx.client.query<{ n: number }>(`SELECT count(*)::int AS n FROM public.ai_quota_reservations`)).rows[0]!.n);
    const seenByB = await ctx.withClaims({ sub: b.userId, role: 'authenticated' }, async () =>
      (await ctx.client.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM public.ai_quota_reservations WHERE tenant_id = $1`, [a.tenantId],
      )).rows[0]!.n);
    expect(seenByA).toBe(2);
    expect(seenByB).toBe(0);
  });

  it('A8: authenticated darf weder schreiben noch die RPCs aufrufen', async () => {
    const a = await createTenantWithMember(ctx);
    const asUser = <T>(fn: () => Promise<T>) => ctx.withClaims({ sub: a.userId, role: 'authenticated' }, fn);
    await expect(asUser(() => ctx.client.query(
      `INSERT INTO public.ai_quota_reservations (tenant_id, request_id, metric, reserved, period_month, expires_at)
       VALUES ($1, 'u', $2, 1, current_date, now())`, [a.tenantId, CALLS],
    ))).rejects.toThrow(/permission denied/);
    for (const call of [
      `SELECT * FROM public.ai_quota_reserve('${a.tenantId}', 'u', 1, 1)`,
      `SELECT * FROM public.ai_quota_settle('${a.tenantId}', 'u', 1, 1)`,
      `SELECT * FROM public.ai_quota_release('${a.tenantId}', 'u')`,
      `SELECT public.ai_quota_sweep_expired()`,
    ]) {
      await expect(asUser(() => ctx.client.query(call))).rejects.toThrow(/permission denied/);
    }
    const { rows } = await ctx.client.query<{ fn: string; ok: boolean }>(
      `SELECT p.proname AS fn, has_function_privilege('anon', p.oid, 'EXECUTE') AS ok
         FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname LIKE 'ai_quota_%'`,
    );
    expect(rows.length).toBe(4);
    expect(rows.every((r) => r.ok === false)).toBe(true);
  });
});
