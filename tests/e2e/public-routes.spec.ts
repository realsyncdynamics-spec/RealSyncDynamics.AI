import { test, expect } from '@playwright/test';


const publicRoutes = [
  { id: 'FE-001', path: '/', label: 'Startseite', heading: Date.now() < Date.parse('2027-02-01T00:00:00+01:00')
    ? /Dein Betrieb verdient eine professionelle Website\.\s*Für nur\s*499\s*€/i
    : /Dein Betrieb\.\s*Online ein\s*Erlebnis\./i },
  { id: 'FE-003', path: '/audit', label: 'Audit', heading: /Ihr KI-Bestand in vier Fragen/i },
  { id: 'FE-004', path: '/ai-act/', label: 'AI Act', heading: /EU-AI-Act-Compliance ohne Beratungsprojekt/i },
  { id: 'FE-005', path: '/oeffentliche-verwaltung/', label: 'Öffentliche Verwaltung', heading: /KI in der öffentlichen Verwaltung/i },
  { id: 'FE-006', path: '/healthtech', label: 'HealthTech', heading: /KI in HealthTech/i },
  { id: 'FE-007', path: '/saas-anbieter/', label: 'SaaS-Anbieter', heading: /DSGVO für B2B-SaaS/i },
  { id: 'FE-008', path: '/checkout/starter/?purchase=1', label: 'Checkout Starter', heading: /Anmelden, um Starter zu buchen/i },
];

for (const route of publicRoutes) {
  test(`[${route.id}] ${route.label} (${route.path}) lädt ohne Fehler`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    const response = await page.goto(route.path, {
      waitUntil: 'domcontentloaded',
      timeout: 20000,
    });

    expect(response?.status(), `HTTP-Status für ${route.path}`).toBeLessThan(400);
    expect(errors, `JS-Fehler auf ${route.path}`).toHaveLength(0);

    await expect(
      page.getByRole('heading', { name: route.heading }).first(),
      `Hero-Headline für ${route.path}`,
    ).toBeVisible();
  });
}
