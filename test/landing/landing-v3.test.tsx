/**
 * Startseite v3 auf `/`: Inhalte aus den Quellen, keine übernommenen
 * Platzhalter aus dem Design-Export; Landing v6 bleibt als Rückfall.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LandingV3 } from '../../src/pages/LandingV3';
import { faqs, FEATURED_PRODUCTS, NO_PAGE_NOTE, planCards, PRODUCTS, productStatus, STATUS_TEXT } from '../../src/components/landing/v3/landingV3Data';
import { IMPLEMENTATION_ITEMS } from '../../src/product/implementation-status';
import { pricingTaxNote } from '../../shared/pricing';
import { COMPANY } from '../../src/config/company';
import { PUBLIC_PRICING_VISIBLE } from '../../src/config/public-pricing';

const root = resolve(__dirname, '../..');
const read = (p: string) => readFileSync(resolve(root, p), 'utf8');

vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {} }));

describe('Startseite v3 — `/`', () => {
  it('ist Startseite: `/` rendert v3, alte Vorschau leitet um, v6 bleibt als Rückfall', () => {
    const app = read('src/App.tsx');
    expect(app).toContain('<Route path="/" element={<LandingV3 />} />');
    expect(app).toContain('<Route path="/design/startseite-v3" element={<Navigate to="/" replace />} />');
    expect(app).toContain('<Route path="/design/landing-v6" element={<LandingV6 />} />');
    const seo = read('src/config/seo.ts');
    expect(seo).toMatch(/'\/design\/startseite-v3': \{[\s\S]*?noIndex: true/);
    expect(seo).not.toContain('lv2FaqJsonLd()');
  });

  it('Status-Badges nur aus der Registry; ohne Eintrag kein Badge', () => {
    for (const p of PRODUCTS) {
      const st = productStatus(p);
      if (!p.registryId) {
        expect(st).toBeNull();
        continue;
      }
      const item = IMPLEMENTATION_ITEMS.find((i) => i.id === p.registryId);
      expect(item, p.registryId).toBeTruthy();
      expect(st?.label).toBe(STATUS_TEXT[item!.status]);
    }
  });

  it('Preispakete folgen dem Schalter PUBLIC_PRICING_VISIBLE; sichtbar nur aus der SSoT', () => {
    render(<MemoryRouter><LandingV3 /></MemoryRouter>);
    const nav = screen.getByRole('navigation', { name: 'Hauptnavigation' });
    if (!PUBLIC_PRICING_VISIBLE) {
      // Owner 03.12.2026: Preispakete vorerst komplett von der Startseite.
      for (const card of planCards()) expect(screen.queryByTestId(`v3-plan-${card.id}`)).toBeNull();
      expect(screen.queryByTestId('v3-tax-note')).toBeNull();
      expect(document.getElementById('preise')).toBeNull();
      expect(within(nav).queryByRole('link', { name: 'Preise' })).toBeNull();
      expect(faqs().map((f) => f.q)).not.toContain('Was kostet der Einstieg?');
      expect(screen.queryByText('Was kostet der Einstieg?')).toBeNull();
      return;
    }
    for (const card of planCards()) {
      const el = screen.getByTestId(`v3-plan-${card.id}`);
      // Intl setzt ein geschütztes Leerzeichen („0\u00a0€“); Testing Library normalisiert nur den DOM-Text.
      expect(within(el).getByText(card.price.replace(/\s+/g, ' '))).toBeInTheDocument();
    }
    expect(screen.getByTestId('v3-tax-note')).toHaveTextContent(pricingTaxNote(COMPANY.taxMode));
    expect(within(nav).getByRole('link', { name: 'Preise' })).toHaveAttribute('href', '#preise');
  });

  it('rendert alle neun Produkte, Voice als „In Vorbereitung“, Rechtslinks erreichbar', () => {
    render(<MemoryRouter><LandingV3 /></MemoryRouter>);
    expect(screen.getByTestId('v3-hero-heading')).toHaveTextContent('Ihre Ideen. In Bewegung.');
    for (const p of PRODUCTS) {
      const card = screen.getByTestId(`v3-product-${p.key}`);
      if (p.href) expect(card).toHaveAttribute('href', p.href);
      else {
        expect(card.tagName).toBe('DIV');
        expect(card).not.toHaveAttribute('href');
        expect(card).toHaveTextContent(NO_PAGE_NOTE);
      }
    }
    expect(screen.getByTestId('v3-product-voice')).toHaveTextContent('In Vorbereitung');
    const legal = screen.getByRole('navigation', { name: 'Rechtliches' });
    for (const [label, href] of [['Impressum', '/legal/impressum'], ['Datenschutz', '/legal/privacy'], ['Widerruf', '/legal/widerruf']]) {
      expect(within(legal).getByRole('link', { name: label })).toHaveAttribute('href', href);
    }
  });

  it('Hauptnavigation führt Voice Agent und Kontakt, Ziele sind echte Routen', () => {
    render(<MemoryRouter><LandingV3 /></MemoryRouter>);
    const nav = screen.getByRole('navigation', { name: 'Hauptnavigation' });
    expect(within(nav).getByRole('link', { name: 'Produkte' })).toHaveAttribute('href', '#katalog');
    expect(within(nav).getByRole('link', { name: 'Kontakt' })).toHaveAttribute('href', '/contact-sales');
    // „KI fragen“ öffnet den öffentlichen Assistenten; Rückfall ist die KI-Bots-Seite.
    expect(within(nav).getByRole('link', { name: 'KI fragen' })).toHaveAttribute('href', '/ki-bots?source=ki-fragen');
    const app = read('src/App.tsx');
    expect(app).toContain('<Route path="/phonebot/start"');
    expect(app).toContain('<Route path="/contact-sales"');
  });

  it('verlinkt die Hero-Produkte unter SYNC direkt und in der vereinbarten Reihenfolge', () => {
    render(<MemoryRouter><LandingV3 /></MemoryRouter>);
    const links = within(screen.getByRole('group', { name: 'Produkte' })).getAllByRole('link');
    expect(links.map(link => link.getAttribute('href')?.split('?')[0])).toEqual([
      '/landingpage-builder', '/ki-bots', '/app-builder', '/governance-os',
    ]);
    expect(FEATURED_PRODUCTS.every((p) => p.href)).toBe(true);
    expect(screen.getByTestId('v3-customer-journey').children).toHaveLength(6);
  });

  it('übernimmt keine Platzhalter aus dem Export: keine Bot-IDs, keine WhatsApp-Nummer, kein Projekt-Endpunkt, keine festen Preise', () => {
    const src = [
      'src/pages/LandingV3.tsx',
      'src/components/landing/v3/landingV3Data.ts',
      'src/components/landing/v3/HeroStage.tsx',
      'src/components/landing/v3/SyncHeroStage.tsx',
    ]
      .map(read)
      .join('\n');
    expect(src).not.toMatch(/4917640132161|wa\.me|be672b50|582308a1|ebljyceifhnlzhjfyxup|functions\/v1/);
    expect(src).not.toMatch(/\b(79|249|699|1\.498) €/);
    expect(src).not.toMatch(/Mit Backend verbunden|Browser-Agent:/);
    expect(src).not.toMatch(/Pilot anfragen|Demo buchen|Termin vereinbaren|Beratung anfragen/);
  });

  it('3D nur lazy und mit Standbild als Rückfall', () => {
    const stage = read('src/components/landing/v3/HeroStage.tsx');
    expect(stage).toContain("import('./heroScene3D')");
    expect(stage).not.toMatch(/^import .*from 'three'/m);
    expect(stage).toContain('prefers-reduced-motion: reduce');
    expect(stage).toContain('/landing-v3/hero-still.jpg');
  });

  it('Hero zeigt SYNC: Szene nur lazy über canRun3D, Standbild als Rückfall', () => {
    const sync = read('src/components/landing/v3/SyncHeroStage.tsx');
    expect(sync).toContain("import('../../visual/sync-mascot/syncMascotScene')");
    expect(sync).not.toMatch(/^import .*from 'three'/m);
    expect(sync).toContain('canRun3D()');
    expect(read('src/pages/LandingV3.tsx')).toContain('<SyncHeroStage');

    // matchMedia meldet hier reduzierte Bewegung → nur das Standbild, keine Szene.
    render(<MemoryRouter><LandingV3 /></MemoryRouter>);
    const stage = screen.getByTestId('v3-sync-stage');
    expect(stage).toHaveAttribute('data-scene', 'still');
    expect(within(stage).getByRole('img', { name: /SYNC, der KI-Assistent/ })).toHaveAttribute('src', '/landing-v3/sync-still.jpg');
  });

  it('Hero stellt SYNC als KI-Assistenten vor, ohne Hilfe-Versprechen', () => {
    render(<MemoryRouter><LandingV3 /></MemoryRouter>);
    const intro = screen.getByTestId('v3-sync-intro');
    expect(intro).toHaveTextContent('Hallo, ich bin SYNC – der KI-Assistent von Sync & AI.');
    expect(intro.textContent ?? '').not.toMatch(/helfe|begleite|unterstütze|berate/i);
    expect(within(screen.getByTestId('v3-sync-stage')).getByText('SYNC · KI-Assistent')).toBeInTheDocument();
  });

  it('Hauptbutton im Hero blendet den Assistent-Button aus (data-hero-cta)', () => {
    render(<MemoryRouter><LandingV3 /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Kostenlosen Check starten' })).toHaveAttribute('data-hero-cta', 'landing-v3');
  });
});

describe('AP-02 Dachmarke Sync & AI', () => {
  it('Startseiten-Titel trägt die Dachmarke ohne zweiten Marken-Suffix', async () => {
    const { SEO_CONFIG } = await import('../../src/config/seo');
    expect(SEO_CONFIG['/'].title).toMatch(/\| Sync & AI$/);
    expect(SEO_CONFIG['/'].ogTitle).toBe('Ihre Ideen. In Bewegung. – Sync & AI');
  });

  it('rechtliche Unternehmensbezeichnung bleibt unverändert', async () => {
    const { COMPANY } = await import('../../src/config/company');
    expect(COMPANY.companyName).toBe('RealSync Dynamics');
  });
});

describe('AP-02 Seitentitel im Browser', () => {
  it('hängt an „| Sync & AI“ keinen zweiten Marken-Suffix an', async () => {
    const { SEOHead } = await import('../../src/components/SEOHead');
    const { MemoryRouter } = await import('react-router-dom');
    const { render } = await import('@testing-library/react');
    render(<MemoryRouter initialEntries={['/']}><SEOHead /></MemoryRouter>);
    expect(document.title).toBe('Websites, KI-Agenten und Automatisierungen für Ihren Betrieb | Sync & AI');
    expect(document.querySelector('meta[property="og:site_name"]')?.getAttribute('content')).toBe('Sync & AI');
  });
});

describe('AP-03 Produktübersicht', () => {
  it('führt genau neun Produkte, Sync Pages zuerst, kein Optimizer, kein Creative Studio', () => {
    expect(PRODUCTS.map((p) => p.key)).toEqual([
      'pages', 'voice', 'app-builder', 'workflow', 'agent-os-api', 'compliance', 'insights', 'creatorseal', 'ads',
    ]);
    expect(new Set(PRODUCTS.map((p) => p.key)).size).toBe(9);
    const text = JSON.stringify(PRODUCTS);
    expect(text).not.toMatch(/optimizer/i);
    expect(text).not.toMatch(/creative studio/i);
  });

  it('Compliance zeigt kein Badge (D-02 offen), Voice den Telefonie-Status', () => {
    const compliance = PRODUCTS.find((p) => p.key === 'compliance')!;
    expect(compliance.registryId).toBeNull();
    expect(productStatus(compliance)).toBeNull();
    const voice = PRODUCTS.find((p) => p.key === 'voice')!;
    expect(voice.registryId).toBe('voice-telephony');
  });

  it('jeder Produktlink zeigt auf eine öffentliche Route in App.tsx', () => {
    const app = read('src/App.tsx');
    for (const p of PRODUCTS) {
      if (!p.href) continue;
      const path = p.href.split('?')[0];
      expect(app, `${p.key} → ${path}`).toContain(`<Route path="${path}"`);
    }
  });
});
