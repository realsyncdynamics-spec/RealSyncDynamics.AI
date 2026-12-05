// @vitest-environment node
/**
 * stripe-webhook — Ablauf Signaturprüfung → Idempotenz → Fachlogik mit einer
 * nach Stripe-Verfahren signierten Nutzlast.
 *
 * Geprüft wird `handleStripeWebhook()` aus
 * `supabase/functions/stripe-webhook/handler.ts` — derselbe Code, den
 * `index.ts` per `Deno.serve` ausliefert. Signiert wird wie Stripe es
 * dokumentiert: Header `stripe-signature: t=<unix>,v1=<hex>` mit
 * `v1 = HMAC-SHA256(webhookSecret, "<t>.<rohtext>")`.
 *
 * Die Prüfseite im Test bildet `stripe.webhooks.constructEventAsync` nach
 * (alle `v1`-Einträge, zeitkonstanter Vergleich, Toleranz 300 s = SDK-Standard,
 * `index.ts` übergibt keine eigene Toleranz). Das SDK selbst (`npm:stripe`) ist
 * in Node nicht installiert und CI hat keinen Deno-Job — die Verdrahtung
 * `constructEvent → stripe.webhooks.constructEventAsync` ist deshalb unten als
 * Quellvertrag gesichert, nicht ausgeführt.
 *
 * Kern-Zusage: Ohne gültige Signatur wird weder der Admin-Client erzeugt noch
 * geschrieben noch Fachlogik ausgeführt — Antwort 400.
 *
 * Hausregel (test/bots/botBudget.test.ts): Edge-Function-Module werden über
 * eine Pfad-Variable zur Laufzeit importiert, nicht statisch.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const HANDLER_MODULE = '../../supabase/functions/stripe-webhook/handler.ts';

type Row = Record<string, unknown>;
interface StripeEvent { id: string; type: string; data: { object: Row } }
interface Deps {
  loadSecrets(): Promise<{ stripeSecret: string | null; webhookSecret: string | null }>;
  createStripe(secret: string): unknown;
  constructEvent(stripe: unknown, raw: string, sig: string, secret: string): Promise<StripeEvent>;
  createAdmin(): unknown;
  dispatch(ctx: { event: StripeEvent; admin: unknown; stripe: unknown; req: Request }): Promise<void>;
}
interface HandlerModule {
  handleStripeWebhook(req: Request, deps: Deps): Promise<Response>;
}
const loadHandler = async (): Promise<HandlerModule> =>
  (await import(/* @vite-ignore */ HANDLER_MODULE)) as HandlerModule;

// ── Testwerte (keine echten Secrets) ──────────────────────────────────────
const WEBHOOK_SECRET = 'whsec_test_fixture_only_not_a_real_secret';
const STRIPE_SECRET = 'sk_test_fixture_only';
const TOLERANCE_S = 300; // Standard von stripe.webhooks.constructEventAsync

const event = (overrides: Partial<StripeEvent> = {}): StripeEvent => ({
  id: 'evt_test_fixture_1',
  type: 'customer.subscription.created',
  data: { object: { id: 'sub_test_fixture', object: 'subscription' } },
  ...overrides,
});

// ── Stripe-Verfahren: Signatur erzeugen ───────────────────────────────────
function v1(raw: string, secret: string, t: number): string {
  return createHmac('sha256', secret).update(`${t}.${raw}`, 'utf8').digest('hex');
}
function signHeader(raw: string, secret: string, t = Math.floor(Date.now() / 1000)): string {
  return `t=${t},v1=${v1(raw, secret, t)}`;
}

// ── Stripe-Verfahren: Signatur prüfen (Nachbildung constructEventAsync) ───
async function verifyLikeStripe(raw: string, header: string, secret: string): Promise<StripeEvent> {
  const parts = header.split(',').map((p) => p.split('='));
  const t = Number(parts.find(([k]) => k === 't')?.[1]);
  const signatures = parts.filter(([k]) => k === 'v1').map(([, v]) => v ?? '');
  if (!Number.isFinite(t) || signatures.length === 0) {
    throw new Error('Unable to extract timestamp and signatures from header');
  }
  const expected = Buffer.from(v1(raw, secret, t), 'hex');
  const match = signatures.some((s) => {
    const got = Buffer.from(s, 'hex');
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
  if (!match) throw new Error('No signatures found matching the expected signature for payload');
  if (Math.floor(Date.now() / 1000) - t > TOLERANCE_S) throw new Error('Timestamp outside the tolerance zone');
  return JSON.parse(raw) as StripeEvent;
}

// ── Gefälschter Admin-Client: protokolliert jeden Schreibzugriff ──────────
function fakeAdmin(insertResult: { data: unknown; error: { message: string } | null } = { data: { id: 'evt' }, error: null }) {
  const writes: Array<{ op: 'insert' | 'delete'; table: string; value: unknown }> = [];
  return {
    writes,
    from(table: string) {
      return {
        insert(row: Row) {
          writes.push({ op: 'insert', table, value: row });
          return { select: (_c?: string) => ({ maybeSingle: async () => insertResult }) };
        },
        delete() {
          return {
            eq: async (col: string, val: unknown) => {
              writes.push({ op: 'delete', table, value: { [col]: val } });
              return { error: null };
            },
          };
        },
      };
    },
  };
}

function harness(opts: {
  secrets?: { stripeSecret: string | null; webhookSecret: string | null };
  insertResult?: { data: unknown; error: { message: string } | null };
  dispatchError?: Error;
} = {}) {
  const admin = fakeAdmin(opts.insertResult);
  const calls = { loadSecrets: 0, createStripe: 0, constructEvent: 0, createAdmin: 0, dispatch: [] as StripeEvent[] };
  const deps: Deps = {
    loadSecrets: async () => {
      calls.loadSecrets++;
      return opts.secrets ?? { stripeSecret: STRIPE_SECRET, webhookSecret: WEBHOOK_SECRET };
    },
    createStripe: (secret) => {
      calls.createStripe++;
      return { secret };
    },
    constructEvent: async (_stripe, raw, sig, secret) => {
      calls.constructEvent++;
      return verifyLikeStripe(raw, sig, secret);
    },
    createAdmin: () => {
      calls.createAdmin++;
      return admin;
    },
    dispatch: async ({ event: e }) => {
      calls.dispatch.push(e);
      if (opts.dispatchError) throw opts.dispatchError;
    },
  };
  return { admin, calls, deps };
}

const post = (raw: string, sig?: string) =>
  new Request('https://example.test/functions/v1/stripe-webhook', {
    method: 'POST',
    headers: sig ? { 'stripe-signature': sig, 'content-type': 'application/json' } : { 'content-type': 'application/json' },
    body: raw,
  });

function expectNoSideEffects(h: ReturnType<typeof harness>) {
  expect(h.calls.createAdmin, 'kein Service-Role-Client').toBe(0);
  expect(h.admin.writes, 'kein Schreibzugriff').toEqual([]);
  expect(h.calls.dispatch, 'keine Fachlogik').toEqual([]);
}

// ═════════════════════════════════════════════════════════════════════════
describe('stripe-webhook handler — gültige Signatur', () => {
  it('verarbeitet das Event: Idempotenz-Zeile, dann Fachlogik, Antwort 200', async () => {
    const { handleStripeWebhook } = await loadHandler();
    const h = harness();
    const raw = JSON.stringify(event());

    const res = await handleStripeWebhook(post(raw, signHeader(raw, WEBHOOK_SECRET)), h.deps);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: true });
    expect(h.admin.writes).toEqual([
      { op: 'insert', table: 'webhook_events', value: { id: 'evt_test_fixture_1', type: 'customer.subscription.created', payload: event() } },
    ]);
    expect(h.calls.dispatch).toEqual([event()]);
  });

  it('akzeptiert mehrere v1-Einträge, wenn einer passt (Secret-Rotation bei Stripe)', async () => {
    const { handleStripeWebhook } = await loadHandler();
    const h = harness();
    const raw = JSON.stringify(event());
    const t = Math.floor(Date.now() / 1000);
    const header = `t=${t},v1=${v1(raw, 'whsec_test_old_fixture', t)},v1=${v1(raw, WEBHOOK_SECRET, t)}`;
    const res = await handleStripeWebhook(post(raw, header), h.deps);
    expect(res.status).toBe(200);
    expect(h.calls.dispatch).toHaveLength(1);
  });

  it('bereits verarbeitetes Event → 200 duplicate, keine Fachlogik', async () => {
    const { handleStripeWebhook } = await loadHandler();
    const h = harness({ insertResult: { data: null, error: { message: 'duplicate key value violates unique constraint' } } });
    const raw = JSON.stringify(event());
    const res = await handleStripeWebhook(post(raw, signHeader(raw, WEBHOOK_SECRET)), h.deps);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: true, duplicate: true });
    expect(h.calls.dispatch).toEqual([]);
  });

  it('Idempotenz-Speicher fällt aus → 500, keine Fachlogik (Stripe stellt erneut zu)', async () => {
    const { handleStripeWebhook } = await loadHandler();
    const h = harness({ insertResult: { data: null, error: { message: 'connection reset' } } });
    const raw = JSON.stringify(event());
    const res = await handleStripeWebhook(post(raw, signHeader(raw, WEBHOOK_SECRET)), h.deps);
    expect(res.status).toBe(500);
    expect(await res.text()).toBe('idempotency store failed: connection reset');
    expect(h.calls.dispatch).toEqual([]);
  });

  it('Fachlogik wirft → Idempotenz-Zeile wird gelöscht, 500', async () => {
    const { handleStripeWebhook } = await loadHandler();
    const h = harness({ dispatchError: new Error('tenant_id fehlt') });
    const raw = JSON.stringify(event());
    const res = await handleStripeWebhook(post(raw, signHeader(raw, WEBHOOK_SECRET)), h.deps);
    expect(res.status).toBe(500);
    expect(await res.text()).toBe('handler failed: tenant_id fehlt');
    expect(h.admin.writes.map((w) => w.op)).toEqual(['insert', 'delete']);
    expect(h.admin.writes[1]).toEqual({ op: 'delete', table: 'webhook_events', value: { id: 'evt_test_fixture_1' } });
  });
});

// ═════════════════════════════════════════════════════════════════════════
describe('stripe-webhook handler — ungültige Signatur → 400 ohne Schreibzugriff', () => {
  it('fehlender Header → 400, nicht einmal Secrets werden geladen', async () => {
    const { handleStripeWebhook } = await loadHandler();
    const h = harness();
    const res = await handleStripeWebhook(post(JSON.stringify(event())), h.deps);
    expect(res.status).toBe(400);
    expect(await res.text()).toBe('missing signature');
    expect(h.calls.loadSecrets).toBe(0);
    expectNoSideEffects(h);
  });

  it('mit falschem Secret signiert → 400', async () => {
    const { handleStripeWebhook } = await loadHandler();
    const h = harness();
    const raw = JSON.stringify(event());
    const res = await handleStripeWebhook(post(raw, signHeader(raw, 'whsec_test_wrong_fixture')), h.deps);
    expect(res.status).toBe(400);
    expect(await res.text()).toMatch(/^signature verify failed: /);
    expectNoSideEffects(h);
  });

  it('Rohtext nach dem Signieren verändert → 400', async () => {
    const { handleStripeWebhook } = await loadHandler();
    const h = harness();
    const raw = JSON.stringify(event());
    const tampered = JSON.stringify(event({ type: 'checkout.session.completed' }));
    const res = await handleStripeWebhook(post(tampered, signHeader(raw, WEBHOOK_SECRET)), h.deps);
    expect(res.status).toBe(400);
    expectNoSideEffects(h);
  });

  it('Zeitstempel älter als die Toleranz (Replay) → 400', async () => {
    const { handleStripeWebhook } = await loadHandler();
    const h = harness();
    const raw = JSON.stringify(event());
    const old = Math.floor(Date.now() / 1000) - TOLERANCE_S - 60;
    const res = await handleStripeWebhook(post(raw, signHeader(raw, WEBHOOK_SECRET, old)), h.deps);
    expect(res.status).toBe(400);
    expect(await res.text()).toMatch(/tolerance/);
    expectNoSideEffects(h);
  });

  it('Header ohne v1 / unlesbar → 400', async () => {
    const { handleStripeWebhook } = await loadHandler();
    for (const header of ['t=123', 'v1=abc', 'garbage']) {
      const h = harness();
      const res = await handleStripeWebhook(post(JSON.stringify(event()), header), h.deps);
      expect(res.status, header).toBe(400);
      expectNoSideEffects(h);
    }
  });
});

// ═════════════════════════════════════════════════════════════════════════
describe('stripe-webhook handler — Rahmen', () => {
  it('nur POST → sonst 405', async () => {
    const { handleStripeWebhook } = await loadHandler();
    const h = harness();
    const res = await handleStripeWebhook(new Request('https://example.test/x', { method: 'GET' }), h.deps);
    expect(res.status).toBe(405);
    expect(h.calls.loadSecrets).toBe(0);
    expectNoSideEffects(h);
  });

  it('Secrets fehlen → 500, keine Prüfung, kein Schreibzugriff', async () => {
    const { handleStripeWebhook } = await loadHandler();
    for (const secrets of [
      { stripeSecret: null, webhookSecret: WEBHOOK_SECRET },
      { stripeSecret: STRIPE_SECRET, webhookSecret: null },
    ]) {
      const h = harness({ secrets });
      const raw = JSON.stringify(event());
      const res = await handleStripeWebhook(post(raw, signHeader(raw, WEBHOOK_SECRET)), h.deps);
      expect(res.status).toBe(500);
      expect(h.calls.constructEvent).toBe(0);
      expectNoSideEffects(h);
    }
  });
});

// ═════════════════════════════════════════════════════════════════════════
// Quellvertrag: index.ts verdrahtet den Handler mit dem echten Stripe-SDK.
describe('Quellvertrag: index.ts ist dünner Wrapper', () => {
  const src = readFileSync(resolve(__dirname, '../../supabase/functions/stripe-webhook/index.ts'), 'utf8');

  it('Deno.serve delegiert an handleStripeWebhook', () => {
    expect(src).toContain("import { handleStripeWebhook, type WebhookDispatchContext } from './handler.ts';");
    expect(src).toMatch(/Deno\.serve\(\(req\) =>\s*handleStripeWebhook</);
    expect(src.match(/Deno\.serve\(/g)).toHaveLength(1);
  });

  it('Signaturprüfung ist die des Stripe-SDK, ohne eigene Toleranz', () => {
    expect(src).toContain('stripe.webhooks.constructEventAsync(raw, sig, webhookSecret)');
  });

  it('Secrets: Vault zuerst, env als Rückfall — wie bisher', () => {
    expect(src).toContain("getSecret('STRIPE_SECRET_KEY', 'stripe_secret_key')");
    expect(src).toContain("getSecret('STRIPE_WEBHOOK_SECRET', 'stripe_webhook_secret')");
  });

  it('index.ts schreibt webhook_events nicht mehr selbst', () => {
    expect(src).not.toContain(".from('webhook_events')");
  });
});
