/**
 * Startseite v3 auf `/`: Inhalte aus den Quellen, keine übernommenen
 * Platzhalter aus dem Design-Export; Landing v6 bleibt als Rückfall.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LandingV3 } from '../../src/pages/LandingV3';
import {
  faqs, FEATURED_PRODUCTS, hasOwnProductPage, LOGIN_TO_DASHBOARD_HREF, NO_PAGE_NOTE,
  planCards, PRODUCTS, productStatus, STATUS_TEXT,
} from '../../src/components/landing/v3/landingV3Data';
import { IMPLEMENTATION_ITEMS } from '../../src/product/implementation-status';
import { pricingTaxNote } from '../../shared/pricing';
import { COMPANY } from '../../src/config/company';
import { PUBLIC_PRICING_VISIBLE } from '../../src/config/public-pricing';
import { requestFreeAudit, sendFreeAuditReportEmail } from '../../src/features/audit/freeAudit';

// Inline-Scan: kein Netz im Test — derselbe Helfer wie auf /audit wird gemockt.
vi.mock('../../src/features/audit/freeAudit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/features/audit/freeAudit')>()),
  requestFreeAudit: vi.fn(),
  sendFreeAuditReportEmail: vi.fn(),
}));

/** Fehler wie aus `postEdgeFunction` (`EdgeFunctionError`): Meldung, Status, Code. */
const edgeError = (message: string, status: number, code: string) =>
  Object.assign(new Error(message), { status, code });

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
    fireEvent.click(screen.getByRole('link', { name: 'Alle neun Produkte entdecken' }));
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
    expect(within(nav).getByRole('link', { name: 'Angebote' })).toHaveAttribute('href', '#angebote');
    expect(within(nav).getByRole('link', { name: 'Kontakt' })).toHaveAttribute('href', '/kontakt?intent=webdesign');
    // „KI fragen“ öffnet den öffentlichen Assistenten; Rückfall ist die KI-Bots-Seite.
    expect(within(nav).getByRole('link', { name: 'KI fragen' })).toHaveAttribute('href', '/ki-bots?source=ki-fragen');
    const app = read('src/App.tsx');
    expect(app).toContain('<Route path="/phonebot/start"');
    expect(app).toContain('<Route path="/kontakt"');
  });

  it('verlinkt die neun SYNC-Produkte direkt und in der vereinbarten Reihenfolge', () => {
    render(<MemoryRouter><LandingV3 /></MemoryRouter>);
    fireEvent.click(screen.getByRole('link', { name: 'Alle neun Produkte entdecken' }));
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
    expect(screen.getByRole('link', { name: 'Anmelden' })).toHaveAttribute('href', LOGIN_TO_DASHBOARD_HREF);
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
    fireEvent.click(screen.getByRole('link', { name: 'Übersicht schließen' }));
    expect(screen.queryByRole('tablist', { name: 'Produkte' })).toBeNull();
  });

  it('übernimmt keine Platzhalter aus dem Export: keine Bot-IDs, keine WhatsApp-Nummer, kein Projekt-Endpunkt, keine festen Preise', () => {
    const src = [
      'src/pages/LandingV3.tsx',
      'src/components/landing/v3/landingV3Data.ts',
      'src/components/landing/v3/LandingInlineScan.tsx',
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
    expect(intro).toHaveTextContent('Individuelles Webdesign und Voice-Bots');
    expect(intro.textContent ?? '').not.toMatch(/helfe|begleite|unterstütze|berate/i);
    expect(within(screen.getByTestId('v3-sync-stage')).getByText('SYNC · KI-Assistent')).toBeInTheDocument();
  });

  it('Hauptbutton im Hero blendet den Assistent-Button aus (data-hero-cta)', () => {
    render(<MemoryRouter><LandingV3 /></MemoryRouter>);
    const primary = screen.getAllByRole('link', { name: /^Website anfragen$/ })
      .filter((link) => link.hasAttribute('data-hero-cta'));
    expect(primary).toHaveLength(1);
    expect(primary[0]).toHaveAttribute('data-hero-cta', 'landing-v3');
  });

  it('zeigt drei konkrete Einstiege mit echten Zielen und Status aus der Registry', () => {
    render(<MemoryRouter><LandingV3 /></MemoryRouter>);
    const offers = screen.getByRole('group', { name: 'Angebote von RealSync Dynamics & AI' });
    expect(within(offers).getAllByRole('link')).toHaveLength(3);
    const pages = screen.getByTestId('v3-hero-pages');
    expect(pages).toHaveAttribute('href', PRODUCTS.find(p => p.key === 'pages')!.href);
    expect(pages).toHaveTextContent('ab 749 €');
    expect(pages).toHaveTextContent('Inklusive Hosting und Bereitstellung');
    expect(pages).toHaveTextContent('Betreuung ab 79 €');
    const voice = screen.getByTestId('v3-hero-voice');
    expect(voice).toHaveAttribute('href', PRODUCTS.find(p => p.key === 'bots')!.href);
    expect(voice).toHaveTextContent('ab 49 € / Monat');
    expect(voice).toHaveTextContent('100 Gesprächsminuten inklusive');
    expect(voice).toHaveTextContent('einmalig ab 249 €');
    expect(voice).toHaveTextContent('Telefonie: In Vorbereitung');
    expect(screen.getByTestId('v3-hero-check')).toHaveAttribute('href', '/governance-os');
    expect(screen.getByTestId('v3-hero-check')).toHaveTextContent('DSGVO & EU AI Act');
    expect(screen.queryByRole('tablist', { name: 'Produkte' })).toBeNull();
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
    fireEvent.click(screen.getByRole('link', { name: 'Alle neun Produkte entdecken' }));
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
      .toHaveAttribute('href', '/landingpages');
    expect(within(row).getByRole('link', { name: 'Weitere externe Beispiele' }))
      .toHaveAttribute('href', 'https://landingpages.realsyncdynamicsai.de');
  });
});

describe('Datenschutz Anfrageformular 3D-Vorlagen', () => {
  it('nennt das Anfrageformular und Netlify als Empfänger', () => {
    const privacy = read('src/features/legal/PrivacyPolicy.tsx');
    expect(privacy).toContain('id="anfrage-3d-vorlagen"');
    expect(privacy).toContain('landingpages.realsyncdynamicsai.de');
    expect(privacy).toMatch(/Netlify \(USA/);
  });

  describe('Governance Scan inline in #start', () => {
    const AUDIT_SEITE = 'AUDIT-SEITE';
    const renderStart = () =>
      render(
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route path="/" element={<LandingV3 />} />
            <Route path="/audit" element={<div>{AUDIT_SEITE}</div>} />
          </Routes>
        </MemoryRouter>,
      );
    const fill = (site: string, email: string) => {
      fireEvent.change(screen.getByLabelText('Ihre Website'), { target: { value: site } });
      fireEvent.change(screen.getByLabelText('E-Mail für den Bericht'), { target: { value: email } });
      fireEvent.click(screen.getByTestId('v3-scan-submit'));
    };

    it('scannt auf der Startseite und zeigt das Ergebnis dort, ohne nach /audit zu wechseln', async () => {
      vi.mocked(requestFreeAudit).mockReset().mockResolvedValue({
        audit_id: 'a1b2',
        domain: 'muster.de',
        score: 64,
        severity: 'high',
        issues: [
          { id: 'i1', severity: 'low', title: 'Niedriger Befund', detail: '' },
          { id: 'i2', severity: 'high', title: 'Kein Cookie-Banner vor Tracking', detail: '' },
          { id: 'i3', severity: 'critical', title: 'Kein Impressum gefunden', detail: '' },
        ],
      });
      vi.mocked(sendFreeAuditReportEmail).mockReset();
      renderStart();
      fill('https://www.Muster.de/kontakt', 'info@muster.de');

      expect(requestFreeAudit).toHaveBeenCalledWith({
        domain: 'muster.de',
        email: 'info@muster.de',
        marketingConsent: false,
        honeypot: '',
        source: 'landing-v3',
      });
      const result = await screen.findByTestId('v3-scan-result');
      expect(within(result).getByTestId('v3-scan-score')).toHaveTextContent('64 / 100');
      const risks = within(result).getAllByRole('listitem').map((li) => li.textContent);
      expect(risks).toEqual(['Kritisch Kein Impressum gefunden', 'Hoch Kein Cookie-Banner vor Tracking']);
      expect(within(result).getByTestId('v3-scan-report-link')).toHaveAttribute('href', '/audit/result/a1b2');
      expect(sendFreeAuditReportEmail).toHaveBeenCalledWith('a1b2');
      expect(screen.queryByText(AUDIT_SEITE)).toBeNull();
    });

    it('fragt E-Mail und optionale Einwilligung ab, Datenschutzhinweis bleibt', () => {
      vi.mocked(requestFreeAudit).mockReset();
      renderStart();
      const consent = screen.getByTestId('v3-scan-consent');
      expect(consent).not.toBeChecked();
      expect(consent).toHaveAttribute('form', 'lv3-scan-form');
      const privacy = screen.getByTestId('v3-scan-privacy');
      expect(within(privacy).getByRole('link', { name: 'Datenschutzerklärung' })).toHaveAttribute('href', '/datenschutz');

      fill('muster.de', '');
      expect(screen.getByRole('alert')).toHaveTextContent('Bitte eine gültige E-Mail-Adresse');
      fill('keine domain', 'info@muster.de');
      expect(screen.getByRole('alert')).toHaveTextContent('Bitte eine Website-Adresse wie ihr-betrieb.de eingeben.');
      expect(requestFreeAudit).not.toHaveBeenCalled();
    });

    it('übergibt die Einwilligung nur, wenn sie angehakt ist', () => {
      vi.mocked(requestFreeAudit).mockReset().mockReturnValue(new Promise(() => {}));
      renderStart();
      fireEvent.click(screen.getByTestId('v3-scan-consent'));
      fill('muster.de', 'info@muster.de');
      expect(vi.mocked(requestFreeAudit).mock.calls[0]?.[0]).toMatchObject({ marketingConsent: true });
      expect(screen.getByTestId('v3-scan-submit')).toBeDisabled();
    });

    it('/audit bleibt erreichbar: ausführlicher Ablauf mit Domain, Rückfall bei Serverfehler', async () => {
      vi.mocked(requestFreeAudit).mockReset().mockRejectedValue(
        edgeError('Audit konnte nicht abgeschlossen werden. Bitte später erneut versuchen.', 500, 'INTERNAL'),
      );
      renderStart();
      expect(screen.getByTestId('v3-scan-audit-link')).toHaveAttribute('href', '/audit?source=landing-v3');
      fill('muster.de', 'info@muster.de');
      expect(screen.getByTestId('v3-scan-audit-link')).toHaveAttribute('href', '/audit?domain=muster.de&source=landing-v3');
      const error = await screen.findByTestId('v3-scan-error');
      expect(error).toHaveTextContent('Audit konnte nicht abgeschlossen werden.');
      expect(within(error).getByRole('link', { name: 'Auf der Audit-Seite erneut versuchen' }))
        .toHaveAttribute('href', '/audit?domain=muster.de&source=landing-v3');
      expect(screen.getByTestId('v3-scan-audit-link').getAttribute('href')).not.toMatch(/email/);
    });

    it('Rate-Limit (429): deutscher Hinweis, kein Rückfall nach /audit (gleiches Limit)', async () => {
      vi.mocked(requestFreeAudit).mockReset().mockRejectedValue(
        edgeError('too many audits, retry later', 429, 'RATE_LIMITED'),
      );
      renderStart();
      fill('muster.de', 'info@muster.de');
      const error = await screen.findByTestId('v3-scan-error');
      expect(error).toHaveTextContent('Zu viele Scans in kurzer Zeit. Bitte in einer Stunde erneut versuchen.');
      expect(error).not.toHaveTextContent('too many');
      expect(within(error).queryByRole('link')).toBeNull();
    });

    it('zeigt bei einer HTTP-Fehlerseite trotz gelieferten Scores keine Bewertung und versendet keinen Bericht', async () => {
      vi.mocked(sendFreeAuditReportEmail).mockClear();
      vi.mocked(requestFreeAudit).mockReset().mockResolvedValue({
        audit_id: 'http-error', domain: 'unavailable.example', fetched_status: 503,
        score: 88, severity: 'high', issues: [], coverage: 'full',
      });
      renderStart();
      fill('unavailable.example', 'info@example.org');
      const result = await screen.findByTestId('v3-scan-result');
      expect(within(result).queryByTestId('v3-scan-score')).toBeNull();
      expect(result).toHaveTextContent('HTTP 503');
      expect(sendFreeAuditReportEmail).not.toHaveBeenCalled();
    });

    it('nicht erreichbare Seite (coverage failed): kein Score, kein „keine kritischen Befunde“', async () => {
      vi.mocked(requestFreeAudit).mockReset().mockResolvedValue({
        audit_id: 'f1',
        domain: 'offline.de',
        score: 92,
        severity: 'info',
        issues: [],
        coverage: 'failed',
        coverage_notice: null,
      });
      renderStart();
      fill('offline.de', 'info@offline.de');
      const result = await screen.findByTestId('v3-scan-result');
      expect(within(result).queryByTestId('v3-scan-score')).toBeNull();
      expect(result).not.toHaveTextContent('92');
      expect(within(result).getByTestId('v3-scan-coverage')).toHaveTextContent('kein belastbares Scan-Ergebnis');
      expect(result).not.toHaveTextContent('Befunde insgesamt');
    });

    it('Link „Zum ausführlichen Scan“ ist während des Scans gesperrt', () => {
      vi.mocked(requestFreeAudit).mockReset().mockReturnValue(new Promise(() => {}));
      renderStart();
      fill('muster.de', 'info@muster.de');
      const link = screen.getByTestId('v3-scan-audit-link');
      expect(link).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(link);
      expect(screen.queryByText(AUDIT_SEITE)).toBeNull();
      expect(requestFreeAudit).toHaveBeenCalledTimes(1);
    });
  });
});
