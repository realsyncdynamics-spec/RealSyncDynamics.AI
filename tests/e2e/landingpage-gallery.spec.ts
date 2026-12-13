import { expect, test } from '@playwright/test';

for (const width of [390, 768, 1143]) {
  test(`Galerie: Auswahl, Details und Ebenen bei ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/landingpages');
    await expect(page.locator('[data-title]')).toContainText('Praxis Lumen');
    await page.getByRole('button', { name: 'Beauty', exact: true }).click();
    await expect(page.locator('.rg-card:visible')).toHaveCount(1);
    await page.getByRole('button', { name: 'Alle', exact: true }).click();
    await expect(page.locator('.rg-card:visible')).toHaveCount(9);
    for (const id of ['aurum', 'ignite']) {
      await page.locator(`[data-detail="${id}"]`).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByRole('link')).toHaveAttribute('href', `/build?kind=landing&vorlage=${id}`);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await page.reload();
      await expect(page.locator(`.rg-band [data-pick="${id}"]`)).toHaveAttribute('aria-pressed', 'true');
    }
    await page.locator('[data-layer="3"]').click();
    await expect(page.locator('[data-sheet="3"]')).toHaveClass(/rg-active/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.locator('a[data-start]').click();
    await expect(page).toHaveURL(/\/welcome\?next=/);
    expect(new URL(page.url()).searchParams.get('next')).toBe('/build?kind=landing&vorlage=ignite');
  });
}

test('Startseite → interne Galerie → Builder behält die gewählte Vorlage bis zur Anmeldung', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const decline = page.getByTestId('consent-reject-all');
  if (await decline.isVisible()) await decline.click();
  await page.getByRole('link', { name: '3D-Landingpage-Vorlagen ansehen', exact: true }).click();
  await expect(page).toHaveURL(/\/landingpages$/);
  await page.locator('.rg-band [data-pick="aurum"]').click();
  const start = page.locator('a[data-start]');
  await expect(start).toHaveAttribute('href', '/build?kind=landing&vorlage=aurum');
  await start.click();
  await expect(page).toHaveURL(/\/welcome\?next=/);
  expect(new URL(page.url()).searchParams.get('next')).toBe('/build?kind=landing&vorlage=aurum');
});
