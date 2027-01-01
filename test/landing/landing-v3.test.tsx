/**
 * Startseite v3 auf `/`: Inhalte aus den Quellen, keine übernommenen
 * Platzhalter aus dem Design-Export; Landing v6 bleibt als Rückfall.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LandingV3 } from '../../src/pages/LandingV3';
import {
  faqs, FEATURED_PRODUCTS, hasOwnProductPage, LOGIN_TO_DASHBOARD_HREF, NO_PAGE_NOTE,
  planCards, PRODUCTS, productStatus, STATUS_TEXT,
} from '../../src/components/landing/v3/landingV3Data';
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

  it('rendert alle neun SYNC-Produkte, Voice als „In Vorbereitung“, Rechtslinks erreichbar', () => {
    render(<MemoryRouter><LandingV3 /></MemoryRouter>);
    expect(screen.getByTestId('v3-hero-heading')).toHaveTextContent('Ihre Website. Ihr KI-Empfang.');
    for (const p of PRODUCTS) {
      fireEvent.click(screen.getByTestId(`v3-product-${p.key}`));
      expect(screen.getByTestId(`v3-product-${p.key}`)).toHaveAttribute('aria-selected', 'true');
      const detail = screen.getByTestId('v3-product-detail');
      expect(detail).toHaveTextContent(p.name);
      for (const tool of p.tools) expect(within(detail).getByText(tool)).toBeInTheDocument();
      if (hasOwnProductPage(p)) {
        expect(screen.getByTestId('v3-product-cta')).toHaveAttribute('href', p.href);
        expect(screen.queryByTestId(`v3-product-${p.key}-planning`)).toBeNull();
      } else {
        expect(screen.getByTestId(`v3-product-${p.key}-planning`)).toHaveTextContent(NO_PAGE_NOTE);
        expect(screen.getByTestId('v3-product-cta')).toHaveAttribute('href', p.href);
      }
    }
    fireEvent.click(screen.getByTestId('v3-product-bots'));
    expect(screen.getByTestId('v3-product-detail')).toHaveTextContent('In Vorbereitung');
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

  it('verlinkt die neun SYNC-Produkte direkt und in der vereinbarten Reihenfolge', () => {
    render(<MemoryRouter><LandingV3 /></MemoryRouter>);
    const tabs = within(screen.getByRole('tablist', { name: 'Produkte' })).getAllByRole('tab');
    expect(tabs).toHaveLength(9);
    expect(PRODUCTS.map((p) => p.href.split('?')[0])).toEqual([
      '/landingpage-builder', '/app-builder', '/ki-bots', '/warteliste', '/claude-code-optimizer',
      '/warteliste', '/governance-os', '/warteliste', '/api-docs',
    ]);
    // Pfeiltasten drehen das Rad; Ende springt zum letzten Produkt.
    fireEvent.keyDown(tabs[0]!, { key: 'ArrowRight' });
    expect(tabs[1]).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(tabs[1]!, { key: 'End' });
    expect(tabs[8]).toHaveAttribute('aria-selected', 'true');
    // Unter dem Rad nur zwei Einstiege, beide führen ins Dashboard.
    expect(screen.getByTestId('v3-entry-scan')).toHaveAttribute('href', '#start');
    expect(screen.getByTestId('v3-entry-login')).toHaveAttribute('href', LOGIN_TO_DASHBOARD_HREF);
    expect(decodeURIComponent(LOGIN_TO_DASHBOARD_HREF)).toContain('next=/app/dashboard');
    expect(PRODUCTS.map((p) => p.name)).toEqual([
      'SYNC Pages', 'SYNC App Builder', 'SYNC Voice', 'SYNC Ads', 'SYNC Insights',
      'SYNC CreatorSeal', 'SYNC Compliance', 'SYNC Workflow', 'SYNC Agent OS API',
    ]);
    const app = read('src/App.tsx');
    for (const path of new Set(PRODUCTS.map((p) => p.href.split('?')[0]))) {
      expect(app, path).toContain(`<Route path="${path}"`);
    }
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

  it('Hero erklärt das Angebot und kennzeichnet SYNC als KI-Assistenten', () => {
    render(<MemoryRouter><LandingV3 /></MemoryRouter>);
    const intro = screen.getByTestId('v3-sync-intro');
    expect(intro).toHaveTextContent('KI-Werkzeuge für Selbstständige und kleine Unternehmen');
    expect(intro.textContent ?? '').not.toMatch(/helfe|begleite|unterstütze|berate/i);
    expect(within(screen.getByTestId('v3-sync-stage')).getByText('SYNC · KI-Assistent')).toBeInTheDocument();
  });

  it('Hauptbutton im Hero blendet den Assistent-Button aus (data-hero-cta)', () => {
    render(<MemoryRouter><LandingV3 /></MemoryRouter>);
    const primary = screen.getAllByRole('link', { name: /^Website-Builder ansehen$/ })
      .filter((link) => link.hasAttribute('data-hero-cta'));
    expect(primary).toHaveLength(1);
    expect(primary[0]).toHaveAttribute('data-hero-cta', 'landing-v3');
  });

  it('zeigt drei konkrete Einstiege mit echten Zielen und Status aus der Registry', () => {
    render(<MemoryRouter><LandingV3 /></MemoryRouter>);
    const offers = screen.getByRole('group', { name: 'Das bekommen Sie bei Sync & AI' });
    expect(within(offers).getAllByRole('link')).toHaveLength(3);
    for (const [testId, key] of [['v3-hero-pages', 'pages'], ['v3-hero-voice', 'bots']]) {
      const product = PRODUCTS.find((p) => p.key === key)!;
      const offer = screen.getByTestId(testId!);
      expect(offer).toHaveAttribute('href', product.href);
      const status = productStatus(product);
      if (status) expect(offer).toHaveTextContent(status.label);
    }
    expect(screen.getByTestId('v3-hero-voice')).toHaveTextContent('Telefonie: In Vorbereitung');
    expect(screen.getByTestId('v3-hero-pages')).toHaveTextContent('Ihre Website erhält passende Schriften, fotografische Bildwelten und dezente Bewegung – abgestimmt auf Ihren Betrieb.');
    expect(screen.getByTestId('v3-hero-check')).toHaveAttribute('href', '#start');
    expect(screen.getByRole('link', { name: 'Alle neun Produkte entdecken' })).toHaveAttribute('href', '#katalog');
  });
});

describe('AP-02 Dachmarke Sync & AI', () => {
  it('Startseiten-Titel trägt die Dachmarke ohne zweiten Marken-Suffix', async () => {
    const { SEO_CONFIG } = await import('../../src/config/seo');
    expect(SEO_CONFIG['/'].title).toMatch(/\| Sync & AI$/);
    expect(SEO_CONFIG['/'].ogTitle).toBe('Ihre Website. Ihr KI-Empfang. – Sync & AI');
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

describe('AP-03 FEATURED_PRODUCTS und Planungsstand', () => {
  it('führt genau neun Produkte und vier Featured-Einträge für die SYNC-Bühne', () => {
    expect(PRODUCTS).toHaveLength(9);
    expect(FEATURED_PRODUCTS.map((p) => p.key)).toEqual(['pages', 'app-builder', 'bots', 'governance']);
    expect(FEATURED_PRODUCTS.every((p) => p.featured && hasOwnProductPage(p))).toBe(true);
    expect(PRODUCTS.every((p) => Array.isArray(p.tools) && p.tools.length > 0 && p.canDo.length > 0)).toBe(true);
  });

  it('zeigt NO_PAGE_NOTE nur bei Produkten ohne eigene Seite (Warteliste)', () => {
    render(<MemoryRouter><LandingV3 /></MemoryRouter>);
    for (const p of PRODUCTS.filter((x) => !hasOwnProductPage(x))) {
      fireEvent.click(screen.getByTestId(`v3-product-${p.key}`));
      expect(screen.getByTestId(`v3-product-${p.key}-planning`)).toHaveTextContent(NO_PAGE_NOTE);
    }
    fireEvent.click(screen.getByTestId('v3-product-pages'));
    expect(screen.queryByTestId('v3-product-pages-planning')).toBeNull();
  });

  it('verlinkt die 3D-Landingpage-Vorlagen unter dem Produktrad', () => {
    render(<MemoryRouter><LandingV3 /></MemoryRouter>);
    const row = screen.getByTestId('v3-3d-vorlagen');
    expect(within(row).getByRole('link', { name: '3D-Landingpage-Vorlagen ansehen' }))
      .toHaveAttribute('href', 'https://landingpages.realsyncdynamicsai.de');
  });

  it('verlinkt RealSync TV auf die öffentliche TV-Webseite', () => {
    render(<MemoryRouter><LandingV3 /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'RealSync TV – Webdesign, Markenfilme & KI' }))
      .toHaveAttribute('href', 'https://tv.realsyncdynamicsai.de/');
  });
});

describe('Datenschutz Anfrageformular 3D-Vorlagen', () => {
  it('nennt das Anfrageformular und Netlify als Empfänger', () => {
    const privacy = read('src/features/legal/PrivacyPolicy.tsx');
    expect(privacy).toContain('id="anfrage-3d-vorlagen"');
    expect(privacy).toContain('landingpages.realsyncdynamicsai.de');
    expect(privacy).toMatch(/Netlify \(USA/);
  });
});
