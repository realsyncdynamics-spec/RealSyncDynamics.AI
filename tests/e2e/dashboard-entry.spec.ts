import { expect, test } from '@playwright/test';

for (const path of ['/', '/ki-bots', '/app-builder', '/landingpage-builder', '/governance-os', '/claude-code-optimizer']) {
  test('Anmelden führt zum Dashboard von ' + path, async ({ page }) => {
    await page.goto(path);
    const login = page.getByRole('link', { name: 'Anmelden', exact: true }).first();
    await expect(login).toHaveAttribute('href', /^\/welcome\?next=%2Fapp%2Fdashboard(&|$)/);
  });
}

for (const path of ['/dashboard-studio', '/app/dashboard']) {
  test('Gast muss sich anmelden auf ' + path, async ({ page }) => {
    await page.goto(path);
    await expect(page).toHaveURL(/\/welcome\?next=%2Fapp%2Fdashboard(&|$)/);
    await expect(page.getByTestId('unified-einklang-workspace')).toHaveCount(0);
  });
}
