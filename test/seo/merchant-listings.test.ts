import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getSeoForPath } from '../../src/config/seo';
import { PUBLIC_PRICING_VISIBLE } from '../../src/config/public-pricing';

function keys(value: unknown, key: string): unknown[] {
  if (Array.isArray(value)) return value.flatMap((entry) => keys(entry, key));
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([k, v]) => k === key ? [v, ...keys(v, key)] : keys(v, key));
}

describe('SEO: keine veralteten Governance-Händlereinträge', () => {
  const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8');
  const staticSchemas = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map((match) => JSON.parse(match[1]));

  it('bewahrt Organization und WebSite in der statischen Shell, ohne Produktwerbung', () => {
    expect(keys(staticSchemas, '@type')).toContain('Organization');
    expect(keys(staticSchemas, '@type')).toContain('WebSite');
    expect(keys(staticSchemas, '@type')).not.toContain('SoftwareApplication');
    expect(keys(staticSchemas, '@type')).not.toContain('Product');
    expect(keys(staticSchemas, 'offers')).toEqual([]);
  });

  for (const path of ['/', '/pricing', '/pricing/']) {
    it(`${path}: keine Governance-Produktschemas oder Paketangebote`, () => {
      const schemas = [staticSchemas, getSeoForPath(path).jsonLd];
      expect(keys(schemas, '@type')).not.toContain('Product');
      expect(keys(schemas, '@type')).not.toContain('Offer');
      expect(keys(schemas, 'offers')).toEqual([]);
      expect(JSON.stringify(schemas)).not.toContain('RealSync Dynamics AI Compliance Platform');
    });
  }

  it('bewahrt WebPage und BreadcrumbList auf den passenden Routen', () => {
    expect(keys(getSeoForPath('/').jsonLd, '@type')).toContain('WebPage');
    expect(keys(getSeoForPath('/pricing').jsonLd, '@type')).toContain('BreadcrumbList');
  });

  it.skipIf(PUBLIC_PRICING_VISIBLE)('bewirbt keine versteckten Paketpreise in /pricing-Metadaten', () => {
    expect(getSeoForPath('/pricing').description).toContain('Preispakete werden derzeit überarbeitet');
    expect(getSeoForPath('/pricing').description).not.toMatch(/\d[\d.]*\s?€/);
  });

  it('erhält das eigenständige kostenlose Cookie-Scanner-Tool', () => {
    expect(keys(getSeoForPath('/cookie-scanner').jsonLd, '@type')).toContain('WebApplication');
  });
});
