import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeDb, createTenantWithMember, getDbUrl, openDb, type DbCtx } from './db-helpers';
import { BETA_ENDS_AT } from '../../../supabase/functions/beta-enroll/logic';

const suite = getDbUrl() ? describe : describe.skip;
suite('Beta nach Stripe-Kündigung', () => {
  let ctx: DbCtx;
  let tenant: string;
  beforeEach(async () => {
    ctx = await openDb();
    tenant = (await createTenantWithMember(ctx)).tenantId;
    await ctx.client.query(`
      INSERT INTO public.subscriptions (tenant_id, status, plan_key, stripe_subscription_id, canceled_at)
      VALUES ($1, 'canceled', 'growth', 'sub_' || ($1::uuid)::text, now() - interval '1 day')
      ON CONFLICT (tenant_id) DO UPDATE SET status='canceled', plan_key='growth',
        stripe_subscription_id=excluded.stripe_subscription_id, canceled_at=excluded.canceled_at,
        current_period_end=null, trial_end=null, trial_ends_at=null, updated_at=now()
    `, [tenant]);
    await ctx.client.query(`
      INSERT INTO public.beta_enrollments
        (tenant_id, plan_key, ends_at, previous_status, overlay_subscription_id, overlay_version)
      SELECT tenant_id, 'growth', $2, status, id, updated_at FROM public.subscriptions WHERE tenant_id=$1
    `, [tenant, BETA_ENDS_AT]);
  });
  afterEach(async () => { await closeDb(ctx); });

  async function rights(id = tenant) {
    const { rows } = await ctx.client.query<{key: string; value: number}>(
      'SELECT key, value FROM public.tenant_entitlements_resolve($1)', [id]);
    return new Map(rows.map(row => [row.key, row.value] as const));
  }

  it('liefert nur dem richtigen Mandanten eine zeitlich begrenzte Vorschau', async () => {
    const other = (await createTenantWithMember(ctx)).tenantId;
    expect((await rights(other)).has('beta.voice_preview')).toBe(false);
    const active = await rights();
    const { rows } = await ctx.client.query('SELECT now() < $1::timestamptz AS open', [BETA_ENDS_AT]);
    expect(active.has('beta.voice_preview')).toBe(rows[0].open);
    if (rows[0].open) {
      expect(active.get('siteos.builder')).toBe(1);
      expect(active.get('bots.enabled')).toBe(1);
      expect(active.get('bots.voice') ?? 0).toBe(0);
      expect(active.get('limit.bot_voice_minutes_monthly') ?? 0).toBe(0);
    }
    await ctx.client.query("UPDATE public.beta_enrollments SET ends_at=now() WHERE tenant_id=$1", [tenant]);
    expect((await rights()).has('beta.voice_preview')).toBe(false);
  });

  it('beendet die Vorschau bei neuem Vertragsstand', async () => {
    await ctx.client.query("UPDATE public.subscriptions SET status='active' WHERE tenant_id=$1", [tenant]);
    const current = await rights();
    expect(current.has('beta.voice_preview')).toBe(false);
    expect(current.get('siteos.builder')).toBe(1);
  });
});
