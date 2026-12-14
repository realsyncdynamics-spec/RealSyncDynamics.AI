/**
 * MA-02: Mini-App-Vorlagenmodell (siteos-core).
 *
 *   M1  Festkomma: Eingaben mit höchstens zwei Nachkommastellen, deutsches Format
 *   M2  Vorlagenprüfung: doppelte IDs, unbekannte Felder, Vorwärtsverweise, falsche Arität
 *   M3  Eingaben: Pflicht, Bereich, Auswahl nur aus Optionen, fremde Schlüssel ignoriert
 *   M4  Auswertung: kaufmännische Rundung, Division durch 0 und Überlauf fail-closed
 *   M5  Vorlage „Angebotsrechner Handwerk" rechnet ein Beispiel cent-genau nach
 *   M6  Alle Vorlagen im Verzeichnis sind gültig und haben einen Hinweis
 */
import { describe, expect, it } from 'vitest';
import {
  HANDWERKER_ANGEBOT,
  MINI_APP_TEMPLATES,
  evaluateMiniApp,
  formatScaled,
  miniAppTemplateById,
  parseMiniAppInputs,
  toScaled,
  validateMiniAppTemplate,
  type MiniAppTemplate,
} from '../../packages/siteos-core/src/index';

function tiny(overrides: Partial<MiniAppTemplate> = {}): MiniAppTemplate {
  return {
    id: 'test_app',
    version: 1,
    name: 'Test',
    summary: 'Testvorlage',
    audience: 'Tests',
    fields: [
      { id: 'a', label: 'A', kind: 'number', required: true },
      { id: 'b', label: 'B', kind: 'number', required: true },
    ],
    steps: [{ id: 'q', label: 'Quotient', format: 'number', expr: { op: 'div', args: [{ field: 'a' }, { field: 'b' }] } }],
    result: { primary: 'q', lines: [] },
    notice: 'Nur ein Test.',
    ...overrides,
  };
}

describe('M1 Festkomma', () => {
  it('liest Zahlen mit Komma und Punkt, höchstens zwei Nachkommastellen', () => {
    expect(toScaled('12,5')).toBe(1250n);
    expect(toScaled('12.50')).toBe(1250n);
    expect(toScaled(3)).toBe(300n);
    expect(toScaled('1,234')).toBeNull();
    expect(toScaled('abc')).toBeNull();
    expect(toScaled(Number.NaN)).toBeNull();
    expect(toScaled(undefined)).toBeNull();
  });

  it('formatiert deutsch ohne Intl', () => {
    expect(formatScaled(123456789)).toBe('1.234.567,89');
    expect(formatScaled(5)).toBe('0,05');
    expect(formatScaled(-150)).toBe('-1,50');
    expect(formatScaled(150, 0)).toBe('2');
  });
});

describe('M2 Vorlagenprüfung', () => {
  it('akzeptiert eine gültige Vorlage', () => {
    expect(validateMiniAppTemplate(tiny())).toEqual([]);
  });

  it('lehnt doppelte IDs ab', () => {
    const t = tiny({ steps: [{ id: 'a', label: 'X', format: 'number', expr: { field: 'a' } }], result: { primary: 'a', lines: [] } });
    expect(validateMiniAppTemplate(t).length).toBeGreaterThan(0);
  });

  it('lehnt unbekannte Felder und Vorwärtsverweise ab', () => {
    expect(validateMiniAppTemplate(tiny({ steps: [{ id: 'q', label: 'Q', format: 'number', expr: { field: 'zz' } }] })).length).toBeGreaterThan(0);
    const forward = tiny({
      steps: [
        { id: 'q', label: 'Q', format: 'number', expr: { ref: 'r' } },
        { id: 'r', label: 'R', format: 'number', expr: { field: 'a' } },
      ],
    });
    expect(validateMiniAppTemplate(forward).some((e) => e.message.includes('kein früherer Schritt'))).toBe(true);
  });

  it('lehnt falsche Arität und unbekannte Operationen ab', () => {
    const arity = tiny({ steps: [{ id: 'q', label: 'Q', format: 'number', expr: { op: 'div', args: [{ field: 'a' }] } }] });
    expect(validateMiniAppTemplate(arity).length).toBeGreaterThan(0);
    const unknownOp = tiny({
      steps: [{ id: 'q', label: 'Q', format: 'number', expr: { op: 'pow' as never, args: [{ field: 'a' }, { field: 'b' }] } }],
    });
    expect(validateMiniAppTemplate(unknownOp).length).toBeGreaterThan(0);
  });

  it('prüft Optionswerte gegen Wertebereich und Betragsgrenze', () => {
    const t = tiny({
      fields: [{
        id: 'a', label: 'A', kind: 'select', required: true, max: 10,
        options: [{ value: 'gross', label: 'Groß', amount: 2_000_000_000 }, { value: 'neg', label: 'Negativ', amount: -5 }],
      }],
      steps: [{ id: 'q', label: 'Q', format: 'number', expr: { op: 'add', args: [{ field: 'a' }, { const: 0 }] } }],
    });
    expect(validateMiniAppTemplate(t).filter((e) => e.message.includes('Optionswert'))).toHaveLength(2);
    expect(evaluateMiniApp(t, { a: 'gross' }).ok).toBe(false);
  });

  it('wirft bei ungültigen Feldgrenzen nicht, sondern meldet einen Vorlagenfehler', () => {
    for (const bad of [{ min: Number.NaN }, { max: Number.POSITIVE_INFINITY }]) {
      const t = tiny({ fields: [{ id: 'a', label: 'A', kind: 'number', required: true, default: 1, ...bad }, { id: 'b', label: 'B', kind: 'number', required: true }] });
      expect(() => validateMiniAppTemplate(t)).not.toThrow();
      expect(validateMiniAppTemplate(t).some((e) => e.message.includes('Wertebereich'))).toBe(true);
      expect(() => evaluateMiniApp(t, { a: 1, b: 1 })).not.toThrow();
    }
  });

  it('verlangt einen Hinweis am Ergebnis', () => {
    expect(validateMiniAppTemplate(tiny({ notice: '  ' })).some((e) => e.message.includes('Hinweis'))).toBe(true);
  });

  it('wertet eine ungültige Vorlage nicht aus', () => {
    const result = evaluateMiniApp(tiny({ notice: '' }), { a: 1, b: 1 });
    expect(result.ok).toBe(false);
  });
});

describe('M3 Eingaben', () => {
  it('meldet fehlende Pflichtangaben und Bereichsverletzungen', () => {
    const parsed = parseMiniAppInputs(HANDWERKER_ANGEBOT, { stunden: '-1', stundensatz: '' });
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    const codes = Object.fromEntries(parsed.errors.map((e) => [e.at, e.code]));
    expect(codes.stunden).toBe('out_of_range');
    expect(codes.stundensatz).toBe('missing');
    expect(codes.ust).toBe('missing');
  });

  it('nimmt bei Auswahl nur bekannte Optionen an', () => {
    const parsed = parseMiniAppInputs(HANDWERKER_ANGEBOT, { stunden: 1, stundensatz: 1, ust: '42' });
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.errors[0]).toMatchObject({ at: 'ust', code: 'unknown_option' });
  });

  it('ignoriert fremde Schlüssel, auch ein mitgeschicktes Ergebnis', () => {
    const result = evaluateMiniApp(HANDWERKER_ANGEBOT, { stunden: 1, stundensatz: 10, ust: 'keine', gesamt: 999999 });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.primary.formatted).toBe('10,00 €');
  });
});

describe('M4 Auswertung', () => {
  it('rundet kaufmännisch', () => {
    const result = evaluateMiniApp(tiny(), { a: 2, b: 3 });
    expect(result.ok && result.primary.formatted).toBe('0,67');
  });

  it('Division durch 0 ergibt kein Ergebnis', () => {
    const result = evaluateMiniApp(tiny(), { a: 1, b: 0 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0].code).toBe('division_by_zero');
  });

  it('Überlauf ergibt kein Ergebnis', () => {
    const t = tiny({
      fields: [{ id: 'a', label: 'A', kind: 'number', required: true }],
      steps: [{ id: 'q', label: 'Q', format: 'number', expr: { op: 'mul', args: [{ field: 'a' }, { field: 'a' }] } }],
    });
    const result = evaluateMiniApp(t, { a: 1_000_000 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0].code).toBe('overflow');
  });

  it('ceilTo rundet auf Vielfache auf', () => {
    const t = tiny({
      steps: [{ id: 'q', label: 'Q', format: 'number', expr: { op: 'ceilTo', args: [{ field: 'a' }, { field: 'b' }] } }],
    });
    const result = evaluateMiniApp(t, { a: '10,2', b: 5 });
    expect(result.ok && result.primary.formatted).toBe('15');
  });
});

describe('M5 Angebotsrechner Handwerk', () => {
  it('rechnet ein Beispiel cent-genau', () => {
    const result = evaluateMiniApp(HANDWERKER_ANGEBOT, {
      stunden: '8',
      stundensatz: '65',
      material: '230,50',
      km: '30',
      km_satz: '0,30',
      zuschlag: '15',
      ust: 'regel',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const lines = Object.fromEntries(result.lines.map((l) => [l.id, l.formatted]));
    expect(lines.arbeit).toBe('520,00 €');
    expect(lines.anfahrt).toBe('9,00 €');
    // 759,50 € × 15 % = 113,925 € ⇒ 113,93 €
    expect(lines.zuschlag_betrag).toBe('113,93 €');
    expect(lines.netto).toBe('873,43 €');
    // 873,43 € × 19 % = 165,9517 € ⇒ 165,95 €
    expect(lines.ust_betrag).toBe('165,95 €');
    expect(result.primary).toMatchObject({ id: 'gesamt', formatted: '1.039,38 €' });
    expect(result.notice).toContain('Unverbindliche Schätzung');
  });

  it('weist ohne Umsatzsteuer keine aus', () => {
    const result = evaluateMiniApp(HANDWERKER_ANGEBOT, { stunden: 2, stundensatz: 50, ust: 'keine' });
    expect(result.ok && result.primary.formatted).toBe('100,00 €');
  });

  it('hat keine Vorbelegung der Umsatzsteuer', () => {
    const ust = HANDWERKER_ANGEBOT.fields.find((f) => f.id === 'ust');
    expect(ust?.default).toBeUndefined();
    expect(ust?.required).toBe(true);
  });
});

describe('M6 Vorlagenverzeichnis', () => {
  it.each(MINI_APP_TEMPLATES.map((t) => [t.id, t] as const))('%s ist gültig', (_id, template) => {
    expect(validateMiniAppTemplate(template)).toEqual([]);
    expect(template.notice.trim().length).toBeGreaterThan(0);
  });

  it('IDs sind eindeutig und auffindbar', () => {
    const ids = MINI_APP_TEMPLATES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(miniAppTemplateById(id)?.id).toBe(id);
    expect(miniAppTemplateById('gibt_es_nicht')).toBeUndefined();
  });
});
