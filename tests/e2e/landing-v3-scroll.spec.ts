import { expect, test } from '@playwright/test';

test('Startseite: Mausrad über SYNC scrollt zur Produktübersicht', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  await expect(page.getByTestId('v3-hero-heading')).toBeVisible();
  await expect(page.getByTestId('v3-hero-pages')).toBeVisible();
  await expect(page.getByTestId('v3-hero-voice')).toContainText('Telefonie: In Vorbereitung');

  // Exercises the same pointer position with a live 3D scene or its fallback.
  // On WebGL-capable runners the canvas must allow the wheel event to scroll.
  await page.getByTestId('v3-sync-stage').hover();
  await page.mouse.wheel(0, 650);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200);
  // Headless Chromium may hide native scrollbar painting. Check the page's
  // effective scrollbar policy as well as the actual wheel movement above.
  const scrollbar = await page.evaluate(() => ({
    gutter: getComputedStyle(document.documentElement).scrollbarGutter,
    width: getComputedStyle(document.documentElement).scrollbarWidth,
  }));
  expect(scrollbar.gutter).toContain('stable');
  expect(scrollbar.width).not.toBe('none');

  await page.getByRole('link', { name: 'Alle neun Produkte entdecken' }).click();
  await expect(page).toHaveURL(/#katalog$/);
  await expect(page.getByRole('heading', { name: 'Wählen Sie ein Produkt.' })).toBeInViewport();
});

test('Startseite: mobil kein horizontaler Überlauf, FAQ und Footer erreichbar', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.getByTestId('v3-hero-heading')).toBeVisible();
  const width = await page.evaluate(() => ({
    page: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
  }));
  expect(width.page).toBeLessThanOrEqual(width.viewport + 1);
  await page.locator('#fragen').scrollIntoViewIfNeeded();
  await expect(page.getByRole('heading', { name: 'Kurz beantwortet.' })).toBeInViewport();
  await page.getByRole('navigation', { name: 'Rechtliches' }).scrollIntoViewIfNeeded();
  await expect(page.getByRole('link', { name: 'Nach oben ↑' })).toBeInViewport();
});
