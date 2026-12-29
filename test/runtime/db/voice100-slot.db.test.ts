import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { closeDb, createTenantWithMember, getDbUrl, openDb } from './db-helpers';

it.skipIf(!getDbUrl())('Voice 100 alone provides one slot for a new tenant', async () => {
  const ctx = await openDb();
  try {
    const { tenantId } = await createTenantWithMember(ctx);
    const ref = 'sub_' + randomUUID();
    await ctx.client.query(`INSERT INTO public.entitlement_grants
      (tenant_id,product_id,plan_key,source,purchase_reference,stripe_subscription_id,quantity,status)
      SELECT $1,id,'voice_agent_voice_100','voice_subscription',$2,$2,1,'active'
      FROM public.products WHERE stripe_price_id='internal_voice_agent_voice_100'`, [tenantId, ref]);
    await ctx.withClaims({ role: 'service_role' }, async () => {
      const quota = async () => (await ctx.client.query('SELECT * FROM public.bots_quota($1)',[tenantId])).rows[0];
      expect(await quota()).toMatchObject({ enabled: true, max_bots: 1, used: 0 });
      await ctx.client.query("INSERT INTO public.bots(tenant_id,name,channel) VALUES ($1,'Test','voice')",[tenantId]);
      expect(await quota()).toMatchObject({ max_bots: 1, used: 1 });
    });
  } finally { await closeDb(ctx); }
});
