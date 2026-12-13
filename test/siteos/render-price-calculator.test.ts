import { describe, expect, it } from 'vitest';
import {
  ADDABLE_KINDS,
  EDITABLE_CONTENT,
  buildSiteFromPrompt,
  labelFor,
  renderBlockHtml,
  renderPage,
  type SiteBlock,
} from '../../packages/siteos-core/src/index';
import {
  PRICE_CALCULATOR_DISCLAIMER,
  parseAmount,
  priceItemsFrom,
  renderPriceCalculatorScript,
} from '../../packages/siteos-core/src/render/priceCalculator';

/**
 * MA-01: Preisrechner als SYNC-Pages-Baustein. Preise kommen nur vom Betrieb,
 * der Block erhebt keine Daten, die Anfrage läuft über das Kontaktformular.
 */

function calculatorBlock(content: Record<string, unknown>): SiteBlock {
  return {
    id: 'home--price-calculator--0',
    kind: 'price-calculator',
    content,
    processesPersonalData: false,
    thirdPartyHosts: [],
    aiGenerated: false,
  };
}

async function blueprintForTest() {
  const { blueprint } = await buildSiteFromPrompt('Erstelle eine Website für einen Zahnarzt in Hamburg.', {
    locale: 'de', model: null, createdAt: '2026-12-13T00:00:00.000Z',
  });
  return blueprint;
}

describe('parseAmount', () => {
  it('liest deutsche und einfache Beträge', () => {
    expect(parseAmount('80')).toBe(80);
    expect(parseAmount('12,50')).toBe(12.5);
    expect(parseAmount('1.250,50')).toBe(1250.5);
    expect(parseAmount('1250.5')).toBe(1250.5);
    expect(parseAmount('45 €')).toBe(45);
  });

  it('verwirft leere, negative, unsinnige und zu große Werte', () => {
    for (const raw of ['', '  ', '-5', '0', 'abc', '1e12', '12,345', '99999999', null, undefined, {}]) {
      expect(parseAmount(raw)).toBeNull();
    }
  });
});

describe('priceItemsFrom', () => {
  it('übernimmt nur gültige Einträge; fehlendes Bis gilt als Festpreis', () => {
    const items = priceItemsFrom({
      items: [
        { label: 'Wand streichen', unit: 'm²', priceFrom: '12', priceTo: '18' },
        { label: 'Anfahrt', unit: '', priceFrom: '45', priceTo: '' },
        { label: '', unit: 'm²', priceFrom: '10', priceTo: '20' },
        { label: 'Umgekehrt', unit: 'm²', priceFrom: '20', priceTo: '10' },
        { label: 'Ohne Preis', unit: 'm²', priceFrom: '', priceTo: '' },
      ],
    });
    expect(items).toEqual([
      { label: 'Wand streichen', unit: 'm²', from: 12, to: 18 },
      { label: 'Anfahrt', unit: 'Pauschal', from: 45, to: 45 },
    ]);
  });
});

describe('Block price-calculator', () => {
  it('ist im Baukasten verfügbar und redaktionell beschrieben', () => {
    expect(ADDABLE_KINDS).toContain('price-calculator');
    expect(Object.keys(EDITABLE_CONTENT['price-calculator'])).toEqual(['heading', 'items', 'note']);
    expect(labelFor('price-calculator')).toBe('Preisrechner');
  });

  it('rendert ohne gültige Preise nichts (keine erfundenen Beträge)', async () => {
    const blueprint = await blueprintForTest();
    const html = renderBlockHtml(blueprint, calculatorBlock({
      heading: 'Preisrechner',
      items: [{ label: 'Wand streichen', unit: 'm²', priceFrom: '', priceTo: '' }],
      note: null,
    }), 'h2');
    expect(html).toBe('');
  });

  it('rendert Preisliste, Rechner und festen Hinweis — escaped und ohne Datenerhebung', async () => {
    const blueprint = await blueprintForTest();
    const html = renderBlockHtml(blueprint, calculatorBlock({
      heading: 'Was kostet <b>das</b>?',
      items: [{ label: 'Wand "streichen"', unit: 'm²', priceFrom: '12', priceTo: '18' }],
      note: 'Preise inkl. Material',
    }), 'h2');

    expect(html).toContain('data-price-calculator');
    expect(html).toContain('Was kostet &lt;b&gt;das&lt;/b&gt;?');
    expect(html).toContain('Wand &quot;streichen&quot;');
    expect(html).not.toContain('<b>das</b>');
    expect(html).toContain('12 € – 18 €');
    expect(html).toContain('data-from="12"');
    expect(html).toContain('data-to="18"');
    expect(html).toContain(PRICE_CALCULATOR_DISCLAIMER);
    expect(html).toContain('Preise inkl. Material');
    // Kein eigenes Absenden: weder method/action noch Eingabe personenbezogener Daten.
    expect(html).not.toMatch(/method=|action=/);
    expect(html).not.toMatch(/name="(email|phone|name)"/);
  });

  it('hängt das Skript nur an Seiten mit Rechner an', async () => {
    const blueprint = await blueprintForTest();
    const page = blueprint.pages[0];
    const script = renderPriceCalculatorScript();

    expect(renderPage(blueprint, page)).not.toContain(script);

    const withCalc = {
      ...page,
      blocks: [
        ...page.blocks.slice(0, 1),
        calculatorBlock({ heading: 'Preise', items: [{ label: 'Anfahrt', unit: 'Pauschal', priceFrom: '45', priceTo: '' }], note: null }),
        ...page.blocks.slice(1),
      ],
    };
    const html = renderPage(blueprint, withCalc);
    expect(html).toContain(script);
    expect(html.match(/<h1/g)).toHaveLength(1);

    // Leerer Rechner: weder Markup noch Skript.
    const emptyCalc = {
      ...page,
      blocks: [...page.blocks, calculatorBlock({ heading: 'Preise', items: [], note: null })],
    };
    const emptyHtml = renderPage(blueprint, emptyCalc);
    expect(emptyHtml).not.toContain('data-price-calculator');
    expect(emptyHtml).not.toContain(script);
  });

  it('das Skript hat keinen Netzwerkzugriff', () => {
    const script = renderPriceCalculatorScript();
    expect(script).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon|document\.cookie|localStorage/);
  });
});
