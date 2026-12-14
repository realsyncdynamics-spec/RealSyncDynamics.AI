/**
 * MA-01: Preisrechner als SYNC-Pages-Baustein (siteos-core).
 *
 *   C1  Berechnung: Cent-genau, Menge mit zwei Nachkommastellen, Grenzen
 *   C2  Ungültige Leistungen fallen heraus, Index bleibt stabil (fail-closed)
 *   C3  Euro-Format ohne Intl; Inline-Skript (`PRICE_FORMAT_JS`) rechnet gleich
 *   C4  Block-Bauer: leer angelegt, Rechtsgrundlage, Datenschutz-Link, nicht KI
 *   C5  Editor: Betrieb pflegt Leistungen ohne Code (applyPageEdits bereinigt)
 *   C6  KI-Kennzeichnung: `intro.aiDrafted` hält `aiGenerated`, auch nach Änderung
 *   C7  Renderer: Richtpreis + „Unverbindliche Schätzung" sichtbar, Skript nur
 *       mit Preisrechner, ohne gültige Leistung kein Block
 *   C8  Renderer mit Eingang: dasselbe Formular wie Kontakt, keine Mandanten-IDs
 *   C9  Analyse: Preisrechner ohne Rechtsgrundlage wird gemeldet
 */
import { describe, expect, it } from 'vitest';
import {
  ADDABLE_KINDS,
  AI_TEXT_LABEL,
  EDITABLE_CONTENT,
  PRICE_ESTIMATE_NOTICE,
  PRICE_FORMAT_JS,
  analyzeBlueprint,
  applyPageEdits,
  briefFromBlueprint,
  buildBlock,
  estimatePrice,
  formatEuroCents,
  formatPriceRange,
  formatQuantity,
  hasAiDraftedText,
  normalizePriceItems,
  parseBrief,
  parseQuantity,
  parseServiceIndex,
  renderPage,
  synthesizeBlueprint,
  type SiteBlock,
  type SiteBlueprint,
} from '../../packages/siteos-core/src/index';

const ITEMS = [
  { label: 'Wand streichen', unit: 'm²', priceMin: 12, priceMax: 18.5 },
  { label: 'Ohne Preis', unit: 'm²', priceMin: 0, priceMax: 0 },
  { label: 'Tapezieren', unit: 'm²', priceMin: 20, priceMax: 15 },
  { label: 'Anfahrt', unit: 'Pauschale', priceMin: 45, priceMax: 45 },
];

function baseBlueprint(): SiteBlueprint {
  const brief = parseBrief('Erstelle eine Website für einen Malerbetrieb in Köln.');
  return synthesizeBlueprint(brief, { model: 'test-model', createdAt: '2026-12-13T10:00:00.000Z' });
}

function withCalculator(content: Record<string, unknown>, aiGenerated = false): { bp: SiteBlueprint; block: SiteBlock } {
  const bp = baseBlueprint();
  const page = bp.pages[0];
  const block: SiteBlock = {
    ...buildBlock('price-calculator', 7, page.path, briefFromBlueprint(bp), false),
    aiGenerated,
  };
  block.content = { ...block.content, ...content };
  const blocks = [...page.blocks];
  blocks.splice(Math.max(blocks.length - 2, 1), 0, block);
  return { bp: { ...bp, pages: [{ ...page, blocks }, ...bp.pages.slice(1)] }, block };
}

describe('C1 Berechnung', () => {
  it('rechnet Spanne × Menge cent-genau', () => {
    const e = estimatePrice(ITEMS, '0', '12,5');
    expect(e).not.toBeNull();
    expect(e!.minCents).toBe(15_000);
    expect(e!.maxCents).toBe(23_125);
    expect(formatPriceRange(e!.minCents, e!.maxCents)).toBe('150,00 € – 231,25 €');
  });

  it('akzeptiert Punkt und Komma, höchstens zwei Nachkommastellen', () => {
    expect(parseQuantity('3')).toBe(300);
    expect(parseQuantity('3.5')).toBe(350);
    expect(parseQuantity('3,25')).toBe(325);
    expect(parseQuantity(2.5)).toBe(250);
    expect(parseQuantity('3,255')).toBeNull();
    expect(parseQuantity('0')).toBeNull();
    expect(parseQuantity('-1')).toBeNull();
    expect(parseQuantity('abc')).toBeNull();
    expect(parseQuantity('100001')).toBeNull();
    expect(parseQuantity('100000')).toBe(10_000_000);
    expect(parseQuantity(true)).toBeNull();
  });

  it('Index nur als kleine Ganzzahl', () => {
    expect(parseServiceIndex('0')).toBe(0);
    expect(parseServiceIndex('23')).toBe(23);
    expect(parseServiceIndex('24')).toBeNull();
    expect(parseServiceIndex('1.0')).toBeNull();
    expect(parseServiceIndex('')).toBeNull();
    expect(parseServiceIndex(undefined)).toBeNull();
  });

  it('gleiche Grenzen ergeben einen Betrag', () => {
    const e = estimatePrice(ITEMS, 3, 1)!;
    expect(formatPriceRange(e.minCents, e.maxCents)).toBe('45,00 €');
  });
});

describe('C2 ungültige Leistungen', () => {
  it('filtert ohne Preis / Untergrenze über Obergrenze, Index bleibt stabil', () => {
    const items = normalizePriceItems(ITEMS);
    expect(items).toHaveLength(4);
    expect(items[0]?.label).toBe('Wand streichen');
    expect(items[1]).toBeNull();
    expect(items[2]).toBeNull();
    expect(items[3]?.label).toBe('Anfahrt');
    expect(estimatePrice(ITEMS, 1, 1)).toBeNull();
    expect(estimatePrice(ITEMS, 2, 1)).toBeNull();
    expect(estimatePrice(ITEMS, 9, 1)).toBeNull();
  });

  it('kein Eintrag ohne Bezeichnung, Einheit fällt auf „Einheit" zurück', () => {
    const items = normalizePriceItems([{ label: '  ', priceMin: 1, priceMax: 2 }, { label: 'X', priceMin: 1, priceMax: 2 }]);
    expect(items[0]).toBeNull();
    expect(items[1]?.unit).toBe('Einheit');
  });
});

describe('C3 Format und Skript-Spiegel', () => {
  it('deutsches Format ohne Intl', () => {
    expect(formatEuroCents(0)).toBe('0,00 €');
    expect(formatEuroCents(5)).toBe('0,05 €');
    expect(formatEuroCents(123_456_789)).toBe('1.234.567,89 €');
    expect(formatQuantity(1250)).toBe('12,5');
    expect(formatQuantity(1205)).toBe('12,05');
    expect(formatQuantity(100_000_00)).toBe('100.000');
  });

  it('PRICE_FORMAT_JS liefert dieselben Zeichenketten wie der Kern', () => {
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const js = new Function(`${PRICE_FORMAT_JS}\nreturn { rsdEur: rsdEur, rsdRange: rsdRange };`)() as {
      rsdEur: (c: number) => string;
      rsdRange: (a: number, b: number) => string;
    };
    for (const cents of [0, 1, 99, 100, 1_000, 99_999, 100_000, 123_456_789]) {
      expect(js.rsdEur(cents)).toBe(formatEuroCents(cents));
    }
    expect(js.rsdRange(15_000, 23_125)).toBe(formatPriceRange(15_000, 23_125));
    expect(js.rsdRange(4_500, 4_500)).toBe(formatPriceRange(4_500, 4_500));
  });
});

describe('C4 Block-Bauer', () => {
  it('legt den Preisrechner leer, mit Rechtsgrundlage und ohne KI-Kennzeichnung an', () => {
    const bp = baseBlueprint();
    const block = buildBlock('price-calculator', 1, '/', briefFromBlueprint(bp), true);
    expect(block.kind).toBe('price-calculator');
    expect(block.processesPersonalData).toBe(true);
    expect(block.aiGenerated).toBe(false);
    expect(block.content.items).toEqual([]);
    expect(block.content.requiresRealContent).toBe(true);
    expect(block.content.legalBasis).toMatch(/Art\. 6/);
    expect(block.content.privacyHref).toBe('/datenschutz');
    expect(ADDABLE_KINDS).toContain('price-calculator');
    expect(Object.keys(EDITABLE_CONTENT['price-calculator'])).toEqual(['heading', 'intro', 'items', 'fields', 'consentText']);
  });
});

describe('C5 Pflege ohne Code (applyPageEdits)', () => {
  it('neuer Baustein mit Leistungen; Zahlen werden bereinigt, Grenzen geklemmt', () => {
    const bp = baseBlueprint();
    const page = bp.pages[0];
    const result = applyPageEdits(bp, [{
      path: page.path,
      blocks: [
        ...page.blocks.map((b) => ({ id: b.id, kind: b.kind })),
        {
          kind: 'price-calculator',
          content: {
            heading: 'Was kostet mein Anstrich?',
            items: [
              { label: 'Wand streichen', unit: 'm²', priceMin: '12,5', priceMax: 18 },
              { label: 'Zu teuer', unit: 'm²', priceMin: -5, priceMax: 9_999_999 },
            ],
            // Nicht redaktionell — wird ignoriert.
            legalBasis: '',
            processesPersonalData: false,
          },
        },
      ],
    }]);
    const added = result.blueprint.pages[0].blocks.find((b) => b.kind === 'price-calculator')!;
    expect(added).toBeDefined();
    expect(added.processesPersonalData).toBe(true);
    expect(added.content.legalBasis).toMatch(/Art\. 6/);
    expect(added.content.heading).toBe('Was kostet mein Anstrich?');
    expect(added.content.items).toEqual([
      { label: 'Wand streichen', unit: 'm²', priceMin: 12.5, priceMax: 18 },
      { label: 'Zu teuer', unit: 'm²', priceMin: 0, priceMax: 1_000_000 },
    ]);
    expect(result.changes.some((c) => c.code === 'block.added' && c.kind === 'price-calculator')).toBe(true);
  });
});

describe('C6 KI-Kennzeichnung', () => {
  it('aiDrafted hält aiGenerated, Handtext nicht; leerer Text verwirft die Kennzeichnung', () => {
    const { bp, block } = withCalculator({ items: ITEMS });
    const edit = (intro: unknown) => applyPageEdits(bp, [{
      path: bp.pages[0].path,
      blocks: bp.pages[0].blocks.map((b) => (b.id === block.id ? { id: b.id, kind: b.kind, content: { intro } } : { id: b.id, kind: b.kind })),
    }]).blueprint.pages[0].blocks.find((b) => b.id === block.id)!;

    const drafted = edit({ text: 'Vorschlag aus dem Gateway.', aiDrafted: true });
    expect(drafted.content.intro).toEqual({ text: 'Vorschlag aus dem Gateway.', aiDrafted: true });
    expect(drafted.aiGenerated).toBe(true);
    expect(hasAiDraftedText('price-calculator', drafted.content)).toBe(true);

    const manual = edit({ text: 'Selbst geschrieben.', aiDrafted: false });
    expect(manual.aiGenerated).toBe(false);

    const cleared = edit({ text: '   ', aiDrafted: true });
    expect(cleared.content.intro).toBeNull();
    expect(cleared.aiGenerated).toBe(false);
  });

  it('eine spätere Bearbeitung anderer Felder entfernt die Kennzeichnung nicht', () => {
    const { bp, block } = withCalculator({ items: ITEMS, intro: { text: 'KI-Text', aiDrafted: true } }, true);
    const next = applyPageEdits(bp, [{
      path: bp.pages[0].path,
      blocks: bp.pages[0].blocks.map((b) => (b.id === block.id ? { id: b.id, kind: b.kind, content: { heading: 'Neu' } } : { id: b.id, kind: b.kind })),
    }]).blueprint.pages[0].blocks.find((b) => b.id === block.id)!;
    expect(next.content.heading).toBe('Neu');
    expect(next.aiGenerated).toBe(true);
  });
});

describe('C7 Renderer', () => {
  it('zeigt Preisliste, Erst-Richtpreis und den Hinweis „Unverbindliche Schätzung"', () => {
    const { bp, block } = withCalculator({ items: ITEMS, heading: 'Preisrechner' });
    const html = renderPage(bp, bp.pages[0]);
    expect(html).toContain(`id="${block.id}" data-price-calculator`);
    expect(html).toContain(`${PRICE_ESTIMATE_NOTICE}.`);
    expect(html).toContain('data-price-output>12,00 € – 18,50 €</output>');
    // Nur gültige Leistungen, Index des Blueprints als Wert.
    expect(html).toContain('<option value="0" data-min="1200" data-max="1850" data-unit="m²">Wand streichen</option>');
    expect(html).toContain('<option value="3" data-min="4500" data-max="4500" data-unit="Pauschale">Anfahrt</option>');
    expect(html).not.toContain('Ohne Preis');
    expect(html).not.toContain('Tapezieren');
    expect(html).toContain('<button type="submit">Anfrage senden</button>');
    expect(html.match(/function rsdEur/g)).toHaveLength(1);
    // Ohne Anbindung: Formular ohne Ziel, wie das Kontaktformular.
    expect(html).not.toContain('data-site-inbox');
  });

  it('ohne gültige Leistung kein Block und kein Skript', () => {
    const { bp, block } = withCalculator({ items: [{ label: 'X', unit: 'm²', priceMin: 0, priceMax: 0 }] });
    const html = renderPage(bp, bp.pages[0]);
    expect(html).not.toContain(block.id);
    expect(html).not.toContain('rsdEur');
  });

  it('Seiten ohne Preisrechner bleiben ohne Rechenskript', () => {
    const bp = baseBlueprint();
    for (const page of bp.pages) {
      const html = renderPage(bp, page);
      expect(html).not.toContain('data-price-calculator');
      expect(html).not.toContain('rsdEur');
    }
  });

  it('KI-formulierte Einleitung ist für Besucher sichtbar gekennzeichnet', () => {
    const drafted = withCalculator({ items: ITEMS, intro: { text: 'Text <b>vom</b> Modell', aiDrafted: true } }, true);
    const html = renderPage(drafted.bp, drafted.bp.pages[0]);
    expect(html).toContain(`<p data-ai-generated="text"><span class="ai-label">${AI_TEXT_LABEL}:</span> Text &lt;b&gt;vom&lt;/b&gt; Modell</p>`);

    const manual = withCalculator({ items: ITEMS, intro: { text: 'Handtext', aiDrafted: false } });
    const plain = renderPage(manual.bp, manual.bp.pages[0]);
    expect(plain).toContain('<p>Handtext</p>');
    expect(plain).not.toContain(AI_TEXT_LABEL);
  });
});

describe('C8 Renderer mit Anfragen-Eingang', () => {
  it('sendet an site-inbox mit site_ref und form_ref = Block-ID, ohne Mandanten-IDs', () => {
    const { bp, block } = withCalculator({ items: ITEMS });
    const html = renderPage(bp, bp.pages[0], {
      inbox: { siteRef: 'AbCdEfGhIjKlMnOpQrStUvWx', endpoint: 'https://proj.supabase.co/functions/v1/site-inbox' },
    });
    const section = html.slice(html.indexOf(`<section id="${block.id}"`), html.indexOf('</section>', html.indexOf(`<section id="${block.id}"`)));
    expect(section).toContain('action="https://proj.supabase.co/functions/v1/site-inbox"');
    expect(section).toContain('name="site_ref" value="AbCdEfGhIjKlMnOpQrStUvWx"');
    expect(section).toContain(`name="form_ref" value="${block.id}"`);
    expect(section).toContain('name="leistung"');
    expect(section).toContain('name="menge"');
    expect(section).not.toContain('name="richtpreis"');
    expect(section).not.toMatch(/tenant_id|website_project_id/);
    expect(html).toContain('form[data-site-inbox]');
  });
});

describe('C9 Analyse', () => {
  it('Preisrechner ohne Rechtsgrundlage wird wie ein Formular gemeldet', () => {
    const { bp } = withCalculator({ items: ITEMS, legalBasis: '' });
    const findings = analyzeBlueprint(bp);
    expect(findings.some((f) => f.code === 'gdpr.form-without-legal-basis')).toBe(true);
  });
});
