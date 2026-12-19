/**
 * S1 (docs/architecture/runtime-security-plan-2026-12.md) — DB-Nachweis für
 * die Freigabe einer LLM-Reservierung über cost_writer_settle mit gemessen 0,
 * wie finalizeLlmReservation (supabase/functions/_shared/cost-cap.ts) sie nutzt.
 *
 * Bewiesen gegen das voll migrierte Schema:
 *   - Freigabe (0 Einheiten) gibt den Deckel sofort wieder frei
 *   - zweite Freigabe derselben Reservierung wird abgelehnt (keine Gutschrift)
 *   - Freigabe nach dem Sweep storniert die Schätzung, Summe = 0
 *   - Sweep nach erfolgter Freigabe verbucht nichts mehr
 * Atomare Reservierung bei parallelen Aufrufen: cost-ledger-atomic-reserve.db.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeDb, createTenantWithMember, getDbUrl, openDb, type DbCtx } from './db-helpers';

const d = getDbUrl() ? describe : describe.skip;

async function setCap(ctx: DbCtx, tenantId: string, usd: number) {
  await ctx.client.query(
    `INSERT INTO public.tenant_cost_caps (tenant_id, llm_usd_monthly, warn_threshold)
     VALUES ($1, $2, 0.99)
     ON CONFLICT (tenant_id) DO UPDATE SET llm_usd_monthly = EXCLUDED.llm_usd_monthly`,
    [tenantId, usd],
  );
}

async function reserve(ctx: DbCtx, tenantId: string, usd: number) {
  return ctx.withClaims({ role: 'service_role' }, async () => (await ctx.client.query<{
    decision: string; reservation_id: string | null;
  }>(
    `SELECT decision, reservation_id FROM public.cost_check_and_reserve(
        $1::uuid, 'llm_input', 1, $2::numeric, jsonb_build_object('agent_ref', 's1-test'))`,
    [tenantId, usd],
  )).rows[0]!);
}

async function settle(ctx: DbCtx, rid: string, units: number, price: number) {
  return ctx.withClaims({ role: 'service_role' }, async () =>
    ctx.client.query(`SELECT public.cost_writer_settle($1::uuid, 'llm_input', $2, $3)`, [rid, units, price]));
}

async function ledgerSum(ctx: DbCtx, rid: string): Promise<number> {
  const r = await ctx.client.query<{ s: string | null }>(
    `SELECT sum(units * unit_price_usd) AS s FROM public.tenant_cost_ledger WHERE reservation_id = $1`, [rid]);
  return Number(r.rows[0]!.s ?? 0);
}

async function expire(ctx: DbCtx, rid: string) {
  await ctx.client.query(
    `UPDATE public.tenant_cost_ledger SET expires_at = now() - INTERVAL '1 minute'
      WHERE reservation_id = $1 AND settled = false`, [rid]);
}

async function sweep(ctx: DbCtx) {
  return ctx.withClaims({ role: 'service_role' }, async () =>
    ctx.client.query(`SELECT public.cost_sweep_expired_reservations()`));
}

d('S1 / Freigabe einer LLM-Reservierung (DB)', () => {
  let ctx: DbCtx | null = null;
  beforeEach(async () => { ctx = await openDb(); });
  afterEach(async () => { await closeDb(ctx); ctx = null; });

  it('Freigabe mit 0 Einheiten gibt den Deckel sofort wieder frei', async () => {
    const { tenantId } = await createTenantWithMember(ctx!);
    await setCap(ctx!, tenantId, 1);
    const a = await reserve(ctx!, tenantId, 0.9);
    expect(a.decision).not.toBe('throttle');
    expect((await reserve(ctx!, tenantId, 0.9)).decision).toBe('throttle');
    await settle(ctx!, a.reservation_id!, 0, 0);
    expect(await ledgerSum(ctx!, a.reservation_id!)).toBe(0);
    expect((await reserve(ctx!, tenantId, 0.9)).decision).not.toBe('throttle');
  });

  it('zweite Freigabe derselben Reservierung wird abgelehnt', async () => {
    const { tenantId } = await createTenantWithMember(ctx!);
    await setCap(ctx!, tenantId, 10);
    const a = await reserve(ctx!, tenantId, 0.5);
    await settle(ctx!, a.reservation_id!, 0, 0);
    await expect(settle(ctx!, a.reservation_id!, 0, 0)).rejects.toThrow(/not found or already settled/);
    expect(await ledgerSum(ctx!, a.reservation_id!)).toBe(0);
  });

  it('Freigabe nach dem Sweep storniert die Schätzung, Summe 0', async () => {
    const { tenantId } = await createTenantWithMember(ctx!);
    await setCap(ctx!, tenantId, 10);
    const a = await reserve(ctx!, tenantId, 0.5);
    await expire(ctx!, a.reservation_id!);
    await sweep(ctx!);
    expect(await ledgerSum(ctx!, a.reservation_id!)).toBeCloseTo(0.5, 6);
    await settle(ctx!, a.reservation_id!, 0, 0);
    expect(await ledgerSum(ctx!, a.reservation_id!)).toBeCloseTo(0, 6);
    await expect(settle(ctx!, a.reservation_id!, 0, 0)).rejects.toThrow(/not found or already settled/);
  });

  it('Sweep nach erfolgter Freigabe verbucht nichts mehr', async () => {
    const { tenantId } = await createTenantWithMember(ctx!);
    await setCap(ctx!, tenantId, 10);
    const a = await reserve(ctx!, tenantId, 0.5);
    await settle(ctx!, a.reservation_id!, 0, 0);
    await sweep(ctx!);
    expect(await ledgerSum(ctx!, a.reservation_id!)).toBe(0);
  });

  it('gemessener Abschluss nach Fehler: genau die gemessenen Kosten', async () => {
    const { tenantId } = await createTenantWithMember(ctx!);
    await setCap(ctx!, tenantId, 10);
    const a = await reserve(ctx!, tenantId, 0.5);
    await settle(ctx!, a.reservation_id!, 30, 0.001);
    expect(await ledgerSum(ctx!, a.reservation_id!)).toBeCloseTo(0.03, 6);
  });
});
