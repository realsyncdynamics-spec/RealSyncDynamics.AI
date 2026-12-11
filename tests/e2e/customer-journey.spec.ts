import { test, expect, type Page } from '@playwright/test';

/**
 * Kundenreise über die vier gleichwertigen Produkte (Owner 06.12.2026):
 * KI-Bots · App Builder · Governance OS · Claude Code Optimizer.
 *
 * Startseite → Produktkatalog → jede Produktseite → jeder interne Link dort
 * führt auf eine echte Seite (kein „Seite nicht gefunden“), ohne Laufzeitfehler.
 * Anonym endet der Weg in die Produktfunktion am Einstieg /welcome (Anmeldung),
 * nicht auf einer toten Route. Angemeldete Pfade prüft command-center-loggedin.
 *
 * Unabhängig davon, ob /claude-code-optimizer die Landingpage (#2573) oder die
 * frühere Übersicht zeigt: geprüft wird Erreichbarkeit, nicht Gestaltung.
 */
test.use({ contextOptions: { reducedMotion: 'reduce' } });

const PRODUCT_PATHS = ['/ki-bots', '/app-builder', '/governance-os', '/claude-code-optimizer'];

async function expectRealPage(page: Page, path: string) {
  await expect(page.getByRole('heading', { level: 1 }).first(), path).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Seite nicht gefunden' }), path).toHaveCount(0);
}

test.describe('[JRN] Kundenreise: Startseite → vier Produkte → Einstieg', () => {
  test('[JRN-001] Startseite führt die vier Produkte in fester Reihenfolge', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const links = page.getByRole('group', { name: 'Produkte' }).getByRole('link');
    // Die Startseite lädt lazy: erst auf die vier Links warten, dann auslesen.
    await expect(links).toHaveCount(PRODUCT_PATHS.length);
    const hrefs = (await links.evaluateAll((els) => els.map((e) => e.getAttribute('href') ?? '')))
      .map((h) => h.split('?')[0]);
    expect(hrefs).toEqual(PRODUCT_PATHS);
  });

  for (const productPath of PRODUCT_PATHS) {
    test(`[JRN-002] ${productPath}: lädt fehlerfrei, alle internen Links sind echte Seiten`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));

      await page.goto(productPath, { waitUntil: 'domcontentloaded' });
      await expectRealPage(page, productPath);
      await expect(page.locator('main a[href^="/"], nav a[href^="/"]').first()).toBeVisible();

      const targets = await page.locator('main a[href^="/"], nav a[href^="/"]').evaluateAll((els) => [
        ...new Set(els.map((e) => (e.getAttribute('href') ?? '').split('#')[0]).filter(Boolean)),
      ]);
      expect(targets.length, `${productPath} ohne interne Links`).toBeGreaterThan(0);

      for (const target of targets) {
        await page.goto(target, { waitUntil: 'domcontentloaded' });
        await expectRealPage(page, `${productPath} → ${target}`);
      }
      expect(errors, errors.join('\n')).toEqual([]);
    });
  }

  test('[JRN-003] Produktfunktion ohne Anmeldung führt zum Einstieg /welcome', async ({ page }) => {
    await page.goto('/build?kind=web_app');
    await expect(page).toHaveURL(/\/welcome/);
    await expectRealPage(page, '/build → /welcome');
  });
});
