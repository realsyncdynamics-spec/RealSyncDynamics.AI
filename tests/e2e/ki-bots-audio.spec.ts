import { expect, test } from '@playwright/test';

test('sechs Branchen-Hörbeispiele laden, spielen und pausieren ohne MediaError', async ({ page }) => {
  const sceneRequests: string[] = [];
  page.on('request', (request) => {
    if (/syncMascotScene|vendor-viz|sync-mascot\.glb/.test(request.url())) sceneRequests.push(request.url());
  });
  await page.goto('/ki-bots');
  await expect(page.getByRole('button', { name: '3D-Ansicht starten', exact: true })).toBeVisible();
  await page.locator('#sprachdemos').scrollIntoViewIfNeeded();
  const cards = page.locator('.ki-voice-demo-card');
  await expect(cards).toHaveCount(6);
  for (let i = 0; i < 6; i++) {
    const card = cards.nth(i);
    await card.scrollIntoViewIfNeeded();
    const audio = card.locator('audio');
    await expect(audio).toBeVisible();
    await expect(audio).toHaveAttribute('preload', 'none');
    // Use the native play control: no scripted autoplay or mocked media.
    await audio.click({ position: { x: 24, y: 27 } });
    await expect.poll(() => audio.evaluate((el: HTMLAudioElement) => el.currentTime)).toBeGreaterThan(0.1);
    const state = await audio.evaluate((el: HTMLAudioElement) => ({
      duration: el.duration,
      error: el.error?.code ?? null,
    }));
    expect(state.duration).toBeGreaterThan(0);
    expect(state.error).toBeNull();
    await audio.click({ position: { x: 24, y: 27 } });
    await expect.poll(() => audio.evaluate((el: HTMLAudioElement) => el.paused)).toBe(true);
    await card.locator('summary').click();
    await expect(card.locator('details')).toHaveAttribute('open', '');
  }
  expect(sceneRequests).toEqual([]);
});
