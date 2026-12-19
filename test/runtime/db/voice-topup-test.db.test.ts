// SQL regression tests against throwaway Postgres, never a project database.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyMigration, closeDb, openDb, requireDbOrFail, type DbCtx } from './db-helpers';
import { VOICE_STANDALONE_OFFERS, VOICE_STANDALONE_TOPUP } from '../../../shared/pricing';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '../../../supabase/migrations');
const MIGRATION = '20261219190000_voice_selfservice_topup_test.sql';
const d = requireDbOrFail('voice-topup-test') ? describe : describe.skip;
type Order = { id: string; tenant_id: string; state: string; available_test_minutes: number };
d('voice sandbox top-up order: atomic, sticky and tenant-bound', () => {
  let db: DbCtx;
  let a: string;
  let b: string;
  const tenant = async () => (await db.client.query<{id:string}>('INSERT INTO public.tenants(name) VALUES ($1) RETURNING id', ['voice-topup-db-' + randomUUID()])).rows[0]!.id;
  beforeEach(async () => {
    db = await openDb();
    // Minimal harness doesn't include billing catalog; full CI already has it.
    const exists = (await db.client.query<{ catalog: string | null }>("SELECT to_regclass('public.products')::text AS catalog")).rows[0].catalog;
    if (!exists) {
      await db.client.query(`
        CREATE TABLE public.products (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), stripe_price_id text UNIQUE NOT NULL, name text NOT NULL);
        CREATE TABLE public.entitlements (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), key text UNIQUE NOT NULL);
        CREATE TABLE public.product_entitlements (product_id uuid REFERENCES public.products(id), entitlement_id uuid REFERENCES public.entitlements(id), value integer NOT NULL, UNIQUE(product_id, entitlement_id));
        INSERT INTO public.entitlements(key) VALUES ('bots.voice'),('bots.enabled'),('bots.human_handoff'),('limit.bot_voice_minutes_monthly');
      `);
    }
    const installed = (await db.client.query<{ tbl: string | null }>("SELECT to_regclass('public.voice_topup_test_orders')::text AS tbl")).rows[0].tbl;
    if (!installed) await applyMigration(db, DIR, MIGRATION);
    a = await tenant(); b = await tenant();
  });
  afterEach(async () => { await closeDb(db); });
  const prepare = async (tenantId: string, req = randomUUID()): Promise<Order> => db.withClaims({ role: 'service_role' }, async () =>
    (await db.client.query<Order>('SELECT * FROM public.voice_topup_test_prepare($1,$2)', [tenantId,req])).rows[0]!);
  const apply = async (id: string, tenantId: string, session: string | null, pi: string | null, result: string): Promise<Order> =>
    db.withClaims({ role: 'service_role' }, async () =>
      (await db.client.query<Order>('SELECT * FROM public.voice_topup_test_apply($1,$2,$3,$4,$5)', [id,tenantId,session,pi,result])).rows[0]!);
  const sid = () => 'cs_test_' + randomUUID().replaceAll('-','');
  const pid = () => 'pi_' + randomUUID().replaceAll('-','');

  it('creates exactly the six intended catalog minute limits and neither credits nor purchases', async () => {
    const rows = await db.client.query<{price:string;value:number}>(`
      SELECT p.stripe_price_id AS price, pe.value FROM public.products p
      JOIN public.product_entitlements pe ON pe.product_id=p.id
      JOIN public.entitlements e ON e.id=pe.entitlement_id
      WHERE e.key='limit.bot_voice_minutes_monthly'
      AND p.stripe_price_id LIKE 'internal_voice_agent_minutes_%_v20261219'
      ORDER BY pe.value`);
    expect(rows.rows).toEqual(VOICE_STANDALONE_OFFERS.map(o=>({price:'internal_voice_agent_'+o.id,value:o.monthlyMinutes})));
    expect((await prepare(a)).available_test_minutes).toBe(0);
  });
  it('same request prepares same order, different tenant never shares order', async () => {
    const request = randomUUID();
    const first = await prepare(a,request);
    expect((await prepare(a,request)).id).toBe(first.id);
    expect((await prepare(b,request)).id).not.toBe(first.id);
  });
  it('binding checkout is not credit; duplicate payment produces exactly 250 once', async () => {
    const o = await prepare(a), s=sid(), p=pid();
    expect((await apply(o.id,a,s,null,'bind')).available_test_minutes).toBe(0);
    expect((await apply(o.id,a,s,p,'credited')).available_test_minutes).toBe(VOICE_STANDALONE_TOPUP.minutes);
    expect((await apply(o.id,a,s,p,'credited')).available_test_minutes).toBe(250);
    const count = await db.client.query<{n:string}>('SELECT count(*) AS n FROM public.voice_topup_test_orders WHERE tenant_id=$1',[a]);
    expect(Number(count.rows[0].n)).toBe(1);
  });
  it('refund-before-payment is permanently revoked, including late bind or duplicate paid event', async () => {
    const o=await prepare(a),s=sid(),p=pid();
    expect((await apply(o.id,a,null,p,'revoked')).state).toBe('revoked');
    expect((await apply(o.id,a,s,null,'bind')).available_test_minutes).toBe(0);
    expect((await apply(o.id,a,s,p,'credited')).state).toBe('revoked');
    expect((await apply(o.id,a,s,p,'credited')).available_test_minutes).toBe(0);
  });
  it('refund after payment removes test entitlement and cannot reactivate it', async () => {
    const o=await prepare(a),s=sid(),p=pid();
    await apply(o.id,a,s,p,'credited');
    expect((await apply(o.id,a,null,p,'revoked')).available_test_minutes).toBe(0);
    expect((await apply(o.id,a,s,p,'credited')).state).toBe('revoked');
  });
  it('different tenant, changed identifiers, and replay with a second order denied', async () => {
    const o = await prepare(a), other = await prepare(b), s=sid(), p=pid();
    await expect(apply(o.id,b,s,p,'credited')).rejects.toThrow('VOICE_TOPUP_TEST_ORDER_NOT_FOUND');
    await apply(o.id,a,s,p,'credited');
    await expect(apply(o.id,a,sid(),p,'credited')).rejects.toThrow('VOICE_TOPUP_TEST_BINDING_CONFLICT');
    await expect(apply(o.id,a,s,pid(),'credited')).rejects.toThrow('VOICE_TOPUP_TEST_BINDING_CONFLICT');
    await expect(apply(other.id,b,s,pid(),'credited')).rejects.toThrow();
    await expect(apply(other.id,b,sid(),p,'credited')).rejects.toThrow();
  });
  it('invalid checkout, missing PI and invalid state fail closed', async () => {
    const o=await prepare(a);
    await expect(apply(o.id,a,'cs_live_wrong',pid(),'credited')).rejects.toThrow('VOICE_TOPUP_TEST_INVALID_RESULT');
    await expect(apply(o.id,a,sid(),null,'credited')).rejects.toThrow('VOICE_TOPUP_TEST_INVALID_RESULT');
    await expect(apply(o.id,a,sid(),pid(),'active')).rejects.toThrow('VOICE_TOPUP_TEST_INVALID_RESULT');
  });
  it('authenticated role cannot read, prepare, apply or update test orders', async () => {
    const o=await prepare(a);
    const claims = {role:'authenticated',sub:randomUUID()};
    await expect(db.withClaims(claims,()=>db.client.query('SELECT * FROM public.voice_topup_test_orders'))).rejects.toThrow();
    await expect(db.withClaims(claims,()=>db.client.query('SELECT * FROM public.voice_topup_test_prepare($1,$2)',[a,randomUUID()]))).rejects.toThrow();
    await expect(db.withClaims(claims,()=>db.client.query('SELECT * FROM public.voice_topup_test_apply($1,$2,$3,$4,$5)',[o.id,a,sid(),pid(),'credited']))).rejects.toThrow();
    await expect(db.withClaims(claims,()=>db.client.query("UPDATE public.voice_topup_test_orders SET state='credited' WHERE id=$1",[o.id]))).rejects.toThrow();
  });
});
