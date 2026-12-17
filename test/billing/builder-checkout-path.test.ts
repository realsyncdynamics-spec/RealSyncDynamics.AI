// @vitest-environment node
/**
 * M1 Landingpage-Builder — Kaufpfad „Starter kaufen → stripe-webhook →
 * Entitlement `siteos.publish` → Builder darf veröffentlichen".
 *
 * Was hier geprüft wird (ohne Netz, ohne Stripe, ohne Supabase):
 *
 *   1. Webhook-Abbildung: `syncSubscriptionFromStripe()` aus
 *      `supabase/functions/_shared/stripe-subscription-sync.ts` — derselbe
 *      Code, den `stripe-webhook` bei `customer.subscription.*` aufruft —
 *      gegen ein realistisches Starter-Abo-Fixture (Stripe-API 2024-06-20).
 *   2. Publish-Gate: `gateSitePublish()` aus
 *      `supabase/functions/siteos/site-entitlements.ts` — derselbe Code, den
 *      `siteos/publish-gate` (Bewertung, Freigabe, Export) aufruft — mit
 *      gefälschtem `tenant_entitlements`-RPC. Fail-closed ohne Entitlement,
 *      bei leerer Antwort und bei RPC-Fehler; erlaubt mit Starter.
 *   3. Kette 1 → 2: gespeicherte Abo-Zeile → Rechte → Gate.
 *   4. Quellvertrag: Reihenfolge Signaturprüfung/Idempotenz im Webhook,
 *      Mandanten-Metadaten im Checkout, Gate vor der Bewertung.
 *   5. Ist-Stand Builder-Checkout (L3, nicht umgestellt): Der Builder-Kauf
 *      läuft als Einmalkauf Governance Launch und gewährt KEIN
 *      `siteos.publish`. Der Test hält diesen Stand fest, damit eine
 *      Umstellung bewusst erfolgt (Entscheidungsvorlage im PR #2522).
 *
 * Was hier NICHT geprüft wird (Lücken, siehe PR):
 *
 *   * Die Stripe-Signaturprüfung: Ablauf mit nach Stripe-Verfahren signierter
 *     Nutzlast in `stripe-webhook-handler.test.ts` (Handler aus
 *     `stripe-webhook/handler.ts`). Das SDK (`npm:stripe`) selbst läuft in
 *     CI nicht — kein Deno-Job, kein Node-Paket.
 *   * Der SQL-Auflöser `tenant_entitlements()` (Abo → Produkt →
 *     `product_entitlements`). Der Stand-in unten bildet nur die Plan-Rechte
 *     aus `PLAN_ENTITLEMENTS` (SSoT) und die Status-Regel aus
 *     `subscriptionGrantsPaidAccess()` ab. Dass die Migrationen dieselben
 *     Werte säen, binden `entitlement-migration-parity.test.ts` und die
 *     `*.db.test.ts` an — nicht dieser Test.
 *   * Ein echter Testmodus-Kauf (Zahlung, Webhook-Zustellung, Provisionierung).
 *
 * Hausregel (siehe test/bots/botBudget.test.ts): Module mit `npm:`/`jsr:`-
 * Specifiern werden nicht statisch importiert, sonst zieht `npm run lint` sie
 * ins tsc-Programm. Deshalb Laufzeit-Import über Pfad-Variablen — getestet
 * wird trotzdem derselbe Code wie in Produktion.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  PLAN_ENTITLEMENTS,
  planById,
  planByKey,
  planGrants,
  subscriptionGrantsPaidAccess,
} from '../../shared/pricing';

// ── Produktionsmodule (Laufzeit-Import, siehe Hausregel oben) ─────────────
const SYNC_MODULE = '../../supabase/functions/_shared/stripe-subscription-sync.ts';
const GATE_MODULE = '../../supabase/functions/siteos/site-entitlements.ts';

type Row = Record<string, unknown>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type StripeSubscriptionFixture = any;

interface SyncModule {
  syncSubscriptionFromStripe(
    admin: unknown,
    sub: StripeSubscriptionFixture,
    addonPriceIds?: ReadonlySet<string>,
  ): Promise<boolean>;
}
interface GateModule {
  gateSitePublish(admin: unknown, tenantId: string): Promise<Response | null>;
}

const loadSync = async (): Promise<SyncModule> =>
  (await import(/* @vite-ignore */ SYNC_MODULE)) as SyncModule;
const loadGate = async (): Promise<GateModule> =>
  (await import(/* @vite-ignore */ GATE_MODULE)) as GateModule;

// ── Fixture-Werte (keine echten Stripe-IDs, keine Secrets) ────────────────
const TENANT = '5a7e0000-0000-4000-8000-00000000b11d';
const CUSTOMER = 'cus_test_builder_fixture';
const SUB_ID = 'sub_test_builder_fixture';
const STARTER_PRICE = 'price_test_starter_monthly_fixture';
const ADDON_PRICE = 'price_test_addon_fixture';
const NOW_S = 1_796_000_000; // fester Zeitpunkt, kein Date.now() im Fixture
const DAY_S = 86_400;

const starter = planById('starter');
// Betrag aus der Pricing-SSoT, nicht hart kodiert.
const STARTER_UNIT_AMOUNT = Math.round(starter.price.monthlyEur * 100);

/**
 * Realistisches `customer.subscription.created`-Objekt so, wie Stripe es nach
 * einem Checkout aus `stripe-checkout` sendet: `subscription_data.metadata`
 * trägt `tenant_id` + `plan_key`, der Preis selbst hat KEINE
 * `metadata.plan_key` (Live-Stand laut stripe-webhook/index.ts:735) — der
 * Plan wird über `products.default_for_plan_key` aufgelöst.
 */
function starterSubscription(overrides: Partial<Row> = {}, priceMetadata: Row = {}): StripeSubscriptionFixture {
  return {
    id: SUB_ID,
    object: 'subscription',
    customer: CUSTOMER,
    status: starter.trialDays > 0 ? 'trialing' : 'active',
    cancel_at_period_end: false,
    canceled_at: null,
    current_period_end: NOW_S + 30 * DAY_S,
    start_date: NOW_S,
    trial_start: starter.trialDays > 0 ? NOW_S : null,
    trial_end: starter.trialDays > 0 ? NOW_S + starter.trialDays * DAY_S : null,
    livemode: false,
    metadata: { tenant_id: TENANT, plan_key: starter.planKey },
    items: {
      object: 'list',
      data: [
        {
          id: 'si_test_plan_fixture',
          object: 'subscription_item',
          quantity: 1,
          price: {
            id: STARTER_PRICE,
            object: 'price',
            active: true,
            currency: 'eur',
            livemode: false,
            metadata: priceMetadata,
            product: 'prod_test_starter_fixture',
            recurring: { interval: 'month', interval_count: 1 },
            type: 'recurring',
            unit_amount: STARTER_UNIT_AMOUNT,
          },
        },
      ],
    },
    ...overrides,
  };
}

/** In-Memory-Admin mit genau der Oberfläche, die `SubscriptionSyncAdmin` nutzt. */
function fakeSyncAdmin(tables: Record<string, Row[]>) {
  const upserts: Array<{ table: string; row: Row; options?: Row }> = [];
  return {
    upserts,
    from(table: string) {
      return {
        select(_columns?: string) {
          return {
            eq(col: string, val: unknown) {
              return {
                maybeSingle: async () => ({
                  data: (tables[table] ?? []).find((r) => r[col] === val) ?? null,
                  error: null,
                }),
              };
            },
          };
        },
        upsert: async (row: Row, options?: Row) => {
          upserts.push({ table, row, options });
          // Wie Postgres mit onConflict tenant_id: Zeile ersetzen.
          const rows = (tables[table] ??= []);
          const i = rows.findIndex((r) => r.tenant_id === row.tenant_id);
          if (i >= 0) rows[i] = { ...rows[i], ...row };
          else rows.push({ ...row });
          return { data: null, error: null };
        },
      };
    },
  };
}

const PRODUCTS: Row[] = [
  { stripe_price_id: STARTER_PRICE, default_for_plan_key: starter.planKey },
];

/**
 * Stand-in für `tenant_entitlements()` — bewusst KEIN Nachbau des SQL.
 * Status-Regel: `subscriptionGrantsPaidAccess()` (Spiegel von `abo_wirksam`).
 * Rechte: `PLAN_ENTITLEMENTS` (SSoT, per Parity-Tests an die Migrationen
 * gebunden). Kein wirksames Abo → `free_audit`.
 */
function resolverRowsFor(sub: Row | undefined, now: Date) {
  const wirksam =
    !!sub && subscriptionGrantsPaidAccess(
      sub.status as string,
      (sub.past_due_since as string | null) ?? null,
      now,
    );
  const planId = wirksam ? planByKey(sub!.plan_key as string)?.id ?? 'free_audit' : 'free_audit';
  const rechte = PLAN_ENTITLEMENTS[planId] ?? {};
  return Object.entries(rechte).map(([key, value]) => ({
    key,
    kind: key.startsWith('limit.') ? 'limit' : 'boolean',
    value,
  }));
}

function fakeGateAdmin(result: { data: unknown; error: { message: string } | null }) {
  const calls: Array<{ fn: string; args: Row }> = [];
  return {
    calls,
    rpc: async (fn: string, args: Row) => {
      calls.push({ fn, args });
      return result;
    },
  };
}

async function errorCode(res: Response): Promise<string | undefined> {
  const body = (await res.json()) as { ok: boolean; error?: { code?: string } };
  expect(body.ok).toBe(false);
  return body.error?.code;
}

// ═════════════════════════════════════════════════════════════════════════
describe('Kaufpfad-Voraussetzungen aus der Pricing-SSoT', () => {
  it('Starter wird als Abo-Checkout verkauft (nicht Einmalkauf, nicht Anfrage)', () => {
    // `stripe-checkout` setzt mode=subscription genau dann, wenn
    // purchaseMode !== 'one_time' — damit läuft der Pfad über
    // customer.subscription.created, nicht über recordOneTimePurchase.
    expect(starter.purchaseMode).toBe('checkout');
    expect(starter.price.monthlyEur).toBeGreaterThan(0);
  });

  it('Starter gewährt siteos.publish, Free Audit und Governance Launch nicht', () => {
    expect(planGrants('starter', 'siteos.publish')).toBe(true);
    expect(planGrants('free_audit', 'siteos.publish')).toBe(false);
    expect(planGrants('governance_launch', 'siteos.publish')).toBe(false);
  });
});

// ═════════════════════════════════════════════════════════════════════════
describe('stripe-webhook → subscriptions (syncSubscriptionFromStripe)', () => {
  it('Starter-Abo ohne price.metadata.plan_key → plan_key über products.default_for_plan_key', async () => {
    const { syncSubscriptionFromStripe } = await loadSync();
    const admin = fakeSyncAdmin({ products: [...PRODUCTS], subscriptions: [] });

    const applied = await syncSubscriptionFromStripe(admin, starterSubscription());

    expect(applied).toBe(true);
    expect(admin.upserts).toHaveLength(1);
    const { table, row, options } = admin.upserts[0]!;
    expect(table).toBe('subscriptions');
    // Konflikt-Ziel tenant_id ersetzt die Free-Tier-Zeile (siehe C-02-Test).
    expect(options).toEqual({ onConflict: 'tenant_id' });
    expect(row).toMatchObject({
      tenant_id: TENANT,
      stripe_customer_id: CUSTOMER,
      stripe_subscription_id: SUB_ID,
      stripe_price_id: STARTER_PRICE,
      plan_key: starter.planKey,
      billing_interval: 'month',
      unit_amount_cents: STARTER_UNIT_AMOUNT,
      currency: 'eur',
      status: starter.trialDays > 0 ? 'trialing' : 'active',
    });
    if (starter.trialDays > 0) {
      expect(row.trial_end).toBe(new Date((NOW_S + starter.trialDays * DAY_S) * 1000).toISOString());
    }
  });

  it('price.metadata.plan_key hat Vorrang vor dem products-Lookup', async () => {
    const { syncSubscriptionFromStripe } = await loadSync();
    // products zeigt absichtlich auf einen anderen Plan.
    const admin = fakeSyncAdmin({
      products: [{ stripe_price_id: STARTER_PRICE, default_for_plan_key: 'growth' }],
      subscriptions: [],
    });
    await syncSubscriptionFromStripe(admin, starterSubscription({}, { plan_key: starter.planKey }));
    expect(admin.upserts[0]!.row.plan_key).toBe(starter.planKey);
  });

  it('unbekannter Preis → free_audit, nie ein erfundener Bezahlplan', async () => {
    const { syncSubscriptionFromStripe } = await loadSync();
    const admin = fakeSyncAdmin({ products: [], subscriptions: [] });
    await syncSubscriptionFromStripe(admin, starterSubscription());
    expect(admin.upserts[0]!.row.plan_key).toBe('free_audit');
  });

  it('Add-on-Position vor der Plan-Position → Plan wird trotzdem richtig gewählt', async () => {
    const { syncSubscriptionFromStripe } = await loadSync();
    const admin = fakeSyncAdmin({ products: [...PRODUCTS], subscriptions: [] });
    const sub = starterSubscription();
    sub.items.data.unshift({
      id: 'si_test_addon_fixture',
      object: 'subscription_item',
      quantity: 1,
      price: { id: ADDON_PRICE, metadata: {}, product: 'prod_test_addon', recurring: { interval: 'month' }, unit_amount: 1, currency: 'eur' },
    });
    await syncSubscriptionFromStripe(admin, sub, new Set([ADDON_PRICE]));
    expect(admin.upserts[0]!.row).toMatchObject({ plan_key: starter.planKey, stripe_price_id: STARTER_PRICE });
  });

  it('ohne metadata.tenant_id → Fehler, kein Schreibzugriff (Handler antwortet 500, Stripe wiederholt)', async () => {
    const { syncSubscriptionFromStripe } = await loadSync();
    const admin = fakeSyncAdmin({ products: [...PRODUCTS], subscriptions: [] });
    await expect(
      syncSubscriptionFromStripe(admin, starterSubscription({ metadata: { plan_key: starter.planKey } })),
    ).rejects.toThrow(/tenant_id/);
    expect(admin.upserts).toHaveLength(0);
  });

  it('verspätetes canceled einer abgelösten Subscription überschreibt das neue Abo nicht', async () => {
    const { syncSubscriptionFromStripe } = await loadSync();
    const admin = fakeSyncAdmin({
      products: [...PRODUCTS],
      subscriptions: [{ tenant_id: TENANT, stripe_subscription_id: 'sub_test_newer', plan_key: starter.planKey, status: 'active' }],
    });
    const applied = await syncSubscriptionFromStripe(admin, starterSubscription({ status: 'canceled' }));
    expect(applied).toBe(false);
    expect(admin.upserts).toHaveLength(0);
  });
});

// ═════════════════════════════════════════════════════════════════════════
describe('Builder-Publish-Gate (gateSitePublish) — fail-closed', () => {
  it('Starter-Rechte → Veröffentlichen erlaubt; RPC mit Mandant, nicht mit Plan-Namen', async () => {
    const { gateSitePublish } = await loadGate();
    const admin = fakeGateAdmin({
      data: resolverRowsFor({ plan_key: starter.planKey, status: 'active' }, new Date()),
      error: null,
    });
    expect(await gateSitePublish(admin, TENANT)).toBeNull();
    expect(admin.calls).toEqual([{ fn: 'tenant_entitlements', args: { p_tenant_id: TENANT } }]);
  });

  it('Free Audit (kein Kauf) → 403 FORBIDDEN', async () => {
    const { gateSitePublish } = await loadGate();
    const admin = fakeGateAdmin({ data: resolverRowsFor(undefined, new Date()), error: null });
    const res = await gateSitePublish(admin, TENANT);
    expect(res).not.toBeNull();
    expect(res!.status).toBe(403);
    expect(await errorCode(res!)).toBe('FORBIDDEN');
  });

  it('leere Rechte-Antwort → 403 (fehlender Key gilt als nicht gewährt)', async () => {
    const { gateSitePublish } = await loadGate();
    const res = await gateSitePublish(fakeGateAdmin({ data: [], error: null }), TENANT);
    expect(res?.status).toBe(403);
  });

  it('data null → 403', async () => {
    const { gateSitePublish } = await loadGate();
    const res = await gateSitePublish(fakeGateAdmin({ data: null, error: null }), TENANT);
    expect(res?.status).toBe(403);
  });

  it('RPC-Fehler → 500 INTERNAL, niemals Freigabe', async () => {
    const { gateSitePublish } = await loadGate();
    const res = await gateSitePublish(
      fakeGateAdmin({ data: null, error: { message: 'connection reset' } }),
      TENANT,
    );
    expect(res).not.toBeNull();
    expect(res!.status).toBe(500);
    expect(await errorCode(res!)).toBe('INTERNAL');
  });

  it('siteos.publish = 0 explizit (Governance Launch) → 403', async () => {
    const { gateSitePublish } = await loadGate();
    const admin = fakeGateAdmin({
      data: resolverRowsFor({ plan_key: 'governance_launch', status: 'active' }, new Date()),
      error: null,
    });
    expect((await gateSitePublish(admin, TENANT))?.status).toBe(403);
  });

  it('siteos.publish = -1 (unbegrenzt) → erlaubt', async () => {
    const { gateSitePublish } = await loadGate();
    const admin = fakeGateAdmin({ data: [{ key: 'siteos.publish', kind: 'boolean', value: -1 }], error: null });
    expect(await gateSitePublish(admin, TENANT)).toBeNull();
  });
});

// ═════════════════════════════════════════════════════════════════════════
describe('Kette: Starter-Abo-Event → subscriptions → Rechte → Publish-Gate', () => {
  async function runChain(sub: StripeSubscriptionFixture, products: Row[], now: Date) {
    const { syncSubscriptionFromStripe } = await loadSync();
    const { gateSitePublish } = await loadGate();
    const tables: Record<string, Row[]> = { products, subscriptions: [] };
    await syncSubscriptionFromStripe(fakeSyncAdmin(tables), sub);
    const stored = tables.subscriptions!.find((r) => r.tenant_id === TENANT);
    const gateAdmin = fakeGateAdmin({ data: resolverRowsFor(stored, now), error: null });
    return { stored, decision: await gateSitePublish(gateAdmin, TENANT) };
  }

  it('Starter in der Testphase → plan_key starter → Veröffentlichen erlaubt', async () => {
    const { stored, decision } = await runChain(starterSubscription(), [...PRODUCTS], new Date(NOW_S * 1000));
    expect(stored?.plan_key).toBe(starter.planKey);
    expect(decision).toBeNull();
  });

  it('Starter aktiv (nach Testphase) → erlaubt', async () => {
    const { decision } = await runChain(
      starterSubscription({ status: 'active', trial_start: null, trial_end: null }),
      [...PRODUCTS],
      new Date(NOW_S * 1000),
    );
    expect(decision).toBeNull();
  });

  it('Preis nicht in products und ohne Metadaten → free_audit → verweigert', async () => {
    const { stored, decision } = await runChain(starterSubscription(), [], new Date(NOW_S * 1000));
    expect(stored?.plan_key).toBe('free_audit');
    expect(decision?.status).toBe(403);
  });

  it('Abo gekündigt → verweigert', async () => {
    const { decision } = await runChain(
      starterSubscription({ status: 'canceled', canceled_at: NOW_S }),
      [...PRODUCTS],
      new Date(NOW_S * 1000),
    );
    expect(decision?.status).toBe(403);
  });

  it('Zahlungsverzug nach Ablauf der Grace Period → verweigert', async () => {
    const { syncSubscriptionFromStripe } = await loadSync();
    const { gateSitePublish } = await loadGate();
    const longAgo = new Date((NOW_S - 30 * DAY_S) * 1000).toISOString();
    const tables: Record<string, Row[]> = {
      products: [...PRODUCTS],
      subscriptions: [{ tenant_id: TENANT, stripe_subscription_id: SUB_ID, past_due_since: longAgo }],
    };
    await syncSubscriptionFromStripe(fakeSyncAdmin(tables), starterSubscription({ status: 'past_due' }));
    const stored = tables.subscriptions![0]!;
    expect(stored.past_due_since).toBe(longAgo);
    const res = await gateSitePublish(
      fakeGateAdmin({ data: resolverRowsFor(stored, new Date(NOW_S * 1000)), error: null }),
      TENANT,
    );
    expect(res?.status).toBe(403);
  });
});

// ═════════════════════════════════════════════════════════════════════════
// Quellverträge für die Teile, die nur in Deno laufen.
const read = (p: string) => readFileSync(resolve(__dirname, '../..', p), 'utf8');

describe('Quellvertrag: stripe-webhook', () => {
  // Ablauf (Signatur → Idempotenz → Fachlogik → Rollback) liegt seit L1 in
  // handler.ts und wird in stripe-webhook-handler.test.ts AUSGEFÜHRT. Hier nur
  // die Reihenfolge im Quelltext als zweite Sicherung.
  const handler = read('supabase/functions/stripe-webhook/handler.ts');
  const index = read('supabase/functions/stripe-webhook/index.ts');

  it('prüft die Signatur, bevor irgendetwas geschrieben wird', () => {
    const missingSig = handler.indexOf("if (!sig) return new Response('missing signature', { status: 400 })");
    const verify = handler.indexOf('await deps.constructEvent(stripe, raw, sig, WEBHOOK_SECRET)');
    const admin = handler.indexOf('deps.createAdmin()');
    const firstWrite = handler.indexOf(".from('webhook_events')");
    const dispatch = handler.indexOf('await deps.dispatch(');
    expect(missingSig).toBeGreaterThan(0);
    expect(verify).toBeGreaterThan(missingSig);
    expect(admin).toBeGreaterThan(verify);
    expect(firstWrite).toBeGreaterThan(admin);
    expect(dispatch).toBeGreaterThan(firstWrite);
    // Ungültige Signatur → 400, nicht 200.
    expect(handler).toMatch(/signature verify failed[^\n]*status: 400/);
    // In Produktion prüft das Stripe-SDK.
    expect(index).toContain('stripe.webhooks.constructEventAsync(raw, sig, webhookSecret)');
  });

  it('leitet customer.subscription.created über syncSubscriptionFromStripe', () => {
    expect(index).toContain("case 'customer.subscription.created':");
    expect(index).toContain('return syncSubscriptionFromStripe(admin, sub, new Set(addonPrices.keys()));');
  });

  it('Handler-Fehler rollt den Idempotenz-Eintrag zurück und antwortet 500 (Stripe wiederholt)', () => {
    const catchIdx = handler.indexOf("await admin.from('webhook_events').delete().eq('id', event.id);");
    expect(catchIdx).toBeGreaterThan(handler.indexOf('await deps.dispatch('));
    expect(handler).toMatch(/handler failed[^\n]*status: 500/);
  });
});

describe('Quellvertrag: stripe-checkout → Mandant am Abo', () => {
  const src = read('supabase/functions/stripe-checkout/index.ts');

  it('Mitgliedschaft (owner/admin) wird vor Preis- und Stripe-Zugriff geprüft', () => {
    const member = src.indexOf(".from('memberships')");
    const priceLookup = src.indexOf(".eq('default_for_plan_key', body.plan_key)");
    const session = src.indexOf('checkout.sessions.create');
    expect(member).toBeGreaterThan(0);
    expect(priceLookup).toBeGreaterThan(member);
    expect(session).toBeGreaterThan(priceLookup);
  });

  it('Abo-Metadaten tragen tenant_id + plan_key (sonst wirft der Webhook-Sync)', () => {
    expect(src).toContain('metadata: { tenant_id: body.tenant_id, plan_key: body.plan_key }');
    expect(src).toContain('subscription_data: subscriptionData');
    expect(src).toContain("const isOneTime = plan.purchaseMode === 'one_time';");
  });
});

describe('Quellvertrag: siteos/publish-gate', () => {
  const src = read('supabase/functions/siteos/handlers/publish-gate.ts');

  it('Gate läuft nach Mitgliedschaftsprüfung und vor Bewertung, Freigabe und Export', () => {
    for (const fn of ['export async function handle(', 'export async function handleApprove(', 'export async function handleExport(']) {
      const start = src.indexOf(fn);
      expect(start, fn).toBeGreaterThan(0);
      const authorize = src.indexOf('await authorize(req)', start);
      const gate = src.indexOf('await gateSitePublish(ctx.admin, ctx.tenantId)', start);
      const denied = src.indexOf('if (denied) return denied;', gate);
      expect(authorize, fn).toBeGreaterThan(start);
      expect(gate, fn).toBeGreaterThan(authorize);
      expect(denied, fn).toBeGreaterThan(gate);
      // Kein weiterer Handler-Beginn zwischen Start und Gate.
      const nextFn = src.indexOf('export async function', start + fn.length);
      if (nextFn > 0) expect(gate, fn).toBeLessThan(nextFn);
    }
  });
});

// ═════════════════════════════════════════════════════════════════════════
// L3 — Ist-Stand des Builder-Checkouts (NICHT umgestellt, siehe PR #2522).
//
// Der Builder-Kauf ist ein Einmalkauf Governance Launch (Stripe-Modus
// `payment`). Starter ist ein Abo. Eine Umstellung änderte das Kaufmodell und
// den Leistungsumfang — das ist eine Entscheidung für Dominik, kein
// Code-Detail. Diese Tests halten den Stand fest: Wer umstellt, muss sie
// bewusst anpassen.
describe('L3 Ist-Stand: Builder-Checkout gewährt kein siteos.publish', () => {
  it('Frontend-Builder-Kauf läuft über checkout-website-rebuild, Tarif governance_launch', () => {
    const src = read('src/features/billing/checkout.ts');
    const fn = src.slice(src.indexOf('export async function createSiteOsCheckoutSession'));
    expect(fn).toContain("functions.invoke('checkout-website-rebuild'");
    expect(fn.slice(0, fn.indexOf('\n}\n'))).toContain("tier: 'governance_launch'");
  });

  it('checkout-siteos-project verkauft ebenfalls governance_launch als Einmalkauf', () => {
    const src = read('supabase/functions/checkout-siteos-project/index.ts');
    expect(src).toContain("const PLAN_KEY = 'governance_launch';");
    expect(src).toContain("mode: 'payment',");
    expect(src).toContain("if (price.recurring) return jsonError(400, 'INVALID_PRODUCT_MODE'");
  });

  it('Kaufmodell: governance_launch Einmalkauf, Starter Abo — ein Wechsel änderte das Modell', () => {
    expect(planById('governance_launch').purchaseMode).toBe('one_time');
    expect(starter.purchaseMode).toBe('checkout');
    expect(starter.price.oneTimeEur).toBeNull();
  });

  it('governance_launch: siteos.builder ja, siteos.publish nein', () => {
    expect(planGrants('governance_launch', 'siteos.builder')).toBe(true);
    expect(planGrants('governance_launch', 'siteos.publish')).toBe(false);
  });

  it('Starter deckt den Governance-Launch-Umfang nicht vollständig ab (u. a. reports.export)', () => {
    const gl = PLAN_ENTITLEMENTS.governance_launch ?? {};
    const st = PLAN_ENTITLEMENTS.starter ?? {};
    const verlust = Object.entries(gl)
      .filter(([key, v]) => {
        const s = (st as Record<string, number>)[key];
        if (v === undefined || v === 0) return false;
        if (s === undefined) return true;
        if (s === -1) return false;
        return v === -1 || s < v;
      })
      .map(([key]) => key)
      .sort();
    expect(verlust.length).toBeGreaterThan(0);
    expect(verlust).toContain('reports.export');
  });
});
