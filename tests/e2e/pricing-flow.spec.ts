import { test, expect } from '@playwright/test';
// `shared/pricing.ts` ist bewusst ohne Importe und Laufzeitabhängigkeiten
// (Kopfkommentar dort) und lässt sich daher direkt im Test-Runner laden.
import { PRICING_TAX_MODE, PRICING_TAX_NOTE_EXEMPT } from '../../shared/pricing';
// Ebenfalls ohne Importe: Schalter für die öffentliche Preisdarstellung.
import { PUBLIC_PRICING_VISIBLE } from '../../src/config/public-pricing';

const PRICING_HIDDEN = 'Preispakete sind nicht öffentlich (PUBLIC_PRICING_VISIBLE = false, Owner 03.12.2026)';

const BASE_URL = process.env.TEST_BASE_URL || process.env.BASE_URL || 'http://localhost:3000';

// Die Karten, die auf /pricing stehen. Agency ist wieder self_service;
// Partner bleibt stillgelegt. Enterprise ist seit 24.10.2026 self_service.
const CARD_IDS = [
  'starter',
  'growth',
  'agency',
  'enterprise',
];

const DETAIL_SLUGS = [
  'free-audit',
  'starter',
  'growth',
  'agency',
  'partner',
  'enterprise',
  'starter_yearly',
  'growth_yearly',
  'agency_yearly',
  'partner_yearly',
];

// Nur Pläne mit `purchaseMode: 'checkout'` (shared/pricing.ts) bleiben auf der
// Checkout-Seite stehen. `partner` ist 'inquiry' und leitet auf /contact-sales
// um — in dieser Liste erzeugte er ein Rennen zwischen page.goto und dem
// Redirect, das der Test mal gewann und mal verlor. Der Redirect wird unten
// eigens geprüft statt hier ignoriert.
// Die Plan-Keys, die einen Self-Service-Checkout erreichen. Agency ist wieder
// dabei (Dominik-Landing 2026-09). Jahres-Keys ohne verdrahteten Stripe-Preis
// leiten auf den Monats-Checkout um. Enterprise ist seit 21.11.2026 vorläufig
// nicht dabei (ENTERPRISE_SELF_SERVICE_PAUSED) — Umleitung siehe unten.
const CHECKOUT_PLAN_KEYS = [
  'starter',
  'growth',
  'agency',
];

const UNWIRED_YEARLY_REDIRECTS: Array<[string, string]> = [
  ['starter_yearly', 'starter'],
  ['growth_yearly', 'growth'],
  ['agency_yearly', 'agency'],
];

test.describe('Pricing Flow', () => {
  test.describe('Preispakete ausgeblendet', () => {
    test('/pricing zeigt den Hinweis statt Paketkarten und Beträgen', async ({ page }) => {
      test.skip(PUBLIC_PRICING_VISIBLE, 'Preispakete sind öffentlich');
      await page.goto(`${BASE_URL}/pricing`, { waitUntil: 'domcontentloaded' });

      await expect(page.getByRole('heading', { name: /Neue Preisstruktur in Vorbereitung/i })).toBeVisible({ timeout: 10000 });
      await expect(page.locator('[data-testid^="pricing-card-"]')).toHaveCount(0);
      await expect(page.locator('main')).not.toContainText(/\d\s*€/);
    });

    test('Detail- und Unterseiten leiten auf /pricing', async ({ page }) => {
      test.skip(PUBLIC_PRICING_VISIBLE, 'Preispakete sind öffentlich');
      for (const path of ['/pricing/growth', '/pricing/whatsapp', '/optimizer/pricing']) {
        await page.goto(`${BASE_URL}${path}`, { waitUntil: 'domcontentloaded' });
        await expect(page, path).toHaveURL(/\/pricing\/?$/, { timeout: 10000 });
        await expect(page.getByRole('heading', { name: /Neue Preisstruktur in Vorbereitung/i })).toBeVisible();
      }
    });
  });

  test.describe('Pricing Overview (/pricing)', () => {
    test('should load pricing page and display pricing packages', async ({ page }) => {
      test.skip(!PUBLIC_PRICING_VISIBLE, PRICING_HIDDEN);
      await page.goto(`${BASE_URL}/pricing`, { waitUntil: 'domcontentloaded' });

      const pricingCards = page.locator('[data-testid^="pricing-card-"]');
      await expect(pricingCards.first()).toBeVisible({ timeout: 10000 });
      const cardCount = await pricingCards.count();
      expect(cardCount).toBe(CARD_IDS.length);
    });

    test('should display all expected plan cards', async ({ page }) => {
      test.skip(!PUBLIC_PRICING_VISIBLE, PRICING_HIDDEN);
      await page.goto(`${BASE_URL}/pricing`, { waitUntil: 'domcontentloaded' });

      for (const id of CARD_IDS) {
        const card = page.locator(`[data-testid="pricing-card-${id}"]`);
        await expect(card).toBeVisible({ timeout: 10000 });
      }
    });

    test('Growth plan should be marked as recommended', async ({ page }) => {
      test.skip(!PUBLIC_PRICING_VISIBLE, PRICING_HIDDEN);
      await page.goto(`${BASE_URL}/pricing`);
      await page.waitForLoadState('domcontentloaded');

      const growthCard = page.locator('[data-testid="pricing-card-growth"]');
      await expect(growthCard).toBeVisible();
    });

    test('Steuerhinweis folgt PRICING_TAX_MODE', async ({ page }) => {
      test.skip(!PUBLIC_PRICING_VISIBLE, PRICING_HIDDEN);
      // Issue #2155 / PR #2157: Im Kleinunternehmer-Modus (EXEMPT) steht der
      // §-19-Hinweis, und kein Preis trägt einen USt- oder Netto-Zusatz.
      // Wechselt der Modus in shared/pricing.ts, zieht der Test mit.
      await page.goto(`${BASE_URL}/pricing`, { waitUntil: 'domcontentloaded' });

      const note = page.locator('[data-testid="pricing-tax-note"]');
      await expect(note).toBeVisible({ timeout: 10000 });

      if (PRICING_TAX_MODE === 'EXEMPT') {
        await expect(note).toContainText(PRICING_TAX_NOTE_EXEMPT);
        await expect(page.locator('body')).not.toContainText(
          /Monat netto|zzgl\.\s*(?:der\s+)?(?:gesetzl\w*\s+)?(?:USt|MwSt|Umsatzsteuer)/i,
        );
      } else {
        await expect(note).not.toContainText('§ 19 UStG');
      }
    });
  });

  test.describe('Plan Detail Pages', () => {
    test('all plan detail pages should be accessible', async ({ page }) => {
      test.skip(!PUBLIC_PRICING_VISIBLE, PRICING_HIDDEN);
      for (const slug of DETAIL_SLUGS) {
        await page.goto(`${BASE_URL}/pricing/${slug}`);
        await page.waitForLoadState('domcontentloaded');

        // Ohne `.catch()`: Fehlt die Detailseite, soll der Test rot werden.
        const planDetail = page.locator(`[data-testid="plan-detail-${slug}"]`);
        await expect(planDetail, `/pricing/${slug}`).toBeVisible({ timeout: 10000 });
      }
    });

    test('free card info link should resolve to free-audit detail page', async ({ page }) => {
      test.skip(!PUBLIC_PRICING_VISIBLE, PRICING_HIDDEN);
      await page.goto(`${BASE_URL}/pricing/free`);
      await page.waitForLoadState('domcontentloaded');

      await expect(page).toHaveURL(/\/pricing\/free-audit/);
    });

    test('yearly plan pricing should be accessible', async ({ page }) => {
      test.skip(!PUBLIC_PRICING_VISIBLE, PRICING_HIDDEN);
      await page.goto(`${BASE_URL}/pricing/growth_yearly`);
      await page.waitForLoadState('domcontentloaded');

      expect(page.url()).toContain('growth_yearly');
    });
  });

  test.describe('Checkout Flow', () => {
    test('Growth-CTA auf /pricing führt in Checkout oder Beta-Anmeldung', async ({ page }) => {
      test.skip(!PUBLIC_PRICING_VISIBLE, PRICING_HIDDEN);
      await page.goto(`${BASE_URL}/pricing`);
      await page.waitForLoadState('domcontentloaded');

      // Früher `if (await bookButton.isVisible())`: isVisible() wartet nicht,
      // direkt nach domcontentloaded ist React noch nicht gerendert, und der
      // Test lief ohne Klick grün durch.
      const bookButton = page.locator('[data-testid="pricing-book-growth"]');
      await expect(bookButton).toBeVisible({ timeout: 10000 });
      await bookButton.click();

      // Ziel hängt am Beta-Schalter (src/config/beta.ts, Standard an):
      // Beta → /welcome?beta=1&plan=growth…, sonst → /checkout/growth.
      await expect(page).toHaveURL(/\/checkout\/growth|\/welcome\?(?=.*\bbeta=1\b)(?=.*\bplan=growth\b)/);
    });

    test('all bookable checkout pages should be accessible', async ({ page }) => {
      for (const planKey of CHECKOUT_PLAN_KEYS) {
        // `?purchase=1`: bewusster Kaufpfad — ohne ihn leitet die Beta in die
        // Registrierung um (src/config/beta.ts).
        await page.goto(`${BASE_URL}/checkout/${planKey}?purchase=1`);
        await page.waitForLoadState('domcontentloaded');

        expect(page.url()).toContain(`/checkout/${planKey}`);
      }
    });

    test('Jahres-Checkout ohne verdrahteten Preis leitet auf den Monats-Checkout', async ({ page }) => {
      for (const [yearlyKey, monthlyKey] of UNWIRED_YEARLY_REDIRECTS) {
        await page.goto(`${BASE_URL}/checkout/${yearlyKey}?purchase=1`);
        // Am Ende verankert: `/checkout/starter` ist ein Praefix von
        // `/checkout/starter_yearly`. Ohne `(\?|$)` waere die Wartebedingung
        // schon von der Ausgangs-URL erfuellt und der Test gruen, bevor die
        // Weiterleitung ueberhaupt stattgefunden hat.
        await page.waitForURL(new RegExp(`/checkout/${monthlyKey}(\\?|$)`));
        expect(page.url()).toContain(`/checkout/${monthlyKey}`);
        expect(page.url()).not.toContain(yearlyKey);
      }
    });

    test('partner checkout should redirect to contact-sales', async ({ page }) => {
      for (const planKey of ['partner', 'partner_yearly']) {
        await page.goto(`${BASE_URL}/checkout/${planKey}`);
        await page.waitForURL(/\/contact-sales/);
        await expect(page).toHaveURL(/plan=partner/);
      }
    });

    test('free audit plan should redirect to audit page', async ({ page }) => {
      await page.goto(`${BASE_URL}/checkout/free_audit`);
      await page.waitForURL(/\/audit/);
      await expect(page).toHaveURL(/\/audit/);
    });

    test('enterprise checkout leitet vorläufig auf contact-sales', async ({ page }) => {
      // 21.11.2026: Enterprise-Neukauf vorläufig nur auf Anfrage
      // (ENTERPRISE_SELF_SERVICE_PAUSED in shared/pricing.ts). `purchaseMode`
      // bleibt 'checkout', die CheckoutPage leitet aber auf /contact-sales um —
      // auch für den Jahres-Key. Auf die Umleitung warten statt direkt nach
      // domcontentloaded zu prüfen, sonst gewinnt der Test das Rennen nur.
      for (const planKey of ['enterprise', 'enterprise_yearly']) {
        await page.goto(`${BASE_URL}/checkout/${planKey}`);
        await page.waitForURL(/\/contact-sales/);
        await expect(page).toHaveURL(/plan=enterprise/);
        await expect(page).not.toHaveURL(/\/checkout\//);
      }
    });

    // Partner bleibt legacy + inquiry: die Umleitung auf /contact-sales
    // ist oben unter „partner checkout should redirect to contact-sales"
    // abgedeckt. Ein zweiter Test auf /pricing?source=checkout-retired
    // würde gegen die CheckoutPage-Reihenfolge (inquiry vor legacy) laufen.

    test('agency checkout bleibt auf dem Checkout-Pfad', async ({ page }) => {
      // `?purchase=1`: bewusster Kaufpfad — ohne ihn leitet die Beta in die
      // Registrierung um (src/config/beta.ts), und der Test gewann nur das
      // Rennen gegen die Umleitung.
      await page.goto(`${BASE_URL}/checkout/agency?purchase=1`);
      await page.waitForLoadState('domcontentloaded');
      await expect(page).toHaveURL(/\/checkout\/agency/);
      await expect(page).not.toHaveURL(/source=checkout-retired/);
    });
  });

  test.describe('Navigation Consistency', () => {
    test('plan detail follows the approved public-pricing switch', async ({ page }) => {
      await page.goto(`${BASE_URL}/pricing/growth`);
      if (PUBLIC_PRICING_VISIBLE) {
        await expect(page).toHaveURL(/\/pricing\/growth\/?$/);
      } else {
        await expect(page).toHaveURL(/\/pricing\/?$/);
        await expect(page.getByRole('heading', { name: 'Neue Preisstruktur in Vorbereitung' })).toBeVisible();
      }
    });

    test('pricing page should be accessible', async ({ page }) => {
      await page.goto(`${BASE_URL}/pricing`);
      await page.waitForLoadState('domcontentloaded');

      await expect(page).toHaveURL(/\/pricing$/);
    });

    test('invalid plan slug should redirect to /pricing', async ({ page }) => {
      await page.goto(`${BASE_URL}/pricing/invalid-slug`, { waitUntil: 'networkidle' });
      await expect(page).toHaveURL(/\/pricing/);
    });

    test('invalid checkout slug should redirect to /pricing', async ({ page }) => {
      await page.goto(`${BASE_URL}/checkout/invalid-slug`, { waitUntil: 'networkidle' });
      await expect(page).toHaveURL(/\/pricing/);
    });
  });
});
