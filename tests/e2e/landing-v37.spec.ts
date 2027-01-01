import { expect, test } from '@playwright/test';

test('V37: all 20 previews, phone/desktop toggles and protected dashboard entry', async ({page}) => {
  await page.setViewportSize({width: 1440, height: 900});
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.goto('/');
  const landing = page.getByTestId('landing-v37');
  await expect(landing.locator('#portfolioGrid article')).toHaveCount(20);
  await expect(landing.getByRole('link', {name:'Anmelden', exact:true})).toHaveAttribute('href','/welcome?next=%2Fapp%2Fdashboard');
  for (const card of await landing.locator('#portfolioGrid article').all()) {
    await card.getByRole('button',{name:/Vorschau ansehen|Desktop- & Handyvorschau/}).click();
    const dialog = landing.locator('#preview');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button',{name:'Handy',exact:true}).click();
    await expect(dialog.locator('.showcase.compact')).toHaveCount(1);
    await dialog.getByRole('button',{name:'Desktop',exact:true}).click();
    await expect(dialog.locator('.showcase:not(.compact)')).toHaveCount(1);
    await dialog.locator('#closePreview').click();
  }
  await landing.getByRole('link',{name:'Kostenlosen Check anfragen',exact:true}).click();
  await expect(landing.locator('#package')).toHaveValue('Webseitencheck');
  await landing.locator('#business').fill('TEST – keine Übermittlung');
  await landing.locator('#industry').selectOption({label:'Gastronomie'});
  await landing.locator('#siteAddress').fill('example.com');
  await landing.locator('#whatsappButton').click();
  await expect(landing.locator('#reviewText')).toContainText('example.com');
  await landing.locator('#reviewEdit').click();
  await expect(landing.locator('#waReview')).not.toBeVisible();
  // No WhatsApp or mail send; no authenticated session.
});

test('V37: mobile viewport, existing platform and product route remain reachable', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/');
  const landing = page.getByTestId('landing-v37');
  await expect(landing.locator('#portfolioGrid article')).toHaveCount(20);
  const widths = await page.evaluate(() => [document.documentElement.scrollWidth,document.documentElement.clientWidth]);
  expect(widths[0]).toBeLessThanOrEqual(widths[1]+1);
  await landing.locator('#featurePreview').click();
  await expect(landing.locator('#preview .showcase.compact')).toHaveCount(1);
  await landing.locator('#closePreview').click();
  await page.goto('/design/startseite-v3');
  await expect(page.getByTestId('v3-hero-heading')).toBeVisible();
  await page.goto('/ki-bots');
  await expect(page.getByTestId('landing-v37')).toHaveCount(0);
});

test('V37: expired promotion requires a new WhatsApp review, without a stale handoff', async ({page}) => {
  await page.setViewportSize({width: 1440, height: 900});
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.clock.setFixedTime(new Date('2027-01-31T22:59:59Z'));
  // Capture opening attempts without making any actual external request.
  await page.addInitScript(() => {
    window.open = (url) => {
      document.documentElement.dataset.waOpened = 'true';
      document.documentElement.dataset.waTarget = String(url);
      return null;
    };
  });
  await page.goto('/');
  const landing = page.getByTestId('landing-v37');
  await expect(landing.locator('#portfolioGrid article')).toHaveCount(20);
  await landing.locator('#business').fill('TEST – keine Übermittlung');
  await landing.locator('#industry').selectOption({label:'Gastronomie'});
  await landing.locator('#package').selectOption('Thüringen-Neukundenaktion');
  await landing.locator('#whatsappButton').click();
  await expect(landing.locator('#waReview')).toBeVisible();
  await expect(landing.locator('#reviewText')).toContainText('Thüringen-Neukundenaktion');
  await page.clock.setFixedTime(new Date('2027-01-31T23:00:00Z'));
  // Simulate an attempted activation, without waiting for the periodic refresh.
  await landing.locator('#reviewGo').click();
  await expect(landing.locator('#waReview')).not.toBeVisible();
  await expect(page.locator('html')).not.toHaveAttribute('data-wa-opened','true');
  await expect(landing.locator('#reviewText')).toBeEmpty();
  await expect(landing.locator('#package')).toHaveValue('Essential');
  await expect(landing.locator('#package option[data-promo]')).toBeDisabled();
  await expect(landing.locator('#formStatus')).toContainText('Neukundenaktion ist abgelaufen');
  await landing.locator('#whatsappButton').click();
  await expect(landing.locator('#waReview')).toBeVisible();
  await expect(landing.locator('#reviewText')).toContainText('Leistung: Essential');
  await expect(landing.locator('#reviewText')).not.toContainText('Thüringen-Neukundenaktion');
  await landing.locator('#reviewGo').click();
  await expect(page.locator('html')).toHaveAttribute('data-wa-opened','true');
  const target = await page.locator('html').getAttribute('data-wa-target');
  expect(new URL(target!).searchParams.get('text')).toContain('Leistung: Essential');
  await expect(landing.locator('#waReview')).not.toBeVisible();
});
