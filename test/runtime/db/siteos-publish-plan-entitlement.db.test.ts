/**
 * M1 Landingpage-Builder (L2) — `siteos.publish` aus dem echten Auflöser.
 *
 * ## Warum gegen echtes Postgres
 *
 * `gateSitePublish()` (siteos/publish-gate) fragt ausschließlich
 * `tenant_entitlements()` nach `siteos.publish`. Welcher Plan den Key mit
 * welchem Wert trägt, steht im Katalog der Migrationen
 * (`20260912170000_siteos_builder_entitlements.sql` und Nachfolger), wann ein
 * Abo zählt, im CTE `abo_wirksam` (`20260928160000_wp2a_trial_end_expiry.sql`).
 * `test/billing/builder-checkout-path.test.ts` bildet beides nur mit einem
 * Stand-in aus `PLAN_ENTITLEMENTS` nach — diese Datei prüft das echte SQL.
 *
 * Bewusst KEINE Migration neu angewendet und kein Schema-Ausschnitt: Die
 * Datei läuft gegen das voll migrierte Schema (CI-Job „Migration validation“),
 * damit sie den aktuellen Auflöser und den aktuellen Katalog sieht und nicht
 * einen älteren Stand.
 *
 * Erwartung (Pricing-SSoT `shared/pricing.ts`, PLAN_ENTITLEMENTS):
 *   Starter in Testphase / aktiv      → siteos.publish = 1
 *   Starter, Testphase abgelaufen     → siteos.publish = 0 (Free-Satz)
 *   Governance Launch (Einmalkauf)    → siteos.builder = 1, siteos.publish = 0
 *   Governance Launch + Starter-Abo   → siteos.publish = 1 (Vereinigung per MAX)
 *
 * Ohne TEST_DB_URL wird übersprungen (Muster der übrigen *.db.test.ts); in CI
 * erzwingt REQUIRE_DB_TESTS=1 den Lauf.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeDb, createTenantWithMember, getDbUrl, openDb, type DbCtx } from './db-helpers';

const skip = !getDbUrl();
const d = skip ? describe.skip : describe;

const TAG = 86_400_000;

/** Als Server aufrufen — wie trial-expiry.db.test.ts (JSON-Setting request.jwt.claims). */
async function alsServer(ctx: DbCtx): Promise<void> {
  await ctx.client.query(`SELECT set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ role: 'service_role' })]);
}

/** Abo des Mandanten setzen. Der tenants-Trigger hat bereits ein Free-Abo angelegt → Upsert. */
async function abo(
  ctx: DbCtx,
  tenantId: string,
  planKey: string,
  status: string,
  trialEnd: string | null = null,
): Promise<void> {
  await ctx.client.query(
    `INSERT INTO public.subscriptions (tenant_id, plan_key, status, trial_end, trial_ends_at)
     VALUES ($1, $2, $3, $4, NULL)
     ON CONFLICT (tenant_id) DO UPDATE
       SET plan_key = EXCLUDED.plan_key,
           status = EXCLUDED.status,
           trial_end = EXCLUDED.trial_end,
           trial_ends_at = NULL,
           stripe_price_id = NULL,
           past_due_since = NULL,
           updated_at = now()`,
    [tenantId, planKey, status, trialEnd],
  );
}

/** Einmalkauf Governance Launch, so wie stripe-webhook/recordOneTimePurchase ihn schreibt (Kernspalten). */
async function governanceLaunchGrant(ctx: DbCtx, tenantId: string): Promise<void> {
  await ctx.client.query(
    `INSERT INTO public.entitlement_grants (tenant_id, product_id, plan_key, source, purchase_reference)
     SELECT $1, p.id, 'governance_launch', 'one_time_purchase', 'cs_test_builder_fixture'
       FROM public.products p
      WHERE p.default_for_plan_key = 'governance_launch'
      LIMIT 1`,
    [tenantId],
  );
}

async function wert(ctx: DbCtx, tenantId: string, key: string): Promise<number | undefined> {
  const res = await ctx.client.query<{ value: number }>(
    'SELECT value FROM public.tenant_entitlements($1::uuid) WHERE key = $2',
    [tenantId, key],
  );
  const row = res.rows[0];
  return row === undefined ? undefined : Number(row.value);
}

/** Wie gateSitePublish: fehlender Key oder 0 = verweigert. */
async function darfVeroeffentlichen(ctx: DbCtx, tenantId: string): Promise<boolean> {
  const v = await wert(ctx, tenantId, 'siteos.publish');
  return v !== undefined && v !== 0;
}

d('tenant_entitlements — siteos.publish je Plan (M1 Builder, L2)', () => {
  let ctx: DbCtx;
  let tenantId: string;

  beforeEach(async () => {
    ctx = await openDb();
    ({ tenantId } = await createTenantWithMember(ctx));
    await alsServer(ctx);
  });

  afterEach(async () => {
    await closeDb(ctx);
  });

  it('Vorbedingung: Katalog führt Starter und Governance Launch', async () => {
    const res = await ctx.client.query<{ default_for_plan_key: string }>(
      `SELECT DISTINCT default_for_plan_key FROM public.products
        WHERE default_for_plan_key IN ('starter', 'governance_launch')
        ORDER BY default_for_plan_key`,
    );
    expect(res.rows.map((r) => r.default_for_plan_key)).toEqual(['governance_launch', 'starter']);
  });

  it('ohne Kauf (Free-Abo aus dem Trigger) → siteos.publish nicht gewährt', async () => {
    expect(await darfVeroeffentlichen(ctx, tenantId)).toBe(false);
  });

  it('Starter in der Testphase → siteos.publish = 1', async () => {
    await abo(ctx, tenantId, 'starter', 'trialing', new Date(Date.now() + 14 * TAG).toISOString());
    expect(await wert(ctx, tenantId, 'siteos.publish')).toBe(1);
    expect(await wert(ctx, tenantId, 'siteos.builder')).toBe(1);
  });

  it('Starter aktiv → siteos.publish = 1', async () => {
    await abo(ctx, tenantId, 'starter', 'active');
    expect(await wert(ctx, tenantId, 'siteos.publish')).toBe(1);
  });

  it('Starter, Testphase abgelaufen → nicht gewährt', async () => {
    await abo(ctx, tenantId, 'starter', 'trialing', new Date(Date.now() - 1 * TAG).toISOString());
    expect(await darfVeroeffentlichen(ctx, tenantId)).toBe(false);
  });

  it('Starter gekündigt → nicht gewährt', async () => {
    await abo(ctx, tenantId, 'starter', 'canceled');
    expect(await darfVeroeffentlichen(ctx, tenantId)).toBe(false);
  });

  it('Governance Launch (Einmalkauf) → siteos.builder = 1, siteos.publish = 0', async () => {
    await governanceLaunchGrant(ctx, tenantId);
    expect(await wert(ctx, tenantId, 'siteos.builder')).toBe(1);
    expect(await wert(ctx, tenantId, 'siteos.publish')).toBe(0);
    expect(await darfVeroeffentlichen(ctx, tenantId)).toBe(false);
  });

  it('Governance Launch + Starter-Abo → siteos.publish = 1 (Vereinigung per MAX)', async () => {
    await governanceLaunchGrant(ctx, tenantId);
    await abo(ctx, tenantId, 'starter', 'active');
    expect(await wert(ctx, tenantId, 'siteos.publish')).toBe(1);
  });
});
