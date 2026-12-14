/**
 * sync_action_approvals — echtes Postgres (TEST_DB_URL).
 * Serverseitige Bindung der SYNC-Freigabe: nur Schreibrollen, nur eigener
 * Mandant und eigene Bots, Inhalt per Hash gebunden, Ziel unverändert,
 * genau einmal, nur durch den Freigebenden, Widerruf, Ablauf, Kill Switch,
 * keine Klartexte, keine direkten Schreibzugriffe.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeDb, openDb, requireDbOrFail, type DbCtx } from './db-helpers';

const d = requireDbOrFail('sync-action-approvals') ? describe : describe.skip;

d('sync_action_approvals · Freigabe an Inhalt, Ziel und Nutzer gebunden', () => {
  let ctx: DbCtx | null = null;
  const ids = {} as { tA: string; tB: string; uEditor: string; uViewer: string; uAdmin: string; uB: string; botA: string; botB: string };
  const q = <T extends Record<string, unknown> = Record<string, unknown>>(sql: string, p: unknown[] = []) =>
    ctx!.client.query<T>(sql, p);

  /** Als Nutzer ausführen; Änderungen bleiben erhalten. */
  async function as<T>(sub: string, fn: () => Promise<T>): Promise<T> {
    await q(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub, role: 'authenticated' })]);
    await q(`SET LOCAL ROLE authenticated`);
    try {
      return await fn();
    } finally {
      await q(`RESET ROLE`);
    }
  }
  /** Erwartete Ausnahme in eigenem Savepoint, damit die Transaktion weiterläuft. */
  async function rejects(sub: string, run: () => Promise<unknown>, pattern: RegExp) {
    await q(`SAVEPOINT sp_rej`);
    await q(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub, role: 'authenticated' })]);
    await q(`SET LOCAL ROLE authenticated`);
    let error: unknown = null;
    try {
      await run();
    } catch (e) {
      error = e;
    }
    // Erst zurückrollen, dann Rolle zurücksetzen: nach einem Fehler ist die
    // Transaktion bis zum Savepoint abgebrochen.
    await q(`ROLLBACK TO SAVEPOINT sp_rej`);
    await q(`RESET ROLE`);
    expect(error, `erwartet: ${pattern}`).not.toBeNull();
    expect(String((error as Error).message)).toMatch(pattern);
  }

  const approve = (tenant: string, bot: string, greeting: unknown, action = 'bot.update_greeting') =>
    q<{ approval_id: string; payload_hash: string; target_before_hash: string }>(
      `SELECT * FROM public.approve_sync_action($1, 'frame-1', $2, $3, $4::jsonb, ARRAY['Firmenname'])`,
      [tenant, action, bot, JSON.stringify(greeting)],
    );
  const execute = (approval: string, greeting: unknown) =>
    q<{ status: string; result_hash: string | null }>(`SELECT * FROM public.execute_sync_action($1, $2::jsonb)`, [
      approval,
      JSON.stringify(greeting),
    ]);
  const greetingOf = async (bot: string) =>
    (await q<{ greeting: string | null }>(`SELECT greeting FROM public.bots WHERE id=$1`, [bot])).rows[0]!.greeting;

  beforeEach(async () => {
    ctx = await openDb();
    const tenant = async (n: string) =>
      (await q<{ id: string }>(`INSERT INTO public.tenants(name) VALUES ($1) RETURNING id`, [n])).rows[0]!.id;
    const user = async () =>
      (await q<{ id: string }>(`INSERT INTO auth.users(email) VALUES ($1) RETURNING id`, [
        `sync_${Date.now()}_${Math.random().toString(36).slice(2, 10)}@example.com`,
      ])).rows[0]!.id;
    ids.tA = await tenant(`sync-A-${Date.now()}`);
    ids.tB = await tenant(`sync-B-${Date.now()}`);
    ids.uEditor = await user();
    ids.uViewer = await user();
    ids.uAdmin = await user();
    ids.uB = await user();
    await q(
      `INSERT INTO public.memberships(tenant_id, user_id, role)
       VALUES ($1,$2,'editor'),($1,$3,'viewer_auditor'),($1,$4,'admin'),($5,$6,'owner')`,
      [ids.tA, ids.uEditor, ids.uViewer, ids.uAdmin, ids.tB, ids.uB],
    );
    await q(`ALTER TABLE public.bots DISABLE TRIGGER bots_enforce_quota`);
    ids.botA = (await q<{ id: string }>(
      `INSERT INTO public.bots(tenant_id, name, greeting) VALUES ($1,'Empfang','Alt') RETURNING id`, [ids.tA],
    )).rows[0]!.id;
    ids.botB = (await q<{ id: string }>(
      `INSERT INTO public.bots(tenant_id, name, greeting) VALUES ($1,'Fremd','Fremd alt') RETURNING id`, [ids.tB],
    )).rows[0]!.id;
    await q(`ALTER TABLE public.bots ENABLE TRIGGER bots_enforce_quota`);
  });

  afterEach(async () => {
    await closeDb(ctx);
    ctx = null;
  });

  it('speichert genau einmal den freigegebenen Inhalt und hält nur Hashes fest', async () => {
    const a = (await as(ids.uEditor, () => approve(ids.tA, ids.botA, { greeting: 'Hallo und willkommen!' }))).rows[0]!;
    expect(a.payload_hash).toMatch(/^[0-9a-f]{64}$/);
    const run = (await as(ids.uEditor, () => execute(a.approval_id, { greeting: 'Hallo und willkommen!' }))).rows[0]!;
    expect(run.status).toBe('EXECUTED');
    expect(await greetingOf(ids.botA)).toBe('Hallo und willkommen!');
    await rejects(ids.uEditor, () => execute(a.approval_id, { greeting: 'Hallo und willkommen!' }), /sync_approval_not_open/);

    const row = (await q<{ t: string; result_hash: string; expected: string }>(
      `SELECT a::text AS t, a.result_hash, public.sync_action_state_hash('Hallo und willkommen!') AS expected
         FROM public.sync_action_approvals a WHERE id=$1`, [a.approval_id],
    )).rows[0]!;
    expect(row.t).not.toContain('willkommen');
    expect(row.result_hash).toBe(row.expected);
  });

  it('verwirft geänderten Inhalt, zusätzliche Felder und geänderte Ziele (nichts gespeichert, Freigabe verbraucht)', async () => {
    const a1 = (await as(ids.uEditor, () => approve(ids.tA, ids.botA, { greeting: 'Text A' }))).rows[0]!;
    expect((await as(ids.uEditor, () => execute(a1.approval_id, { greeting: 'Text B' }))).rows[0]!.status).toBe('PAYLOAD_MISMATCH');

    const a2 = (await as(ids.uEditor, () => approve(ids.tA, ids.botA, { greeting: 'Text A' }))).rows[0]!;
    expect((await as(ids.uEditor, () => execute(a2.approval_id, { greeting: 'Text A', name: 'x' }))).rows[0]!.status).toBe('PAYLOAD_MISMATCH');

    const a3 = (await as(ids.uEditor, () => approve(ids.tA, ids.botA, { greeting: 'Neu' }))).rows[0]!;
    await q(`UPDATE public.bots SET greeting='Zwischendurch geändert' WHERE id=$1`, [ids.botA]);
    expect((await as(ids.uEditor, () => execute(a3.approval_id, { greeting: 'Neu' }))).rows[0]!.status).toBe('TARGET_CHANGED');

    expect(await greetingOf(ids.botA)).toBe('Zwischendurch geändert');
    const failed = await q<{ n: string }>(
      `SELECT count(*)::text n FROM public.sync_action_approvals WHERE tenant_id=$1 AND status='FAILED'`, [ids.tA],
    );
    expect(failed.rows[0]!.n).toBe('3');
  });

  it('prüft Rolle, Mandant, Ziel, Aktion und Inhalt beim Freigeben', async () => {
    await rejects(ids.uViewer, () => approve(ids.tA, ids.botA, { greeting: 'X' }), /sync_forbidden/);
    await rejects(ids.uEditor, () => approve(ids.tB, ids.botB, { greeting: 'X' }), /sync_forbidden/);
    await rejects(ids.uEditor, () => approve(ids.tA, ids.botB, { greeting: 'X' }), /sync_target_not_found/);
    await rejects(ids.uEditor, () => approve(ids.tA, ids.botA, { greeting: 'X' }, 'bot.delete'), /sync_action_not_allowed/);
    await rejects(ids.uEditor, () => approve(ids.tA, ids.botA, { greeting: 'a\nb' }), /sync_action_payload_invalid/);
    await rejects(ids.uEditor, () => approve(ids.tA, ids.botA, { greeting: 'a'.repeat(601) }), /sync_action_payload_invalid/);
    await rejects(ids.uEditor, () => approve(ids.tA, ids.botA, { greeting: 42 }), /sync_action_payload_invalid/);
  });

  it('nur der Freigebende führt aus; Widerruf und Ablauf sperren', async () => {
    const a = (await as(ids.uEditor, () => approve(ids.tA, ids.botA, { greeting: 'X' }))).rows[0]!;
    await rejects(ids.uAdmin, () => execute(a.approval_id, { greeting: 'X' }), /sync_approval_not_found/);
    await rejects(ids.uB, () => execute(a.approval_id, { greeting: 'X' }), /sync_approval_not_found/);
    const revoked = await as(ids.uEditor, () => q<{ ok: boolean }>(`SELECT public.revoke_sync_action($1) AS ok`, [a.approval_id]));
    expect(revoked.rows[0]!.ok).toBe(true);
    await rejects(ids.uEditor, () => execute(a.approval_id, { greeting: 'X' }), /sync_approval_not_open/);

    const b = (await as(ids.uEditor, () => approve(ids.tA, ids.botA, { greeting: 'Z' }))).rows[0]!;
    await q(
      `UPDATE public.sync_action_approvals SET approved_at = now() - interval '20 minutes', expires_at = now() - interval '10 minutes' WHERE id=$1`,
      [b.approval_id],
    );
    expect((await as(ids.uEditor, () => execute(b.approval_id, { greeting: 'Z' }))).rows[0]!.status).toBe('EXPIRED');
    expect(await greetingOf(ids.botA)).toBe('Alt');
  });

  it('Kill Switch: nur owner/admin; Pause widerruft offene Freigaben und sperrt neue', async () => {
    const a = (await as(ids.uEditor, () => approve(ids.tA, ids.botA, { greeting: 'Y' }))).rows[0]!;
    await rejects(ids.uEditor, () => q(`SELECT public.set_sync_agent_paused($1, true)`, [ids.tA]), /sync_forbidden/);
    await as(ids.uAdmin, () => q(`SELECT public.set_sync_agent_paused($1, true)`, [ids.tA]));
    await rejects(ids.uEditor, () => execute(a.approval_id, { greeting: 'Y' }), /sync_approval_not_open/);
    await rejects(ids.uEditor, () => approve(ids.tA, ids.botA, { greeting: 'Y' }), /sync_agent_paused/);
    await as(ids.uAdmin, () => q(`SELECT public.set_sync_agent_paused($1, false)`, [ids.tA]));
    const again = (await as(ids.uEditor, () => approve(ids.tA, ids.botA, { greeting: 'Y' }))).rows[0]!;
    expect(again.approval_id).toBeTruthy();
  });

  it('kein direktes Schreiben; Lesen nur im eigenen Mandanten; höchstens 30 Freigaben je Stunde', async () => {
    await as(ids.uEditor, () => approve(ids.tA, ids.botA, { greeting: 'R' }));
    await rejects(ids.uEditor, () => q(`UPDATE public.sync_action_approvals SET status='APPROVED'`), /permission denied/i);
    await rejects(ids.uAdmin, () => q(`INSERT INTO public.sync_agent_controls(tenant_id, paused) VALUES ($1, false)`, [ids.tA]), /permission denied/i);
    expect((await as(ids.uViewer, () => q(`SELECT id FROM public.sync_action_approvals`))).rows.length).toBeGreaterThan(0);
    expect((await as(ids.uB, () => q(`SELECT id FROM public.sync_action_approvals`))).rows).toHaveLength(0);

    for (let i = 0; i < 29; i += 1) await as(ids.uEditor, () => approve(ids.tA, ids.botA, { greeting: 'R' }));
    await rejects(ids.uEditor, () => approve(ids.tA, ids.botA, { greeting: 'R' }), /sync_rate_limited/);
  });
});
