import { test, expect, type Page, type Route, type Request } from '@playwright/test';
// Reine TS-Module ohne Fremdimporte — im Test-Runner direkt ladbar.
import { buildSiteFromPrompt } from '../../packages/siteos-core/src/pipeline.ts';
import { PRODUCTION_SUPABASE_URL } from '../../src/lib/supabaseUrl.ts';

/**
 * M1 L5 — Builder-Kauf bis zur Weiterleitung an Stripe Checkout.
 *
 * Klickpfad: App Builder Workspace `/builder/:slug?source=…` →
 * „Website fertig umsetzen" → `createSiteOsCheckoutSession()`
 * (src/features/billing/checkout.ts) → Edge Function → `window.location.assign(url)`.
 *
 * Kein echter Supabase- oder Stripe-Aufruf: Jede Anfrage an das Supabase-Projekt
 * wird per `page.route` beantwortet, die Checkout-URL zeigt auf einen
 * Fake-Host-Pfad unter `checkout.stripe.com`, dessen Navigation ebenfalls
 * abgefangen und mit einer Stub-Seite beantwortet wird.
 *
 * Tarif (M1 L3 offen): Wechselt der verkaufte Tarif, ändert sich nur
 * `BUILDER_CHECKOUT` — Funktionsname und Tarif stehen ausschließlich hier.
 */
const BUILDER_CHECKOUT = {
  functionName: 'checkout-website-rebuild',
  tier: 'governance_launch',
} as const;

// Der CI-Build setzt kein VITE_SUPABASE_URL; dann gilt der Produktions-Fallback.
const SUPABASE_URL = (process.env.VITE_SUPABASE_URL?.trim() || PRODUCTION_SUPABASE_URL).replace(/\/$/, '');
const SUPABASE_ORIGIN = new URL(SUPABASE_URL).origin;
const AUTH_STORAGE_KEY = `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`;

const USER_ID = '00000000-0000-4000-8000-00000000e2e1';
const USER_EMAIL = 'builder-e2e@example.com';
const TENANT_ID = '00000000-0000-4000-8000-0000000000a1';
// Ein fremder Mandant, den der Browser im localStorage „vorschlägt" — er darf
// nirgends ankommen, weil keine Mitgliedschaft existiert.
const FOREIGN_TENANT_ID = '00000000-0000-4000-8000-0000000000f9';
const SOURCE_URL = 'https://www.example.com/';
const FAKE_STRIPE_URL = 'https://checkout.stripe.com/c/pay/cs_test_e2e_builder_checkout_fake';

function base64url(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function fakeSession() {
  const now = Math.floor(Date.now() / 1000);
  const exp = now + 3600;
  const accessToken = [
    base64url({ alg: 'HS256', typ: 'JWT' }),
    base64url({ sub: USER_ID, email: USER_EMAIL, role: 'authenticated', aud: 'authenticated', iat: now, exp }),
    'e2e-unsigned',
  ].join('.');
  const user = {
    id: USER_ID,
    aud: 'authenticated',
    role: 'authenticated',
    email: USER_EMAIL,
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: {},
    created_at: '2026-12-01T00:00:00.000Z',
  };
  return {
    access_token: accessToken,
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: exp,
    refresh_token: 'e2e-refresh-token',
    user,
  };
}

type CheckoutReply = { status: number; body: unknown };

interface MockOptions {
  /** Mitgliedschaften des angemeldeten Nutzers (RLS-Sicht). */
  memberships: Array<{ role: string; tenant: { id: string; name: string; is_public_sector: boolean; industry: string | null } }>;
  checkoutReply: CheckoutReply;
}

interface Recorded {
  checkoutRequests: Array<{ body: Record<string, unknown>; authorization: string | null }>;
  supabaseRequests: string[];
  stripeNavigations: string[];
  membershipFilters: Array<string | null>;
  membershipsServed: Promise<void>;
}

function corsHeaders(request: Request): Record<string, string> {
  const headers = request.headers();
  return {
    'access-control-allow-origin': headers['origin'] ?? '*',
    'access-control-allow-methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
    'access-control-allow-headers':
      headers['access-control-request-headers'] ??
      'authorization, x-client-info, apikey, content-type, accept, accept-profile, content-profile, prefer, range, x-supabase-api-version',
    'access-control-expose-headers': 'content-range, x-supabase-api-version',
  };
}

async function fulfillJson(route: Route, status: number, body: unknown): Promise<void> {
  await route.fulfill({
    status,
    contentType: 'application/json',
    headers: corsHeaders(route.request()),
    body: JSON.stringify(body),
  });
}

/**
 * Beantwortet jede Anfrage an das Supabase-Projekt lokal. Nichts verlässt den
 * Browser in Richtung Supabase oder Stripe.
 */
async function mockBackend(page: Page, options: MockOptions): Promise<Recorded> {
  const { blueprint, blueprintSha256 } = await buildSiteFromPrompt(
    'Erstelle eine Website für einen Elektriker in Erfurt.',
    { locale: 'de', model: 'e2e-fixture', createdAt: '2026-12-01T00:00:00.000Z' },
  );
  const storedRow = {
    id: 'bp-e2e-1',
    project_id: null,
    version: 1,
    blueprint,
    content_sha256: blueprintSha256,
    prev_hash: null,
    status: 'draft',
    origin_source: 'ai-builder',
    origin_model: 'e2e-fixture',
    created_at: '2026-12-01T00:00:00.000Z',
  };

  let resolveMemberships: () => void = () => {};
  const recorded: Recorded = {
    checkoutRequests: [],
    supabaseRequests: [],
    stripeNavigations: [],
    membershipFilters: [],
    membershipsServed: new Promise<void>((resolve) => { resolveMemberships = resolve; }),
  };

  await page.route(`${SUPABASE_ORIGIN}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: corsHeaders(request) });
      return;
    }
    recorded.supabaseRequests.push(`${request.method()} ${path}${url.search}`);

    if (path === `/functions/v1/${BUILDER_CHECKOUT.functionName}`) {
      recorded.checkoutRequests.push({
        body: JSON.parse(request.postData() ?? '{}') as Record<string, unknown>,
        authorization: request.headers()['authorization'] ?? null,
      });
      await fulfillJson(route, options.checkoutReply.status, options.checkoutReply.body);
      return;
    }
    if (path.startsWith('/functions/v1/')) { await fulfillJson(route, 200, { ok: true }); return; }

    if (path === '/auth/v1/user') {
      const session = fakeSession();
      await fulfillJson(route, 200, session.user);
      return;
    }
    if (path === '/auth/v1/token') { await fulfillJson(route, 200, fakeSession()); return; }
    if (path.startsWith('/auth/v1/')) { await fulfillJson(route, 200, {}); return; }

    if (path === '/rest/v1/memberships') {
      // RLS-Sicht des Servers: nur die eigenen Mitgliedschaften, gefiltert auf den Nutzer.
      recorded.membershipFilters.push(url.searchParams.get('user_id'));
      await fulfillJson(route, 200, options.memberships);
      resolveMemberships();
      return;
    }
    if (path === '/rest/v1/rpc/tenant_entitlements') {
      await fulfillJson(route, 200, [
        { key: 'siteos.builder', kind: 'boolean', value: 1 },
        { key: 'siteos.publish', kind: 'boolean', value: 0 },
        { key: 'limit.sites', kind: 'limit', value: 1 },
      ]);
      return;
    }
    if (path === '/rest/v1/siteos_blueprints') { await fulfillJson(route, 200, [storedRow]); return; }
    if (path.startsWith('/rest/v1/')) { await fulfillJson(route, 200, []); return; }

    await fulfillJson(route, 200, {});
  });

  // Die Weiterleitung zu Stripe wird abgefangen: Stub-Seite statt echter Stripe-Seite.
  await page.route('https://checkout.stripe.com/**', async (route) => {
    recorded.stripeNavigations.push(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<!doctype html><title>Stripe Checkout (E2E-Stub)</title><p>E2E-Stub</p>',
    });
  });

  return recorded;
}

async function seedBrowserState(page: Page, opts: { session: boolean }): Promise<void> {
  const session = opts.session ? fakeSession() : null;
  await page.addInitScript(
    ({ key, session, foreignTenant }) => {
      // Nur notwendige Cookies — der Banner verdeckt sonst die rechte Spalte.
      localStorage.setItem('realsync.cookie-consent.v1', JSON.stringify({
        version: 1, decided_at: '2026-12-01T00:00:00.000Z', necessary: true, analytics: false, marketing: false,
      }));
      // Vom Browser vorgeschlagener, fremder Mandant: Muss verworfen werden.
      localStorage.setItem('realsync.activeTenantId', foreignTenant);
      // DIAGNOSE (temporaer, wird zurueckgenommen): Puck-CSS-Preload-Fehler unterdruecken.
      window.addEventListener('vite:preloadError', (e) => e.preventDefault());
      if (session) localStorage.setItem(key, JSON.stringify(session));
      else localStorage.removeItem(key);
    },
    { key: AUTH_STORAGE_KEY, session, foreignTenant: FOREIGN_TENANT_ID },
  );
}

const SLUG = 'handwerksbetrieb-erfurt';

function workspacePath(slug: string): string {
  // `tenant_id` in der Adresszeile ist ein Manipulationsversuch und darf nichts bewirken.
  return `/builder/${encodeURIComponent(slug)}?source=${encodeURIComponent(SOURCE_URL)}&tenant_id=${FOREIGN_TENANT_ID}`;
}

/**
 * Öffnet den Workspace so, wie Nutzer ihn erreichen: per In-App-Navigation
 * nach abgeschlossener Anmeldung (Erstbau → `navigate('/builder/…')`).
 * Ein direkter Seitenaufruf würde die Seite rendern, bevor die Session aus
 * dem Speicher gelesen ist (siehe Bericht zu L5).
 */
async function openWorkspaceSignedIn(page: Page, recorded: Recorded, slug: string): Promise<void> {
  await page.goto('/impressum', { waitUntil: 'domcontentloaded' });
  await recorded.membershipsServed;
  await page.evaluate((target) => {
    window.history.pushState({}, '', target);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, workspacePath(slug));
  await expect(page).toHaveURL(/\/builder\//);
}

const checkoutButton = (page: Page) => page.getByRole('button', { name: 'Website fertig umsetzen', exact: true });

async function openPreviewMode(page: Page): Promise<void> {
  // Vorschau-Modus: rechte Spalte ohne Puck-Editor — der Kaufknopf ist derselbe.
  await page.getByRole('group', { name: 'Ansicht' }).getByRole('button', { name: 'Vorschau', exact: true }).click();
  await expect(checkoutButton(page)).toBeVisible();
}

test.describe('[BC] Builder-Kauf → Stripe Checkout (M1 L5)', () => {
  test('[BC-001] angemeldet: Kauf ruft die Checkout-Function mit Mandant aus Mitgliedschaft und leitet zu Stripe', async ({ page }) => {
    await seedBrowserState(page, { session: true });
    const recorded = await mockBackend(page, {
      memberships: [{ role: 'owner', tenant: { id: TENANT_ID, name: 'E2E Elektro', is_public_sector: false, industry: 'handwerk' } }],
      checkoutReply: { status: 200, body: { ok: true, url: FAKE_STRIPE_URL, session_id: 'cs_test_e2e_builder_checkout_fake' } },
    });

    await openWorkspaceSignedIn(page, recorded, SLUG);
    await openPreviewMode(page);
    const appOrigin = new URL(page.url()).origin;
    expect(recorded.checkoutRequests).toHaveLength(0);

    await checkoutButton(page).click();
    await page.waitForURL(FAKE_STRIPE_URL);

    expect(recorded.checkoutRequests).toHaveLength(1);
    const [{ body, authorization }] = recorded.checkoutRequests;
    // Der Browser schickt nur Absicht und Kontext; Preis und Produkt bestimmt der Server.
    expect(Object.keys(body).sort()).toEqual(
      ['project_name', 'redesign', 'return_url', 'site_slug', 'source_url', 'tenant_id', 'tier'],
    );
    expect(body.tier).toBe(BUILDER_CHECKOUT.tier);
    expect(body.redesign).toBe(true);
    expect(body.tenant_id).toBe(TENANT_ID);
    expect(body.source_url).toBe(SOURCE_URL);
    expect(body.site_slug).toBe(SLUG);
    expect(typeof body.project_name).toBe('string');
    expect(body.return_url).toBe(appOrigin);
    // Die Session des Nutzers geht als Bearer mit — der Server prüft damit die Mitgliedschaft.
    expect(authorization).toMatch(/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/);

    // Kein Aufruf trägt den fremden Mandanten (localStorage/Adresszeile).
    expect(recorded.supabaseRequests.filter((r) => r.includes(FOREIGN_TENANT_ID))).toEqual([]);
    expect(recorded.stripeNavigations).toEqual([FAKE_STRIPE_URL]);
    expect(recorded.membershipFilters.length).toBeGreaterThan(0);
    expect(new Set(recorded.membershipFilters)).toEqual(new Set([`eq.${USER_ID}`]));
  });

  test('[BC-002] nicht angemeldet: Weiterleitung zur Anmeldung, kein Checkout-Aufruf', async ({ page }) => {
    await seedBrowserState(page, { session: false });
    const recorded = await mockBackend(page, {
      memberships: [],
      checkoutReply: { status: 200, body: { ok: true, url: FAKE_STRIPE_URL } },
    });

    await page.goto(workspacePath(SLUG), { waitUntil: 'domcontentloaded' });
    await page.waitForURL(/\/welcome\?next=/);
    const next = new URL(page.url()).searchParams.get('next') ?? '';
    expect(next.startsWith(`/builder/${SLUG}`)).toBe(true);

    await expect(checkoutButton(page)).toHaveCount(0);
    expect(recorded.checkoutRequests).toHaveLength(0);
    expect(recorded.stripeNavigations).toHaveLength(0);
  });

  test('[BC-003] angemeldet ohne Mitgliedschaft: kein Workspace, kein Kaufknopf, kein Checkout-Aufruf', async ({ page }) => {
    await seedBrowserState(page, { session: true });
    const recorded = await mockBackend(page, {
      memberships: [],
      checkoutReply: { status: 200, body: { ok: true, url: FAKE_STRIPE_URL } },
    });

    await openWorkspaceSignedIn(page, recorded, SLUG);
    await expect(page.getByText(/Kein aktiver Workspace gefunden/)).toBeVisible();
    await expect(checkoutButton(page)).toHaveCount(0);
    expect(recorded.checkoutRequests).toHaveLength(0);
    expect(recorded.supabaseRequests.filter((r) => r.includes(FOREIGN_TENANT_ID))).toEqual([]);
    expect(recorded.stripeNavigations).toHaveLength(0);
  });

  const failures: Array<{ id: string; label: string; reply: CheckoutReply; message: string }> = [
    {
      id: 'BC-004',
      label: '403 (keine Mitgliedschaft laut Server)',
      // Antwortform wie `jsonError` in supabase/functions/checkout-website-rebuild.
      reply: { status: 403, body: { ok: false, error: { code: 'FORBIDDEN', message: 'not a member of this tenant' } } },
      message: 'not a member of this tenant',
    },
    {
      id: 'BC-005',
      label: '500 (Stripe-Session nicht erstellt)',
      reply: { status: 500, body: { ok: false, error: { code: 'STRIPE_CREATE_FAILED', message: 'Stripe nicht erreichbar' } } },
      message: 'Stripe nicht erreichbar',
    },
  ];

  for (const failure of failures) {
    test(`[${failure.id}] Function antwortet ${failure.label}: Fehler sichtbar, keine Navigation`, async ({ page }) => {
      await seedBrowserState(page, { session: true });
      const recorded = await mockBackend(page, {
        memberships: [{ role: 'owner', tenant: { id: TENANT_ID, name: 'E2E Elektro', is_public_sector: false, industry: 'handwerk' } }],
        checkoutReply: failure.reply,
      });

      await openWorkspaceSignedIn(page, recorded, SLUG);
      await openPreviewMode(page);
      await checkoutButton(page).click();

      await expect.poll(() => recorded.checkoutRequests.length).toBe(1);
      expect(recorded.checkoutRequests[0].body.tenant_id).toBe(TENANT_ID);

      // Der Knopf wird wieder freigegeben, der Nutzer bleibt im Workspace.
      await expect(checkoutButton(page)).toBeEnabled();
      await expect(page).toHaveURL(/\/builder\//);

      // Der Fehler landet im Protokoll (Konsole) des Workspace.
      await page.getByRole('region', { name: 'Protokoll' }).getByRole('tab', { name: 'Konsole' }).click();
      await expect(page.getByRole('region', { name: 'Protokoll' }).getByText(failure.message)).toBeVisible();

      expect(recorded.stripeNavigations).toHaveLength(0);
      expect(page.url()).not.toContain('stripe.com');
    });
  }
});
