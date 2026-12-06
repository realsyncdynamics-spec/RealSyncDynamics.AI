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
import { faqs, planCards, PRODUCTS, productStatus, STATUS_TEXT } from '../../src/components/landing/v3/landingV3Data';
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

  it('rendert alle vier Produkte, AI Receptionist als „In Vorbereitung“, Rechtslinks erreichbar', () => {
    render(<MemoryRouter><LandingV3 /></MemoryRouter>);
    expect(screen.getByTestId('v3-hero-heading')).toHaveTextContent('Ihre Ideen.In Bewegung.');
    for (const p of PRODUCTS) expect(screen.getByTestId(`v3-product-${p.key}`)).toHaveAttribute('href', p.href);
    expect(screen.getByTestId('v3-product-bots')).toHaveTextContent('In Vorbereitung');
    const legal = screen.getByRole('navigation', { name: 'Rechtliches' });
    for (const [label, href] of [['Impressum', '/impressum'], ['Datenschutz', '/datenschutz'], ['Widerruf', '/widerruf']]) {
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

  it('verlinkt die vier Produkte unter SYNC direkt und in der vereinbarten Reihenfolge', () => {
    render(<MemoryRouter><LandingV3 /></MemoryRouter>);
    const links = within(screen.getByRole('group', { name: 'Produkte' })).getAllByRole('link');
    expect(links.map(link => link.getAttribute('href')?.split('?')[0])).toEqual([
      '/ki-bots', '/app-builder', '/governance-os', '/claude-code-optimizer',
    ]);
    expect(screen.getByTestId('v3-customer-journey').children).toHaveLength(6);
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

  it('Hero stellt SYNC als KI-Assistenten vor, ohne Hilfe-Versprechen', () => {
    render(<MemoryRouter><LandingV3 /></MemoryRouter>);
    const intro = screen.getByTestId('v3-sync-intro');
    expect(intro).toHaveTextContent('Hallo, ich bin SYNC – der KI-Assistent von RealSync Dynamics & AI.');
    expect(intro.textContent ?? '').not.toMatch(/helfe|begleite|unterstütze|berate/i);
    expect(within(screen.getByTestId('v3-sync-stage')).getByText('SYNC · KI-Assistent')).toBeInTheDocument();
  });

  it('Hauptbutton im Hero blendet den Assistent-Button aus (data-hero-cta)', () => {
    render(<MemoryRouter><LandingV3 /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Kostenlosen Check starten' })).toHaveAttribute('data-hero-cta', 'landing-v3');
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
