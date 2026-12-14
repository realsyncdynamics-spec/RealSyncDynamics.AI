/**
 * MA-03: weitere Mini-App-Vorlagen (siteos-core).
 *
 *   T1  Materialrechner: Verschnitt, Aufrunden auf ganze Gebinde, Kosten
 *   T2  Materialrechner: Gebindeinhalt 0 wird abgelehnt (kein Ergebnis)
 *   T3  Stundensatz-Rechner: Mindeststundensatz aus Gewinn, Fixkosten, Stunden
 *   T4  Stundensatz-Rechner: Bereichsgrenzen (Tage, Stunden, Anteil)
 *   T5  Verzeichnis: drei Vorlagen, alle gültig, Hinweis „Rechenhilfe" bzw. „Schätzung"
 */
import { describe, expect, it } from 'vitest';
import {
  MATERIALBEDARF,
  MINI_APP_TEMPLATES,
  STUNDENSATZ,
  evaluateMiniApp,
  validateMiniAppTemplate,
} from '../../packages/siteos-core/src/index';

function lines(result: ReturnType<typeof evaluateMiniApp>): Record<string, string> {
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return Object.fromEntries([result.primary, ...result.lines].map((l) => [l.id, l.formatted]));
}

describe('T1/T2 Materialrechner', () => {
  it('rechnet Verschnitt und rundet auf ganze Gebinde auf', () => {
    // 42,5 m² × 0,15 = 6,375 (Anzeige 6,38); +10 % = 7,0125 (Anzeige 7,01, ohne
    // Zwischenrundung); Gebinde 2,5 ⇒ 7,5 ⇒ 3 Stück × 39,90 €
    const out = lines(evaluateMiniApp(MATERIALBEDARF, { flaeche: '42,5', verbrauch: '0,15', gebinde: '2,5', preis_gebinde: '39,90' }));
    expect(out).toMatchObject({ grundbedarf: '6,38', bedarf: '7,01', anzahl: '3 Stück', kosten: '119,70 €' });
  });

  it('braucht bei genau passender Menge kein zusätzliches Gebinde', () => {
    const out = lines(evaluateMiniApp(MATERIALBEDARF, { flaeche: 10, verbrauch: 1, verschnitt: 0, gebinde: 5 }));
    expect(out.anzahl).toBe('2 Stück');
    expect(out.kosten).toBe('0,00 €');
  });

  it('rundet vor dem Aufrunden auf Gebinde nicht ab (Bedarf knapp über einem Vielfachen)', () => {
    // 10,01 m² × 0,1 = 1,001 ⇒ zwei Gebinde à 1, nicht eins.
    const out = lines(evaluateMiniApp(MATERIALBEDARF, { flaeche: '10,01', verbrauch: '0,1', verschnitt: 0, gebinde: 1, preis_gebinde: 20 }));
    expect(out.anzahl).toBe('2 Stück');
    expect(out.kosten).toBe('40,00 €');
  });

  it('kleine Mengen ergeben mindestens ein Gebinde', () => {
    const out = lines(evaluateMiniApp(MATERIALBEDARF, { flaeche: '0,01', verbrauch: '0,01', verschnitt: 0, gebinde: 5 }));
    expect(out.anzahl).toBe('1 Stück');
  });

  it('lehnt Gebindeinhalt 0 ab', () => {
    const result = evaluateMiniApp(MATERIALBEDARF, { flaeche: 1, verbrauch: 1, gebinde: 0 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]).toMatchObject({ at: 'gebinde', code: 'out_of_range' });
  });
});

describe('T3/T4 Stundensatz-Rechner', () => {
  it('berechnet den Mindeststundensatz', () => {
    // 60.000 € / (220 × 8 × 70 % = 1.232 Std.) = 48,701… ⇒ 48,70 €
    const out = lines(evaluateMiniApp(STUNDENSATZ, { gewinn: 40000, fixkosten: 20000, arbeitstage: 220, stunden_tag: 8 }));
    expect(out).toMatchObject({ jahresbedarf: '60.000,00 €', stunden_jahr: '1.760 Std.', abrechenbar: '1.232 Std.', satz: '48,70 €' });
  });

  it('prüft Bereichsgrenzen', () => {
    const result = evaluateMiniApp(STUNDENSATZ, { gewinn: 1, arbeitstage: 400, stunden_tag: 25, produktiv: 0 });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.map((e) => e.at).sort()).toEqual(['arbeitstage', 'produktiv', 'stunden_tag']);
    }
  });

  it('nennt in der Beschreibung, dass Steuern nicht eingerechnet sind', () => {
    expect(STUNDENSATZ.summary).toContain('Steuern und Sozialabgaben sind nicht eingerechnet');
  });
});

describe('T5 Verzeichnis', () => {
  it('enthält drei gültige Vorlagen', () => {
    expect(MINI_APP_TEMPLATES.map((t) => t.id)).toEqual(['handwerker_angebot', 'materialbedarf', 'stundensatz']);
    for (const t of MINI_APP_TEMPLATES) {
      expect(validateMiniAppTemplate(t)).toEqual([]);
      expect(t.notice).toMatch(/Rechenhilfe|Schätzung/);
    }
  });
});
