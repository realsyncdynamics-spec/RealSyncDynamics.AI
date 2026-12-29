import { randomUUID } from 'node:crypto';
import { it, expect } from 'vitest';
import { openDb, closeDb, getDbUrl, createTenantWithMember } from './db-helpers';

// Isolated TEST_DB_URL only. openDb starts a transaction, closeDb rolls it back.
const offers = [[100,"price_1UrmugREjTWueUcGVnxPFIEj",4900],[250,"price_1UrvwZREjTWueUcGZfwZJqIP",10900],[500,"price_1UrvwaREjTWueUcGZ23aFIOu",19900],[1000,"price_1UrvwbREjTWueUcGsiOmSkEy",36900],[2500,"price_1UrvwcREjTWueUcGcYtCibVk",84900],[5000,"price_1UrvwdREjTWueUcGrz4Qur47",159900]] as const;
for (const [minutes, price, cents] of offers) {
it.skipIf(!getDbUrl())('Paid voice package ' + minutes + ' with a standalone bot and expiring bonus', async () => {
  const seconds = minutes * 60;
  const euros = minutes / 5;
  const ctx = await openDb();
  try {
    const { tenantId: t } = await createTenantWithMember(ctx);
    const q = (sql: string, values: unknown[] = []) => ctx.client.query(sql, values);
    const sub = 'sub_' + randomUUID();
    const ref = 'CA' + randomUUID().replaceAll('-', '');
    await q(`insert into public.bot_usage_limits(tenant_id,config_source,voice_seconds_monthly,
      cost_eur_monthly,voice_max_call_seconds,voice_max_concurrent_calls,voice_cost_usd_per_minute,
      ai_cost_usd_per_minute_estimate,eur_per_usd) values ($1,'seed:test',900,2,600,1,0.12,0.05,1)`,[t]);
    await q(`insert into public.entitlement_grants(tenant_id,product_id,plan_key,source,
      purchase_reference,stripe_subscription_id,stripe_customer_id,quantity,status)
      select $1,id,'voice_agent_voice_${minutes}','voice_subscription',$2,$2,'cus_fixture',1,'active'
      from public.products where stripe_price_id='internal_voice_agent_voice_${minutes}'`,[t,sub]);
    const bot = await ctx.withClaims({ role: 'service_role' }, async () =>
      (await q("INSERT INTO public.bots(tenant_id,name,channel) VALUES ($1,'Test','voice') RETURNING id",[t])).rows[0].id);
    const budget = async () => (await q('select * from public.voice_pack_budget($1)',[t])).rows;
    const call = async () => (await q("select * from public.voice_pack_reserve_paid($1,$2,'twilio',$3,$4)",[t,bot,ref,seconds])).rows[0];
    const ai = async (usd: number) => (await q(`select * from public.voice_pack_reserve_ai(
      $1,$2,$3,$4,$5::jsonb)`,[t,bot,randomUUID(),usd,JSON.stringify({ channel:'voice',call_ref:ref })])).rows[0];
    await ctx.withClaims({ role:'service_role' }, async () => {
      expect(await budget()).toHaveLength(0);
      expect((await call()).decision).toBe('deny');
    });
    const now = Math.floor(Date.now()/1000);
    const raw = { livemode:true, lines:{ has_more:false, data:[{ quantity:1,
      pricing:{ price_details:{ price } },
      period:{ start:now-86400, end:now+29*86400 } }] } };
    await q(`insert into public.stripe_invoices(stripe_invoice_id,stripe_customer_id,stripe_subscription_id,
      status,amount_paid_cents,amount_remaining_cents,currency,billing_reason,raw)
      values ($1,'cus_fixture',$2,'paid',$4,0,'eur','subscription_create',$3::jsonb)`,
      ['in_'+randomUUID(),sub,JSON.stringify(raw),cents]);
    await ctx.withClaims({ role:'service_role' }, async () => {
      const first = (await budget())[0];
      expect(Number(first.seconds_left)).toBe(seconds);
      expect(Number(first.euros_left)).toBe(euros);
      expect((await ai(1)).decision).toBe('deny');
      const opened = await call();
      expect(opened.decision).toBe('allow');
      expect((await call()).decision).toBe('existing');
      expect(Number((await budget())[0].seconds_left)).toBe(seconds-600);
      expect((await ai(euros-1.19)).decision).toBe('deny');
      expect((await ai(euros-1.2)).decision).toBe('allow');
      expect(Number((await budget())[0].euros_left)).toBe(0);
      expect((await ai(0.01)).decision).toBe('deny');
      await q("select * from public.bot_usage_settle($1,'measured',75,NULL,'{}')",[opened.reservation_id]);
      const settled = (await budget())[0];
      expect(Number(settled.seconds_left)).toBe(seconds-75);
      expect(Number(settled.euros_left)).toBeCloseTo(1.05);
    });
    await q(`INSERT INTO public.entitlement_grants(tenant_id,product_id,source,plan_key,status,quantity,
      stripe_subscription_id,stripe_customer_id,stripe_checkout_session_id,purchase_reference,
      stripe_payment_intent_id,amount_total_cents,currency,granted_at,expires_at)
      SELECT $1,id,'one_time_purchase','voice_topup_250','active',1,$2,'cus_fixture',$3,$3,
        $4,11900,'eur',now(),to_timestamp($5)
      FROM public.products WHERE stripe_price_id='internal_voice_agent_voice_topup_250'`,
      [t,sub,'cs_'+randomUUID(),'pi_'+randomUUID(),now+29*86400]);
    await ctx.withClaims({ role:'service_role' }, async () => {
      const row = (await budget())[0];
      expect(Number(row.seconds_left)).toBe(seconds-75+15000);
      expect(Number(row.euros_left)).toBeCloseTo(51.05);
      expect(row.avatar_active).toBe(false);
    });
    await q("update public.entitlement_grants set expires_at=now() where tenant_id=$1 and source='one_time_purchase'",[t]);
    await ctx.withClaims({ role:'service_role' }, async () => {
      expect(Number((await budget())[0].bonus_seconds)).toBe(0);
    });
    const original = (await q('select * from public.bot_usage_limits where tenant_id=$1',[t])).rows[0];
    expect(Number(original.voice_seconds_monthly)).toBe(900);
    expect(Number(original.cost_eur_monthly)).toBe(2);
    await q("update public.stripe_invoices set status='void' where stripe_subscription_id=$1",[sub]);
    await ctx.withClaims({ role:'service_role' }, async () => expect(await budget()).toHaveLength(0));
  } finally { await closeDb(ctx); }
});

}
