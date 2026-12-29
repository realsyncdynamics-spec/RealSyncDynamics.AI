import { randomUUID } from 'node:crypto';
import { it, expect } from 'vitest';
import { openDb, closeDb, getDbUrl, createTenantWithMember } from './db-helpers';

// Isolated TEST_DB_URL only. openDb starts a transaction, closeDb rolls it back.
it.skipIf(!getDbUrl())('Voice 100: one paid period, shared euro limit, no change to the trial', async () => {
  const ctx = await openDb();
  try {
    const { tenantId: t } = await createTenantWithMember(ctx);
    const q = (sql: string, values: unknown[] = []) => ctx.client.query(sql, values);
    // Existing voice bot, as in voice-closing-callback.db.test.ts. This
    // exercises the paid-period RPC, not new-customer provisioning.
    const bot = await ctx.withClaims({ role: 'service_role' }, async () => {
      await q(`INSERT INTO public.subscriptions (tenant_id, plan_key, status)
        VALUES ($1,'growth','active') ON CONFLICT (tenant_id) DO UPDATE
        SET plan_key='growth',status='active',stripe_price_id=NULL,past_due_since=NULL`, [t]);
      return (await q("INSERT INTO public.bots(tenant_id,name,channel) VALUES ($1,'Test','voice') RETURNING id",[t])).rows[0].id;
    });
    const sub = 'sub_' + randomUUID();
    const ref = 'CA' + randomUUID().replaceAll('-', '');
    await q(`insert into public.bot_usage_limits(tenant_id,config_source,voice_seconds_monthly,
      cost_eur_monthly,voice_max_call_seconds,voice_max_concurrent_calls,voice_cost_usd_per_minute,
      ai_cost_usd_per_minute_estimate,eur_per_usd) values ($1,'seed:test',900,2,600,1,0.12,0.05,1)`,[t]);
    await q(`insert into public.entitlement_grants(tenant_id,product_id,plan_key,source,
      purchase_reference,stripe_subscription_id,stripe_customer_id,quantity,status)
      select $1,id,'voice_agent_voice_100','voice_subscription',$2,$2,'cus_fixture',1,'active'
      from public.products where stripe_price_id='internal_voice_agent_voice_100'`,[t,sub]);
    const budget = async () => (await q('select * from public.voice100_budget($1)',[t])).rows;
    const call = async () => (await q("select * from public.voice100_reserve_paid($1,$2,'twilio',$3,6000)",[t,bot,ref])).rows[0];
    const ai = async (usd: number) => (await q(`select * from public.voice100_reserve_ai(
      $1,$2,$3,$4,$5::jsonb)`,[t,bot,randomUUID(),usd,JSON.stringify({ channel:'voice',call_ref:ref })])).rows[0];
    await ctx.withClaims({ role:'service_role' }, async () => {
      expect(await budget()).toHaveLength(0);
      expect((await call()).decision).toBe('deny');
    });
    const now = Math.floor(Date.now()/1000);
    const raw = { livemode:true, lines:{ has_more:false, data:[{ quantity:1,
      pricing:{ price_details:{ price:'price_1UrmugREjTWueUcGVnxPFIEj' } },
      period:{ start:now-86400, end:now+29*86400 } }] } };
    await q(`insert into public.stripe_invoices(stripe_invoice_id,stripe_customer_id,stripe_subscription_id,
      status,amount_paid_cents,amount_remaining_cents,currency,billing_reason,raw)
      values ($1,'cus_fixture',$2,'paid',4900,0,'eur','subscription_create',$3::jsonb)`,
      ['in_'+randomUUID(),sub,JSON.stringify(raw)]);
    await ctx.withClaims({ role:'service_role' }, async () => {
      const first = (await budget())[0];
      expect(Number(first.seconds_left)).toBe(6000);
      expect(Number(first.euros_left)).toBe(20);
      expect((await ai(1)).decision).toBe('deny');
      const opened = await call();
      expect(opened.decision).toBe('allow');
      expect((await call()).decision).toBe('existing');
      expect(Number((await budget())[0].seconds_left)).toBe(5400);
      expect((await ai(18.81)).decision).toBe('deny');
      expect((await ai(18.8)).decision).toBe('allow');
      expect(Number((await budget())[0].euros_left)).toBe(0);
      expect((await ai(0.01)).decision).toBe('deny');
      await q("select * from public.bot_usage_settle($1,'measured',75,NULL,'{}')",[opened.reservation_id]);
      const settled = (await budget())[0];
      expect(Number(settled.seconds_left)).toBe(5925);
      expect(Number(settled.euros_left)).toBeCloseTo(1.05);
    });
    const original = (await q('select * from public.bot_usage_limits where tenant_id=$1',[t])).rows[0];
    expect(Number(original.voice_seconds_monthly)).toBe(900);
    expect(Number(original.cost_eur_monthly)).toBe(2);
    await q("update public.stripe_invoices set status='void' where stripe_subscription_id=$1",[sub]);
    await ctx.withClaims({ role:'service_role' }, async () => expect(await budget()).toHaveLength(0));
  } finally { await closeDb(ctx); }
});
