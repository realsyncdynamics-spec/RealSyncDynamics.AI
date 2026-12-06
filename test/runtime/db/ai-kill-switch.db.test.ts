/**
 * S3 (docs/architecture/runtime-security-plan-2026-12.md) — DB-Nachweis für
 * Migration 20261206150000_s3_ai_kill_switch.sql: Prüffunktion, Rechte, RLS.
 * Läuft nur in der CI gegen das voll migrierte, flüchtige Test-Schema;
 * keine Staging- oder Produktionsdatenbank.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeDb, createTenantWithMember, getDbUrl, openDb, type DbCtx } from './db-helpers';

const d = getDbUrl() ? describe : describe.skip;

async function verdict(ctx: DbCtx, tenantId: string | null) {
  return ctx.withClaims({ role: 'service_role' }, async () => (await ctx.client.query<{
    allowed: boolean; scope: string | null; reason: string | null;
  }>(`SELECT * FROM public.ai_execution_allowed($1::uuid)`, [tenantId])).rows[0]!);
}

d('S3 / ai_execution_allowed (DB)', () => {
  let ctx: DbCtx | null = null;
  beforeEach(async () => { ctx = await openDb(); });
  afterEach(async () => { await closeDb(ctx); ctx = null; });

  it('Standard: erlaubt (globale Zeile vorhanden, Mandant ohne Einstellung)', async () => {
    const { tenantId } = await createTenantWithMember(ctx!);
    expect(await verdict(ctx!, tenantId)).toMatchObject({ allowed: true });
  });

  it('Mandant pausiert → scope tenant mit Grund; anderer Mandant unberührt', async () => {
    const a = await createTenantWithMember(ctx!);
    const b = await createTenantWithMember(ctx!);
    await ctx!.client.query(
      `INSERT INTO public.tenant_security_settings (tenant_id, ai_execution_paused, ai_paused_reason)
       VALUES ($1, true, 'Vorfall') ON CONFLICT (tenant_id) DO UPDATE SET ai_execution_paused = true, ai_paused_reason = 'Vorfall'`,
      [a.tenantId]);
    expect(await verdict(ctx!, a.tenantId)).toMatchObject({ allowed: false, scope: 'tenant', reason: 'Vorfall' });
    expect(await verdict(ctx!, b.tenantId)).toMatchObject({ allowed: true });
  });

  it('global pausiert → alle Mandanten und mandantenlose Aufrufe gesperrt', async () => {
    const { tenantId } = await createTenantWithMember(ctx!);
    await ctx!.client.query(`UPDATE public.platform_ai_controls SET ai_execution_paused = true, reason = 'Wartung' WHERE id = 1`);
    expect(await verdict(ctx!, tenantId)).toMatchObject({ allowed: false, scope: 'global' });
    expect(await verdict(ctx!, null)).toMatchObject({ allowed: false, scope: 'global' });
  });

  it('globale Zeile fehlt → gesperrt (fail-closed)', async () => {
    const { tenantId } = await createTenantWithMember(ctx!);
    await ctx!.client.query(`DELETE FROM public.platform_ai_controls`);
    expect(await verdict(ctx!, tenantId)).toMatchObject({ allowed: false, scope: 'global' });
  });

  it('nur service_role darf prüfen; authenticated wird abgewiesen', async () => {
    const { tenantId, userId } = await createTenantWithMember(ctx!);
    await expect(ctx!.withClaims({ sub: userId, role: 'authenticated' }, async () =>
      ctx!.client.query(`SELECT * FROM public.ai_execution_allowed($1::uuid)`, [tenantId]),
    )).rejects.toThrow();
  });

  it('platform_ai_controls ist für Mandantenmitglieder weder lesbar noch schreibbar', async () => {
    const { userId } = await createTenantWithMember(ctx!);
    await expect(ctx!.withClaims({ sub: userId, role: 'authenticated' }, async () =>
      ctx!.client.query(`UPDATE public.platform_ai_controls SET ai_execution_paused = false WHERE id = 1`),
    )).rejects.toThrow();
    await expect(ctx!.withClaims({ sub: userId, role: 'authenticated' }, async () =>
      ctx!.client.query(`SELECT * FROM public.platform_ai_controls`),
    )).rejects.toThrow();
  });
});
