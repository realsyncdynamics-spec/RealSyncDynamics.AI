/**
 * AI-Discoverability — `public/llms.txt` und die Crawler-Freigaben in
 * `public/robots.txt`.
 *
 * Hintergrund (2026-09-20): `/llms.txt` antwortete mit HTTP 200, lieferte aber
 * die SPA-`index.html` — der Cloudflare-Catch-all, keine Datei. Ein Agent, der
 * die Datei liest, bekam Markup statt Fakten. Die Datei existiert jetzt; dieser
 * Test haelt sie an die Quellen, aus denen ihre Aussagen stammen: Links nur
 * auf Seiten, die die Sitemap kennt, Preise nur aus `shared/pricing.ts`,
 * kein Wortlaut, den `check:landing-claims` auf den Seiten verbietet.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { PLANS } from '../../shared/pricing';
import { PUBLIC_PRICING_VISIBLE } from '../../src/config/public-pricing';

const ROOT = resolve(__dirname, '../..');
const llms = readFileSync(resolve(ROOT, 'public/llms.txt'), 'utf8');
const robots = readFileSync(resolve(ROOT, 'public/robots.txt'), 'utf8');
const sitemap = readFileSync(resolve(ROOT, 'public/sitemap.xml'), 'utf8');

const SITE = 'https://realsyncdynamicsai.de';

/** Alle Pfade, auf die llms.txt verlinkt (Markdown-Links und nackte URLs). */
function verlinktePfade(text: string): string[] {
  const pfade = new Set<string>();
  for (const m of text.matchAll(/https:\/\/realsyncdynamicsai\.de(\/[^\s)`"]*)?/g)) {
    pfade.add(m[1] ?? '/');
  }
  return [...pfade];
}

describe('public/llms.txt', () => {
  it('beginnt mit dem Produktnamen als H1', () => {
    expect(llms.split('\n')[0]).toBe('# RealSyncDynamics.AI');
  });

  it('verlinkt nur Seiten, die die Sitemap kennt', () => {
    const bekannt = new Set(
      [...sitemap.matchAll(/<loc>https:\/\/realsyncdynamicsai\.de(\/[^<]*)?<\/loc>/g)].map(
        (m) => m[1] ?? '/',
      ),
    );
    for (const pfad of verlinktePfade(llms)) {
      if (pfad === '/sitemap.xml') continue;
      expect(bekannt.has(pfad), `${pfad} steht nicht in public/sitemap.xml`).toBe(true);
    }
    expect(verlinktePfade(llms).length).toBeGreaterThan(9);
  });

  it.skipIf(PUBLIC_PRICING_VISIBLE)('nennt keine Paketpreise, solange Preispakete nicht oeffentlich sind', () => {
    // Owner 03.12.2026: Preisstruktur wird neu festgelegt.
    expect(llms).not.toMatch(/\d[\d.]*\s?€/);
    expect(llms).not.toMatch(/\b(Starter|Growth|Agency|Enterprise)\b/);
    expect(llms).not.toContain('/pricing');
  });

  it.skipIf(!PUBLIC_PRICING_VISIBLE)('nennt Preise nur so, wie shared/pricing.ts sie fuehrt', () => {
    const byId = new Map(PLANS.map((p) => [p.id, p]));
    for (const [id, label] of [
      ['starter', 'Starter'],
      ['growth', 'Growth'],
      ['agency', 'Agency'],
      // Enterprise: Festpreis seit 2026-10-24 (kein priceOnRequest), seit 2026-11-21 vorläufig auf Anfrage.
      ['enterprise', 'Enterprise'],
    ] as const) {
      const plan = byId.get(id);
      expect(plan, `Plan ${id} fehlt in PLANS`).toBeDefined();
      expect(plan!.priceOnRequest).not.toBe(true);
      // Nettopreis-Pläne (Enterprise) stehen als „1.498 €/Monat netto“.
      const amount = plan!.netPriceLabel
        ? `${plan!.price.monthlyEur.toLocaleString('de-DE')} €/Monat netto`
        : `${plan!.price.monthlyEur.toLocaleString('de-DE')} €/Monat`;
      expect(llms).toContain(`${label}: ${amount}`);
    }
    expect(llms).toMatch(/Starter, Growth und Agency kostenlos/);
    expect(llms).not.toMatch(/\bab 1[.]?498/);
    expect(llms).not.toMatch(/14 Tage|Tag 15/);
    const free = byId.get('free');
    expect(free?.price.monthlyEur).toBe(0);
    expect(llms).toContain('Free Audit: 0 €');

    // Der alte Enterprise-Listenpreis darf nirgends mehr auftauchen.
    expect(llms).not.toContain('1249');
    expect(llms).not.toContain('1.249');
  });

  it('behauptet keine Vollstaendigkeit und keine Zertifizierung', () => {
    expect(llms).not.toMatch(/vollständig|vollstaendig|100 ?%/i);
    expect(llms).not.toMatch(/zertifiziert|certified|ISO 42001/i);
  });

  it('benennt die Auth-Flaechen als nicht oeffentlich', () => {
    expect(llms).toMatch(/`\/app`/);
    expect(llms).toMatch(/nicht öffentlich/);
  });
});

describe('public/robots.txt — KI-Crawler ausdruecklich freigegeben', () => {
  /** Liest je User-agent-Gruppe die erste Regelzeile. */
  function ersteRegel(agent: string): string | undefined {
    const zeilen = robots.split('\n').map((z: string) => z.trim());
    const i = zeilen.findIndex((z: string) => z.toLowerCase() === `user-agent: ${agent.toLowerCase()}`);
    if (i === -1) return undefined;
    return zeilen.slice(i + 1).find((z: string) => z && !z.startsWith('#'));
  }

  for (const agent of ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'PerplexityBot', 'Google-Extended']) {
    it(`${agent} hat eine eigene Gruppe mit Allow: /`, () => {
      expect(ersteRegel(agent), `${agent}: keine eigene Gruppe`).toBe('Allow: /');
    });
  }

  it('verweist weiterhin auf die Sitemap', () => {
    expect(robots).toContain(`Sitemap: ${SITE}/sitemap.xml`);
  });
});
