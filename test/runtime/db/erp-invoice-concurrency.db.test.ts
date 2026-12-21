/**
 * ERP invoice-draft concurrency regression.
 * The real migration is installed into a fresh, disposable database on the
 * existing LOCAL test Postgres server. No fixtures or DDL enter the shared DB.
 * Two authenticated sessions must demonstrably contend before one commits.
 */
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { Client } from 'pg';
import { describe, expect, it } from 'vitest';

const db = process.env.TEST_DB_URL;
const required = process.env.REQUIRE_DB_TESTS === '1';
const rpc = 'SELECT public.erp_create_invoice_draft($1::uuid, $2::uuid) AS id';

type Outcome = { ok: true; id: string } | { ok: false; code: string };
const client = (connectionString: string) => new Client({
  connectionString, connectionTimeoutMillis: 5000,
});

async function beginAuthenticated(c: Client, user: string) {
  const pid = (await c.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
  await c.query('BEGIN ISOLATION LEVEL READ COMMITTED');
  await c.query("SET LOCAL statement_timeout = '15s'");
  await c.query("SELECT set_config('request.jwt.claims', $1, true)", [
    JSON.stringify({ sub: user, role: 'authenticated' }),
  ]);
  await c.query('SET LOCAL ROLE authenticated');
  return pid;
}

async function compete(
  url: string, observer: Client, user: string,
  firstProject: string, firstRequest: string, secondProject: string, secondRequest: string,
  expectation: 'retry' | 'reject',
) {
  const first = client(url), second = client(url);
  let firstConnected = false, secondConnected = false;
  let pending: Promise<Outcome> | undefined;
  try {
    await first.connect(); firstConnected = true;
    await second.connect(); secondConnected = true;
    const firstPid = await beginAuthenticated(first, user);
    const secondPid = await beginAuthenticated(second, user);
    const { rows } = await first.query<{ id: string }>(rpc, [firstProject, firstRequest]);
    const firstId = rows[0]!.id;
    expect(firstId).toBeTruthy();

    // Keep transaction one open. Require observable contention on its backend,
    // rather than merely repeating the call after it has already committed.
    pending = second.query<{ id: string }>(rpc, [secondProject, secondRequest]).then(
      r => ({ ok: true as const, id: r.rows[0]!.id }),
      (error: unknown) => ({ ok: false as const, code: String((error as { code?: string })?.code ?? '') }),
    );
    let blocked = false;
    for (let i = 0; i < 100; i++) {
      const state = await observer.query<{ blocked: boolean }>(
        'SELECT $1::int = ANY(pg_blocking_pids($2::int)) AS blocked', [firstPid, secondPid],
      );
      if (state.rows[0]!.blocked) { blocked = true; break; }
      await new Promise(r => setTimeout(r, 50));
    }
    expect(blocked).toBe(true);
    await first.query('COMMIT');
    const outcome = await pending;
    if (expectation === 'retry') {
      expect(outcome).toEqual({ ok: true, id: firstId });
      await second.query('COMMIT');
    } else {
      expect(outcome).toEqual({ ok: false, code: '22023' });
      await second.query('ROLLBACK');
    }
    return firstId;
  } finally {
    // Release the first session's lock even when an assertion failed, before
    // draining any outstanding second-session statement.
    if (firstConnected) await first.query('ROLLBACK').catch(() => {});
    if (pending) await pending.catch(() => {});
    if (secondConnected) await second.query('ROLLBACK').catch(() => {});
    await Promise.allSettled([first.end(), second.end()]);
  }
}

async function assertProject(observer: Client, tenant: string, project: string, draftId?: string) {
  const drafts = await observer.query<{ id: string; net_cents: string }>(
    'SELECT id, net_cents::text FROM public.erp_invoice_drafts WHERE tenant_id=$1 AND project_id=$2',
    [tenant, project],
  );
  const entries = await observer.query<{ reserved_draft_id: string | null }>(
    'SELECT reserved_draft_id FROM public.erp_time_entries WHERE tenant_id=$1 AND project_id=$2',
    [tenant, project],
  );
  expect(entries.rows).toHaveLength(2);
  if (!draftId) {
    expect(drafts.rows).toHaveLength(0);
    expect(entries.rows.every(e => e.reserved_draft_id === null)).toBe(true);
    return;
  }
  expect(drafts.rows).toEqual([{ id: draftId, net_cents: '15000' }]);
  expect(entries.rows.every(e => e.reserved_draft_id === draftId)).toBe(true);
  const lines = await observer.query<{ n: number; distinct_entries: number; total: string }>(
    'SELECT count(*)::int AS n, count(DISTINCT time_entry_id)::int AS distinct_entries, sum(line_net_cents)::text AS total '
    + 'FROM public.erp_invoice_draft_lines WHERE tenant_id=$1 AND draft_id=$2', [tenant, draftId],
  );
  expect(lines.rows[0]).toEqual({ n: 2, distinct_entries: 2, total: '15000' });
}

describe('ERP invoice drafts — concurrent authenticated transactions', () => {
  const dbIt = !db && !required ? it.skip : it;
  dbIt('serializes competing requests without duplicate drafts or double-billed time', async () => {
    if (!db) throw new Error('ERP concurrency test requires TEST_DB_URL');
    const local = new URL(db);
    if (!['localhost', '127.0.0.1', '[::1]'].includes(local.hostname) ||
        !['postgres:', 'postgresql:'].includes(local.protocol) || local.search || local.hash) {
      throw new Error('ERP concurrency test permits only a local PostgreSQL test server');
    }

    const name = 'rsd_erp_race_' + randomUUID().replace(/-/g, '');
    const isolated = new URL(db);
    isolated.pathname = '/' + name;
    const url = isolated.toString();
    const admin = client(db);
    let created = false;
    let observer: Client | undefined;
    try {
      await admin.connect();
      // The generated DB identifier is used only if this invocation successfully
      // creates it. Never reuse a pre-existing database or touch customer data.
      if (!/^rsd_erp_race_[0-9a-f]{32}$/.test(name)) throw new Error('Invalid isolated test database name');
      await admin.query('CREATE DATABASE "' + name + '" TEMPLATE template0');
      created = true;
      const bootstrap = resolve(process.cwd(), 'scripts/test-db/bootstrap.sql');
      const governance = resolve(process.cwd(), 'supabase/migrations/20260512000000_governance_events.sql');
      const approvals = resolve(process.cwd(), 'supabase/migrations/20260513200000_governance_approvals.sql');
      const migration = resolve(process.cwd(), 'supabase/migrations/20261220195000_erp_customer_workspace.sql');
      execFileSync('psql', ['-X', '-v', 'ON_ERROR_STOP=1', '--dbname', url, '-f', bootstrap, '-f', governance, '-f', approvals, '-f', migration], {
        encoding: 'utf8', timeout: 30000, maxBuffer: 1024 * 1024,
        env: { ...process.env, PGCONNECT_TIMEOUT: '5' },
      });

      observer = client(url);
      await observer.connect();
      const tenant = randomUUID(), user = randomUUID(), customer = randomUUID(), team = randomUUID();
      const projects = Array.from({ length: 4 }, () => randomUUID());
      await observer.query('INSERT INTO public.tenants(id,name) VALUES($1,$2)', [tenant, 'ERP isolated race fixture']);
      await observer.query('INSERT INTO auth.users(id,email) VALUES($1,$2)', [user, 'race-' + user + '@example.invalid']);
      await observer.query("INSERT INTO public.memberships(tenant_id,user_id,role) VALUES($1,$2,'owner')", [tenant, user]);
      await observer.query('INSERT INTO public.erp_customers(id,tenant_id,name) VALUES($1,$2,$3)', [customer, tenant, 'Synthetic customer']);
      await observer.query('INSERT INTO public.erp_team_members(id,tenant_id,name,weekly_minutes) VALUES($1,$2,$3,2400)', [team, tenant, 'Synthetic team']);
      for (const project of projects) {
        await observer.query('INSERT INTO public.erp_projects(id,tenant_id,customer_id,name,hourly_rate_cents) VALUES($1,$2,$3,$4,10000)', [project, tenant, customer, 'Synthetic project']);
        await observer.query(
          "INSERT INTO public.erp_time_entries(tenant_id,project_id,team_member_id,work_date,minutes,description) VALUES($1,$2,$3,'2026-12-01',60,'Synthetic hour'),($1,$2,$3,'2026-12-02',30,'Synthetic half hour')",
          [tenant, project, team],
        );
      }

      const retryRequest = randomUUID();
      const retryId = await compete(url, observer, user, projects[0]!, retryRequest, projects[0]!, retryRequest, 'retry');
      await assertProject(observer, tenant, projects[0]!, retryId);

      const winnerId = await compete(url, observer, user, projects[1]!, randomUUID(), projects[1]!, randomUUID(), 'reject');
      await assertProject(observer, tenant, projects[1]!, winnerId);

      const sharedRequest = randomUUID();
      const boundId = await compete(url, observer, user, projects[2]!, sharedRequest, projects[3]!, sharedRequest, 'reject');
      await assertProject(observer, tenant, projects[2]!, boundId);
      await assertProject(observer, tenant, projects[3]!);
      const reviewCounts = await observer.query<{ events: number; approvals: number }>(
        "SELECT (SELECT count(*)::int FROM public.governance_events WHERE tenant_id=$1 AND event_type='erp.invoice_draft.review') AS events,"
        + " (SELECT count(*)::int FROM public.governance_approvals WHERE tenant_id=$1 AND requested_action='erp.invoice_draft.review') AS approvals",
        [tenant],
      );
      expect(reviewCounts.rows[0]).toEqual({ events: 3, approvals: 3 });
    } finally {
      if (observer) await observer.end();
      try {
        if (created) await admin.query('DROP DATABASE "' + name + '"');
      } finally {
        await admin.end();
      }
    }
  }, 90000);
});
