/**
 * S2 — runtime_approval_gates ohne Selbstfreigabe. Echtes Postgres (TEST_DB_URL),
 * Migration 20261206130000_runtime_approval_gates_no_self_approval.sql.
 *
 * Geprüft: Antragsteller gibt nicht frei; Mitglied ohne Freigaberolle gibt nicht
 * frei; fremder Mandant sieht das Gate nicht; zweite Entscheidung scheitert;
 * berechtigte Rolle entscheidet genau einmal und hinterlässt einen Prüfpfad.
 * Dazu: direktes UPDATE ist entzogen, vorentschiedene Gates lassen sich nicht
 * anlegen, `requested_by` kommt aus auth.uid() und nicht aus dem Body.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeDb, openDb, requireDbOrFail, type DbCtx } from './db-helpers';

const d = requireDbOrFail('runtime-approval-gates-s2') ? describe : describe.skip;

d('runtime_approval_gates · S2 Entscheidungsweg', () => {
  let ctx: DbCtx | null = null;
  const ids = {} as {
    tA: string; tB: string;
    requester: string; approver: string; secondApprover: string;
    editor: string; viewer: string; foreignOwner: string;
    execA: string;
  };
  const q = <T extends Record<string, unknown> = Record<string, unknown>>(sql: string, p: unknown[] = []) =>
    ctx!.client.query<T>(sql, p);

  /** Als Nutzer ausführen; alles wird danach zurückgerollt (auch bei Fehlern). */
  async function as<T>(sub: string, fn: () => Promise<T>): Promise<T> {
    const sp = `sp_${Math.random().toString(36).slice(2, 10)}`;
    await q(`SAVEPOINT ${sp}`);
    try {
      await q(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub, role: 'authenticated' })]);
      await q(`SET LOCAL ROLE authenticated`);
      return await fn();
    } finally {
      await q(`ROLLBACK TO SAVEPOINT ${sp}`);
      await q(`RESET ROLE`);
    }
  }
  /** Als Nutzer ausführen und Wirkung behalten (nur für erwartete Erfolge). */
  async function asKeep<T>(sub: string, fn: () => Promise<T>): Promise<T> {
    await q(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub, role: 'authenticated' })]);
    await q(`SET LOCAL ROLE authenticated`);
    try { return await fn(); } finally { await q(`RESET ROLE`); }
  }

  const openGate = (sub: string, extra = '') =>
    asKeep(sub, () =>
      q<{ id: string; requested_by: string | null }>(
        `INSERT INTO public.runtime_approval_gates (execution_id, reason, risk_level, requested_action${extra ? ', requested_by' : ''})
         VALUES ($1, 'S2-Test', 'high', 'crm.export'${extra ? `, '${extra}'` : ''})
         RETURNING id, requested_by`,
        [ids.execA],
      ),
    ).then((r) => r.rows[0]!);

  const decide = (gateId: string, decision: string, reason: string | null = null) =>
    q<{ id: string; status: string; decided_by: string | null }>(
      `SELECT id, status, decided_by FROM public.decide_approval_gate($1, $2, $3)`,
      [gateId, decision, reason],
    );

  beforeEach(async () => {
    ctx = await openDb();
    const tenant = async (n: string) =>
      (await q<{ id: string }>(`INSERT INTO public.tenants(name) VALUES ($1) RETURNING id`, [n])).rows[0]!.id;
    const user = async () =>
      (await q<{ id: string }>(`INSERT INTO auth.users(email) VALUES ($1) RETURNING id`, [
        `s2_${Date.now()}_${Math.random().toString(36).slice(2, 10)}@example.com`,
      ])).rows[0]!.id;

    ids.tA = await tenant(`s2-A-${Date.now()}`);
    ids.tB = await tenant(`s2-B-${Date.now()}`);
    ids.requester = await user();
    ids.approver = await user();
    ids.secondApprover = await user();
    ids.editor = await user();
    ids.viewer = await user();
    ids.foreignOwner = await user();

    // Antragsteller ist selbst admin: die Selbstfreigabe muss trotz Freigaberolle scheitern.
    await q(
      `INSERT INTO public.memberships(tenant_id, user_id, role) VALUES
         ($1,$2,'admin'), ($1,$3,'owner'), ($1,$4,'admin'),
         ($1,$5,'editor'), ($1,$6,'viewer_auditor'), ($7,$8,'owner')`,
      [ids.tA, ids.requester, ids.approver, ids.secondApprover, ids.editor, ids.viewer, ids.tB, ids.foreignOwner],
    );
    ids.execA = (await q<{ id: string }>(
      `INSERT INTO public.runtime_executions(tenant_id, agent_id, skill_id, status, input_hash)
       VALUES ($1, 'agent-s2', 'crm.export', 'awaiting_approval', $2) RETURNING id`,
      [ids.tA, 'c'.repeat(64)],
    )).rows[0]!.id;
  });

  afterEach(async () => {
    await closeDb(ctx);
    ctx = null;
  });

  it('stempelt requested_by aus auth.uid() und ignoriert einen Body-Wert', async () => {
    const gate = await openGate(ids.requester, ids.approver);
    expect(gate.requested_by).toBe(ids.requester);
  });

  it('lässt kein vorentschiedenes Gate anlegen', async () => {
    await expect(
      as(ids.requester, () =>
        q(`INSERT INTO public.runtime_approval_gates (execution_id, reason, risk_level, requested_action, status)
           VALUES ($1, 'x', 'high', 'crm.export', 'granted')`, [ids.execA]),
      ),
    ).rejects.toThrow(/approval_gate_must_start_pending/);
  });

  it('Antragsteller kann sein eigenes Gate nicht freigeben', async () => {
    const gate = await openGate(ids.requester);
    await expect(as(ids.requester, () => decide(gate.id, 'granted'))).rejects.toThrow(/approval_gate_self_approval/);
  });

  it('Mitglied ohne Freigaberolle (editor, viewer_auditor) kann nicht entscheiden', async () => {
    const gate = await openGate(ids.requester);
    await expect(as(ids.editor, () => decide(gate.id, 'granted'))).rejects.toThrow(/approval_gate_forbidden_role/);
    await expect(as(ids.viewer, () => decide(gate.id, 'denied'))).rejects.toThrow(/approval_gate_forbidden_role/);
  });

  it('Owner eines fremden Mandanten kann nicht entscheiden und erfährt nichts über das Gate', async () => {
    const gate = await openGate(ids.requester);
    await expect(as(ids.foreignOwner, () => decide(gate.id, 'granted'))).rejects.toThrow(/approval_gate_not_found/);
    // Unbekannte ID liefert dieselbe Meldung.
    await expect(
      as(ids.foreignOwner, () => decide('00000000-0000-0000-0000-000000000000', 'granted')),
    ).rejects.toThrow(/approval_gate_not_found/);
  });

  it('ohne Anmeldung wird nichts entschieden (fail-closed)', async () => {
    const gate = await openGate(ids.requester);
    // openGate hat transaktionslokale Claims gesetzt – hier bewusst leeren.
    await q(`SELECT set_config('request.jwt.claims', '{}', true)`);
    const sp = 'sp_unauth';
    await q(`SAVEPOINT ${sp}`);
    try {
      await expect(decide(gate.id, 'granted')).rejects.toThrow(/approval_gate_unauthenticated/);
    } finally {
      await q(`ROLLBACK TO SAVEPOINT ${sp}`);
    }
  });

  it('ungültige Entscheidung wird abgewiesen', async () => {
    const gate = await openGate(ids.requester);
    await expect(as(ids.approver, () => decide(gate.id, 'expired'))).rejects.toThrow(/approval_gate_invalid_decision/);
  });

  it('berechtigte Rolle entscheidet genau einmal; zweite Entscheidung scheitert', async () => {
    const gate = await openGate(ids.requester);

    const first = await asKeep(ids.approver, () => decide(gate.id, 'granted', 'Vier-Augen geprüft'));
    expect(first.rows[0]).toMatchObject({ id: gate.id, status: 'granted', decided_by: ids.approver });

    await expect(as(ids.secondApprover, () => decide(gate.id, 'denied'))).rejects.toThrow(/approval_gate_not_pending/);
    await expect(as(ids.approver, () => decide(gate.id, 'granted'))).rejects.toThrow(/approval_gate_not_pending/);

    const audit = await q<{ decision: string; decided_by: string; decider_role: string; requested_by: string; reason: string; tenant_id: string }>(
      `SELECT decision, decided_by, decider_role, requested_by, reason, tenant_id
         FROM public.runtime_approval_gate_decisions WHERE gate_id = $1`,
      [gate.id],
    );
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0]).toMatchObject({
      decision: 'granted',
      decided_by: ids.approver,
      decider_role: 'owner',
      requested_by: ids.requester,
      reason: 'Vier-Augen geprüft',
      tenant_id: ids.tA,
    });
  });

  it('direktes UPDATE durch Mitglieder ist entzogen', async () => {
    const gate = await openGate(ids.requester);
    for (const sub of [ids.requester, ids.approver]) {
      let changed = 0;
      try {
        changed = await as(sub, async () =>
          (await q(`UPDATE public.runtime_approval_gates SET status = 'granted', decided_by = $2 WHERE id = $1`, [gate.id, sub])).rowCount ?? 0,
        );
      } catch (err) {
        expect(String(err)).toMatch(/permission denied/i);
      }
      expect(changed).toBe(0);
    }
    const row = await q<{ status: string }>(`SELECT status FROM public.runtime_approval_gates WHERE id = $1`, [gate.id]);
    expect(row.rows[0]!.status).toBe('pending');
  });

  it('Prüftabelle ist für Mitglieder nicht beschreibbar', async () => {
    const gate = await openGate(ids.requester);
    await expect(
      as(ids.approver, () =>
        q(`INSERT INTO public.runtime_approval_gate_decisions
             (gate_id, execution_id, tenant_id, decision, decided_by, decider_role)
           VALUES ($1, $2, $3, 'granted', $4, 'owner')`, [gate.id, ids.execA, ids.tA, ids.approver]),
      ),
    ).rejects.toThrow(/permission denied/i);
  });
});
