/**
 * MA-04: Mini-App als SYNC-Pages-Baustein (siteos-core).
 *
 *   B1  Skript-Spiegel `MINI_APP_EVAL_JS` rechnet für alle Vorlagen wie `evaluateMiniApp`
 *   B2  Block-Bauer: Vorlage gesetzt, keine personenbezogenen Daten, nicht KI
 *   B3  Editor: nur Überschrift und Vorlage redaktionell, unbekannte Vorlage ⇒ erste
 *   B4  Renderer: Eingabemaske, Hinweis, kein Formular-Versand, Skript nur mit Mini-App
 *   B5  Renderer: Vorlage escaped im Attribut, kein `</script>`-Ausbruch
 *   B6  Skript der Seite ist syntaktisch gültiges JavaScript
 */
import { describe, expect, it } from 'vitest';
import {
  ADDABLE_KINDS,
  EDITABLE_CONTENT,
  HANDWERKER_ANGEBOT,
  MATERIALBEDARF,
  MINI_APP_EVAL_JS,
  MINI_APP_TEMPLATES,
  STUNDENSATZ,
  applyPageEdits,
  briefFromBlueprint,
  buildBlock,
  evaluateMiniApp,
  parseBrief,
  renderPage,
  synthesizeBlueprint,
  type MiniAppEvaluation,
  type MiniAppTemplate,
  type SiteBlock,
  type SiteBlueprint,
} from '../../packages/siteos-core/src/index';

type BrowserEval = (template: MiniAppTemplate, inputs: Record<string, unknown>) => {
  ok: boolean;
  primary?: { formatted: string };
  lines?: Array<{ formatted: string }>;
  errors?: Array<{ at: string; message: string }>;
};

const browserEval = new Function(`${MINI_APP_EVAL_JS}\nreturn rsdMiniEval;`)() as BrowserEval;

function normalizeCore(r: MiniAppEvaluation): unknown {
  return r.ok
    ? { ok: true, p: r.primary.formatted, l: r.lines.map((x) => x.formatted) }
    : { ok: false, e: r.errors.map((x) => [x.at, x.message]) };
}

function normalizeBrowser(r: ReturnType<BrowserEval>): unknown {
  return r.ok
    ? { ok: true, p: r.primary?.formatted, l: (r.lines ?? []).map((x) => x.formatted) }
    : { ok: false, e: (r.errors ?? []).map((x) => [x.at, x.message]) };
}

const SAMPLES: Record<string, Array<Record<string, unknown>>> = {
  [HANDWERKER_ANGEBOT.id]: [
    { stunden: '8', stundensatz: '65', material: '230,50', km: '30', km_satz: '0,30', zuschlag: '15', ust: 'regel' },
    { stunden: '1,25', stundensatz: '49,99', ust: 'ermaessigt', zuschlag: '7,5' },
    { stunden: '', stundensatz: '1' },
    { stunden: '-3', stundensatz: 'x', ust: 'nope' },
    { stunden: '10000', stundensatz: '10000', material: '10000000', ust: 'regel' },
  ],
  [MATERIALBEDARF.id]: [
    { flaeche: '42,5', verbrauch: '0,15', gebinde: '2,5', preis_gebinde: '39,90' },
    { flaeche: '10', verbrauch: '1', verschnitt: '0', gebinde: '5' },
    { flaeche: '1', verbrauch: '1', gebinde: '0' },
    { flaeche: '1000000', verbrauch: '10000', gebinde: '0,01' },
  ],
  [STUNDENSATZ.id]: [
    { gewinn: '40000', fixkosten: '20000', arbeitstage: '220', stunden_tag: '8' },
    { gewinn: '1', arbeitstage: '400', stunden_tag: '25', produktiv: '0' },
    { gewinn: '0', arbeitstage: '1', stunden_tag: '0,5', produktiv: '1' },
  ],
};

/** Inhalte der Inline-Skripte einer Seite, gelesen mit dem HTML-Parser (jsdom). */
function inlineScripts(html: string): string[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return Array.from(doc.querySelectorAll('script:not([src])')).map((el) => el.textContent ?? '');
}

function baseBlueprint(): SiteBlueprint {
  const brief = parseBrief('Erstelle eine Website für einen Malerbetrieb in Köln.');
  return synthesizeBlueprint(brief, { model: 'test-model', createdAt: '2026-12-14T08:00:00.000Z' });
}

function withMiniApp(content: Record<string, unknown>): { bp: SiteBlueprint; block: SiteBlock } {
  const bp = baseBlueprint();
  const page = bp.pages[0];
  const block: SiteBlock = buildBlock('mini-app', 7, page.path, briefFromBlueprint(bp), false);
  block.content = { ...block.content, ...content };
  const blocks = [...page.blocks];
  blocks.splice(Math.max(blocks.length - 2, 1), 0, block);
  return { bp: { ...bp, pages: [{ ...page, blocks }, ...bp.pages.slice(1)] }, block };
}

describe('B1 Skript-Spiegel', () => {
  it('deckt jede Vorlage mit Beispielen ab', () => {
    for (const t of MINI_APP_TEMPLATES) expect(SAMPLES[t.id]?.length ?? 0).toBeGreaterThan(0);
  });

  for (const t of MINI_APP_TEMPLATES) {
    it.each((SAMPLES[t.id] ?? []).map((s) => [JSON.stringify(s), s] as const))(`${t.id}: %s`, (_label, sample) => {
      // Die Seite bekommt die Vorlage als JSON — genau so wird sie hier übergeben.
      const template = JSON.parse(JSON.stringify(t)) as MiniAppTemplate;
      expect(normalizeBrowser(browserEval(template, sample))).toEqual(normalizeCore(evaluateMiniApp(t, sample)));
    });
  }
});

describe('B2 Block-Bauer', () => {
  it('legt eine Mini-App ohne Datenerhebung an', () => {
    const bp = baseBlueprint();
    const block = buildBlock('mini-app', 3, bp.pages[0].path, briefFromBlueprint(bp), false);
    expect(block.kind).toBe('mini-app');
    expect(block.processesPersonalData).toBe(false);
    expect(block.aiGenerated).toBe(false);
    expect(block.content.template).toBe(MINI_APP_TEMPLATES[0].id);
  });
});

describe('B3 Editor', () => {
  it('nur Überschrift und Vorlage sind redaktionell', () => {
    expect(Object.keys(EDITABLE_CONTENT['mini-app'])).toEqual(['heading', 'template']);
    expect(ADDABLE_KINDS).toContain('mini-app');
  });

  it('übernimmt eine bekannte Vorlage, ersetzt eine unbekannte durch die erste', () => {
    const bp = baseBlueprint();
    const page = bp.pages[0];
    const result = applyPageEdits(bp, [{
      path: page.path,
      blocks: [
        ...page.blocks.map((b) => ({ id: b.id, kind: b.kind })),
        { kind: 'mini-app', content: { heading: 'Was brauche ich?', template: MATERIALBEDARF.id } },
        { kind: 'mini-app', content: { heading: 'Fremd', template: 'eigener_code', steps: [] } },
      ],
    }]);
    const added = result.blueprint.pages[0].blocks.filter((b) => b.kind === 'mini-app');
    expect(added).toHaveLength(2);
    expect(added[0].content).toMatchObject({ heading: 'Was brauche ich?', template: MATERIALBEDARF.id });
    expect(added[1].content.template).toBe(MINI_APP_TEMPLATES[0].id);
    // Nicht redaktionelle Schlüssel (z. B. eigene Rechenschritte) kommen nicht durch.
    expect(added[1].content.steps).toBeUndefined();
  });
});

describe('B4 Renderer', () => {
  it('zeigt Eingabemaske, Hinweis und kein Absenden', () => {
    const { bp, block } = withMiniApp({ heading: 'Angebot schätzen', template: HANDWERKER_ANGEBOT.id });
    const html = renderPage(bp, bp.pages[0]);
    const start = html.indexOf(`<section id="${block.id}"`);
    expect(start).toBeGreaterThan(-1);
    const section = html.slice(start, html.indexOf('</section>', start));
    expect(section).toContain('Angebot schätzen');
    expect(section).toContain('name="stunden"');
    expect(section).toContain('<option value="">Bitte wählen</option>');
    expect(section).toContain('Unverbindliche Schätzung');
    expect(section).toContain('Ihre Eingaben werden nicht übertragen oder gespeichert.');
    expect(section).toContain('<form data-mini-app-form novalidate>');
    expect(section).not.toMatch(/<form[^>]*action=/);
    expect(html).toContain('function rsdMiniEval(');
  });

  it('ohne Mini-App kein Rechenskript', () => {
    const bp = baseBlueprint();
    expect(renderPage(bp, bp.pages[0])).not.toContain('rsdMiniEval');
  });

  it('unbekannte Vorlage ⇒ kein Block (fail-closed)', () => {
    const { bp, block } = withMiniApp({ template: 'gibt_es_nicht' });
    const html = renderPage(bp, bp.pages[0]);
    expect(html).not.toContain(`id="${block.id}"`);
    expect(html).not.toContain('rsdMiniEval');
  });
});

describe('B5 Escaping', () => {
  it('Überschrift und Vorlage landen escaped im Markup', () => {
    const { bp } = withMiniApp({ heading: '</script><script>alert(1)</script>', template: STUNDENSATZ.id });
    const html = renderPage(bp, bp.pages[0]);
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('data-mini-app="{&quot;id&quot;:&quot;stundensatz&quot;');
  });
});

describe('B6 Skript', () => {
  it('ist gültiges JavaScript', () => {
    const { bp } = withMiniApp({ template: HANDWERKER_ANGEBOT.id });
    const html = renderPage(bp, bp.pages[0]);
    const mini = inlineScripts(html).find((s) => s.includes('rsdMiniEval'));
    expect(mini).toBeDefined();
    expect(() => new Function(mini as string)).not.toThrow();
  });
});

describe('B7 Übernahme in die Anfrage', () => {
  it('findet das Nachrichtenfeld des Kontaktformulars (input oder textarea)', () => {
    const { bp: withApp } = withMiniApp({ template: HANDWERKER_ANGEBOT.id });
    const page = withApp.pages[0];
    const contact = buildBlock('contact-form', 8, page.path, briefFromBlueprint(withApp), false);
    contact.content = { ...contact.content, fields: ['name', 'email', 'message'] };
    const bp = { ...withApp, pages: [{ ...page, blocks: [...page.blocks, contact] }, ...withApp.pages.slice(1)] };
    const html = renderPage(bp, bp.pages[0]);
    // Das Kontaktformular liefert `message` als <input> (renderForm).
    expect(html).toMatch(/<input[^>]*name="message"/);
    expect(html).toContain('textarea[name=message],input[name=message]');
  });
});

describe('B8 Seite im DOM (jsdom)', () => {
  it('rechnet bei Eingabe und übernimmt das Ergebnis per Klick in die Anfrage', () => {
    const { bp: withApp } = withMiniApp({ template: HANDWERKER_ANGEBOT.id });
    const page = withApp.pages[0];
    const contact = buildBlock('contact-form', 8, page.path, briefFromBlueprint(withApp), false);
    contact.content = { ...contact.content, fields: ['name', 'email', 'message'] };
    const bp = { ...withApp, pages: [{ ...page, blocks: [...page.blocks, contact] }, ...withApp.pages.slice(1)] };
    const html = renderPage(bp, bp.pages[0]);
    // Seite mit dem HTML-Parser lesen (kein Regex): Skripte entnehmen, Rumpf ohne Skripte einsetzen.
    const parsed = new DOMParser().parseFromString(html, 'text/html');
    const script = inlineScripts(html).find((s) => s.includes('rsdMiniEval'));
    parsed.querySelectorAll('script').forEach((el) => el.remove());
    document.body.replaceChildren(...Array.from(parsed.body.childNodes).map((n) => document.importNode(n, true)));
    new Function(script as string)();

    const box = document.querySelector('[data-mini-app]') as HTMLElement;
    const form = box.querySelector('[data-mini-app-form]') as HTMLFormElement;
    const set = (name: string, value: string) => {
      (form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement).value = value;
    };
    set('stunden', '8');
    set('stundensatz', '65');
    set('material', '230,50');
    set('km', '30');
    set('km_satz', '0,30');
    set('zuschlag', '15');
    set('ust', 'regel');
    form.dispatchEvent(new Event('input', { bubbles: true }));

    expect(box.querySelector('[data-mini-app-output]')?.textContent).toBe('1.039,38 €');
    const button = box.querySelector('[data-mini-app-transfer]') as HTMLButtonElement;
    expect(button.hidden).toBe(false);
    button.click();
    const message = document.querySelector('input[name=message]') as HTMLInputElement;
    expect(message.value).toContain('Angebotsrechner Handwerk (eigene Angaben, unverbindlich):');
    expect(message.value).toContain('Richtpreis gesamt: 1.039,38 €');
  });
});
