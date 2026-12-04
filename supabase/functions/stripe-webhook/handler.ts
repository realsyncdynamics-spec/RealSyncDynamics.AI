// Stripe-Webhook — Ablauf ohne Laufzeitbindung.
//
// Reihenfolge (unverändert gegenüber dem früheren Inline-Handler in index.ts):
//   1. nur POST                         → sonst 405
//   2. Header `stripe-signature` da     → sonst 400, kein Secret-Abruf
//   3. Secrets (Vault zuerst, dann env) → fehlt eins: 500
//   4. Signaturprüfung über dem Rohtext → ungültig/zu alt: 400, KEIN Schreibzugriff
//   5. Idempotenz: webhook_events.insert → Fehler ≠ duplicate key: 500;
//                                          schon verarbeitet: 200 duplicate
//   6. Fachlogik (dispatch)             → Fehler: Idempotenz-Zeile löschen, 500
//                                          (Stripe stellt erneut zu)
//   7. 200 { received: true }
//
// Bewusst ohne `npm:`/`jsr:`-Import: Alle Laufzeit-Abhängigkeiten (Stripe-SDK,
// Supabase-Client, Secrets, Fachlogik) kommen über `deps`. So prüft
// test/billing/stripe-webhook-handler.test.ts genau diesen Code mit einer nach
// Stripe-Verfahren signierten Nutzlast. index.ts bleibt der dünne
// `Deno.serve`-Wrapper und reicht `stripe.webhooks.constructEventAsync` durch.

export interface StripeEventLike {
  id: string;
  type: string;
}

export interface WebhookSecrets {
  stripeSecret: string | null;
  webhookSecret: string | null;
}

/** Genau die Oberfläche, die der Ablauf am Admin-Client nutzt. */
export interface IdempotencyAdmin {
  from(table: string): {
    insert(row: Record<string, unknown>): {
      select(columns?: string): {
        maybeSingle(): PromiseLike<{ data: unknown; error: { message: string } | null }>;
      };
    };
    delete(): {
      eq(col: string, val: unknown): PromiseLike<unknown>;
    };
  };
}

export interface WebhookDispatchContext<S, A, E> {
  event: E;
  admin: A;
  stripe: S;
  req: Request;
}

export interface StripeWebhookDeps<S, A extends IdempotencyAdmin, E extends StripeEventLike> {
  /** Stripe-API-Secret und Webhook-Signing-Secret (Vault zuerst, env als Rückfall). */
  loadSecrets(): Promise<WebhookSecrets>;
  /** Stripe-Client aus dem API-Secret. */
  createStripe(stripeSecret: string): S;
  /**
   * Signaturprüfung — in Produktion `stripe.webhooks.constructEventAsync`.
   * Muss bei ungültiger, fehlender oder veralteter Signatur werfen.
   */
  constructEvent(stripe: S, raw: string, sig: string, webhookSecret: string): Promise<E>;
  /** Service-Role-Client. Wird erst NACH erfolgreicher Signaturprüfung erzeugt. */
  createAdmin(): A;
  /** Fachlogik je Event-Typ. Wirft bei Fehlern (→ Rollback der Idempotenz-Zeile). */
  dispatch(ctx: WebhookDispatchContext<S, A, E>): Promise<void>;
}

export async function handleStripeWebhook<S, A extends IdempotencyAdmin, E extends StripeEventLike>(
  req: Request,
  deps: StripeWebhookDeps<S, A, E>,
): Promise<Response> {
  if (req.method !== 'POST') {
    return new Response('POST only', { status: 405 });
  }
  const sig = req.headers.get('stripe-signature');
  if (!sig) return new Response('missing signature', { status: 400 });

  const { stripeSecret: STRIPE_SECRET, webhookSecret: WEBHOOK_SECRET } = await deps.loadSecrets();
  if (!STRIPE_SECRET || !WEBHOOK_SECRET) {
    return new Response('stripe secrets not configured (neither vault nor env)', { status: 500 });
  }
  const stripe = deps.createStripe(STRIPE_SECRET);

  const raw = await req.text();
  let event: E;
  try {
    // constructEventAsync because Deno's WebCrypto is async.
    event = await deps.constructEvent(stripe, raw, sig, WEBHOOK_SECRET);
  } catch (err) {
    return new Response(`signature verify failed: ${(err as Error).message}`, { status: 400 });
  }

  const admin = deps.createAdmin();

  // 1. Idempotency check — insert with ON CONFLICT DO NOTHING and treat the
  //    "already exists" branch as a no-op success.
  const { error: insertErr, data: insertData } = await admin
    .from('webhook_events')
    .insert({ id: event.id, type: event.type, payload: event as unknown as object })
    .select('id')
    .maybeSingle();

  if (insertErr && !/duplicate key/i.test(insertErr.message)) {
    return new Response(`idempotency store failed: ${insertErr.message}`, { status: 500 });
  }
  if (!insertData) {
    // Already processed (or insert raced) — acknowledge.
    return new Response(JSON.stringify({ received: true, duplicate: true }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }

  // 2. Business logic
  try {
    await deps.dispatch({ event, admin, stripe, req });
  } catch (err) {
    // Roll back the idempotency row so Stripe will retry.
    await admin.from('webhook_events').delete().eq('id', event.id);
    return new Response(`handler failed: ${(err as Error).message}`, { status: 500 });
  }

  return new Response(JSON.stringify({ received: true }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}
