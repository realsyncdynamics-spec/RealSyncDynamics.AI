import { describe, expect, it } from 'vitest';
import {
  LOCAL_CITIES,
  LOCAL_SERVICES,
  buildKeywordCombinations,
  extendCatalog,
  serviceById,
} from '../../src/lib/local-growth/catalog';
import { formatMetric, known, unknown } from '../../src/lib/local-growth/types';
import {
  DEFAULT_WEIGHTS,
  allUnknownCriteria,
  risksForService,
  scoreOpportunity,
  ScoringInputError,
  type CriterionInputs,
} from '../../src/lib/local-growth/scoring';
import {
  DEFAULT_ECONOMICS_INPUT,
  calculateEconomics,
  calculateScenarios,
  theoreticalAdValue,
  type EconomicsInput,
} from '../../src/lib/local-growth/economics';
import { comparePages, jaccard, normalizeText, shingles } from '../../src/lib/local-growth/quality';
import { DataForSeoAdapter } from '../../src/lib/local-growth/providers/dataforseo';
import { DATAFORSEO_BROWSER_STATUS } from '../../src/lib/local-growth/providers/status';

const AT = '2026-12-14T00:00:00Z';
const m = (v: number) => known(v, 'test:fixture', AT, 'measured');

function allKnown(v: number): CriterionInputs {
  return {
    demand: m(v), commercialIntent: m(v), organicOpportunity: m(v), serpQuality: m(v),
    orderValue: m(v), partnerAvailability: m(v), regionalScalability: m(v),
  };
}
const OPEN = { legal: 'freigegeben', technical: 'freigegeben' } as const;

describe('catalog', () => {
  it('hat 48 Leistungen, 42 Städte und 2.016 Kombinationen mit eindeutigen IDs', () => {
    expect(LOCAL_SERVICES).toHaveLength(48);
    expect(LOCAL_CITIES).toHaveLength(42);
    const combos = buildKeywordCombinations();
    expect(combos).toHaveLength(2016);
    expect(new Set(combos.map((c) => c.id)).size).toBe(2016);
    expect(new Set(LOCAL_SERVICES.map((s) => s.id)).size).toBe(48);
    expect(new Set(LOCAL_CITIES.map((c) => c.id)).size).toBe(42);
  });

  it('enthält die im Masterprompt genannten Orte und die Pilotregion', () => {
    for (const name of ['Neuhaus am Rennweg', 'Lauscha', 'Sonneberg', 'Erfurt', 'Coburg', 'Kassel', 'Magdeburg', 'Leipzig']) {
      expect(LOCAL_CITIES.some((c) => c.name === name)).toBe(true);
    }
    expect(LOCAL_CITIES.filter((c) => c.pilotRegion).map((c) => c.name).sort()).toEqual(
      ['Coburg', 'Erfurt', 'Ilmenau', 'Jena', 'Kassel', 'Meiningen', 'Saalfeld', 'Sonneberg', 'Suhl'],
    );
  });

  it('markiert regulierte/missbrauchsanfällige Branchen', () => {
    expect(serviceById('schaedlingsbekaempfung')?.risk).toContain('special_permit');
    expect(serviceById('geruestbau')?.risk).toContain('possibly_licensed_trade');
    expect(serviceById('gartenpflege')?.risk).toEqual([]);
  });

  it('lässt sich erweitern, lehnt doppelte IDs ab', () => {
    const ext = extendCatalog(LOCAL_SERVICES, [{ id: 'poolbau', label: 'Poolbau', risk: [] }]);
    expect(ext).toHaveLength(49);
    expect(() => extendCatalog(LOCAL_SERVICES, [{ id: 'zaunbau', label: 'x', risk: [] }])).toThrow();
  });
});

describe('types', () => {
  it('zeigt unbekannte Werte als „unbekannt“, nie als 0', () => {
    expect(formatMetric(unknown('keine Daten'))).toBe('unbekannt');
    expect(formatMetric(m(0))).toBe('0');
  });
  it('verlangt Quelle und Zeitpunkt', () => {
    expect(() => known(1, ' ', AT, 'measured')).toThrow();
    expect(() => known(1, 'x', 'kein-datum', 'measured')).toThrow();
  });
});

describe('scoring', () => {
  it('Standardgewichte summieren 100', () => {
    expect(Object.values(DEFAULT_WEIGHTS).reduce((a, b) => a + b, 0)).toBe(100);
  });

  it('volle Werte und Freigaben → 100 Punkte, Klasse A', () => {
    const r = scoreOpportunity({ criteria: allKnown(1), gates: OPEN });
    expect(r.min).toBe(100);
    expect(r.max).toBe(100);
    expect(r.cls).toBe('A');
  });

  it('unbekannte Kriterien ergeben eine Spanne statt 0 und begrenzen auf C', () => {
    const r = scoreOpportunity({ criteria: allUnknownCriteria('kein Provider'), gates: OPEN });
    expect(r.coverage).toBe(0);
    expect(r.min).toBe(0);
    expect(r.max).toBe(95);
    expect(r.unknownCriteria).toHaveLength(7);
    expect(r.reasons.some((x) => x.includes('nicht als 0 gewertet'))).toBe(true);
    expect(r.cls).toBe('INSUFFICIENT');
  });

  it('vergibt eine Klasse trotz Lücke, wenn die Lücke die Klasse nicht ändern kann', () => {
    const r = scoreOpportunity({ criteria: { ...allKnown(1), regionalScalability: unknown('fehlt') }, gates: OPEN });
    expect(r.min).toBeLessThan(r.max);
    expect(r.cls).toBe('A');
  });

  it('Lücke, die die Klasse ändern könnte → Daten unzureichend', () => {
    const r = scoreOpportunity({ criteria: { ...allKnown(0.7), demand: unknown('fehlt') }, gates: OPEN });
    expect(r.coverage).toBeGreaterThanOrEqual(0.6);
    expect(r.cls).toBe('INSUFFICIENT');
  });

  it('NaN, Infinity und Werte außerhalb 0..1 gelten als unbekannt, nicht als Zahl', () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 1.5, -0.1]) {
      const r = scoreOpportunity({ criteria: { ...allKnown(1), demand: m(bad) }, gates: OPEN });
      expect(r.unknownCriteria).toContain('demand');
      expect(Number.isFinite(r.min) && Number.isFinite(r.max)).toBe(true);
      expect(r.reasons.some((x) => x.includes('ungültiger Messwert'))).toBe(true);
    }
  });

  it('fehlende Kriterien werfen', () => {
    const { demand: _omit, ...rest } = allKnown(1);
    expect(() => scoreOpportunity({ criteria: rest as unknown as CriterionInputs, gates: OPEN })).toThrow(ScoringInputError);
  });

  it('ungültige Gewichte werfen', () => {
    for (const w of [
      { ...DEFAULT_WEIGHTS, demand: Number.NaN },
      { ...DEFAULT_WEIGHTS, demand: Number.POSITIVE_INFINITY },
      { ...DEFAULT_WEIGHTS, demand: -1 },
      Object.fromEntries(Object.keys(DEFAULT_WEIGHTS).map((k) => [k, 0])),
      (({ dataQuality: _d, ...r }) => r)(DEFAULT_WEIGHTS),
    ]) {
      expect(() => scoreOpportunity({ criteria: allKnown(1), gates: OPEN, weights: w as typeof DEFAULT_WEIGHTS })).toThrow(ScoringInputError);
    }
  });

  it('niedrige Abdeckung → „Daten unzureichend“, nicht D', () => {
    const criteria = { ...allUnknownCriteria('fehlt'), demand: m(1), organicOpportunity: m(1), serpQuality: m(1), commercialIntent: m(1) };
    // bekannt: 70 von 95 Gewicht → Abdeckung ~74 % → reicht; daher Teilmenge prüfen
    const low = { ...allUnknownCriteria('fehlt'), demand: m(1), organicOpportunity: m(1) };
    const r = scoreOpportunity({ criteria: low, gates: OPEN });
    expect(r.coverage).toBeLessThan(0.6);
    expect(r.cls).toBe('INSUFFICIENT');
    expect(scoreOpportunity({ criteria, gates: OPEN }).coverage).toBeGreaterThan(0.6);
  });

  it('fehlende rechtliche Freigabe überstimmt eine hohe Punktzahl', () => {
    const r = scoreOpportunity({ criteria: allKnown(1), gates: { legal: 'offen', technical: 'freigegeben' } });
    expect(r.scoreClass).toBe('A');
    expect(r.cls).toBe('C');
  });

  it('abgelehnte Prüfung → D', () => {
    expect(scoreOpportunity({ criteria: allKnown(1), gates: { legal: 'abgelehnt', technical: 'freigegeben' } }).cls).toBe('D');
  });

  it('erheblicher Risikofaktor aus dem Katalog → höchstens C', () => {
    const risks = risksForService(serviceById('schaedlingsbekaempfung')!);
    const r = scoreOpportunity({ criteria: allKnown(1), gates: OPEN, risks });
    expect(r.cls).toBe('C');
  });

  it('Risikohinweis allein senkt die Klasse nicht', () => {
    const risks = risksForService(serviceById('umzugsunternehmen')!);
    expect(scoreOpportunity({ criteria: allKnown(1), gates: OPEN, risks }).cls).toBe('A');
  });
});

describe('economics', () => {
  const input: EconomicsInput = {
    ...DEFAULT_ECONOMICS_INPUT,
    monthlySearchVolume: 1000,
    trafficShare: 0.1,
    conversionRate: 0.05,
    qualificationRate: 0.5,
    closeRate: 0.4,
    leadPrice: 30,
    avgOrderValue: 1500,
    commissionRate: 0.1,
    monthlyRent: 299,
    hostingPerMonth: 10,
    domainPerYear: 12,
    aiPerMonth: 4,
    maintenancePerMonth: 20,
    researchOneTime: 100,
    salesOneTime: 200,
    rampMonths: 4,
  };

  it('rechnet die Formeln aus §18', () => {
    const r = calculateEconomics(input);
    expect(r.visitors).toBeCloseTo(100);
    expect(r.inquiries).toBeCloseTo(5);
    expect(r.qualifiedLeads).toBeCloseTo(2.5);
    expect(r.wonOrders).toBeCloseTo(1);
    expect(r.leadRevenue).toBeCloseTo(75);
    expect(r.commissionRevenue).toBeCloseTo(150);
    expect(r.monthlyCosts).toBeCloseTo(35);
    expect(r.revenue).toBeCloseTo(75);
    expect(r.contribution).toBeCloseTo(40);
    expect(r.capitalRequirement).toBeCloseTo(300 + 35 * 4);
    expect(r.paybackMonths).toBeCloseTo(4 + 440 / 40);
    expect(r.costPerLead).toBeCloseTo(14);
  });

  it('Mietmodell: 299 € Miete, 35 € Kosten → 264 € Deckungsbeitrag', () => {
    expect(calculateEconomics({ ...input, model: 'rent' }).contribution).toBeCloseTo(264);
  });

  it('kein Deckungsbeitrag → keine Amortisation, 0 Leads → keine Kosten je Lead', () => {
    const r = calculateEconomics({ ...input, monthlySearchVolume: 0 });
    expect(r.paybackMonths).toBeNull();
    expect(r.costPerLead).toBeNull();
  });

  it('Szenarien sind monoton und Raten bleiben ≤ 1', () => {
    const s = calculateScenarios({ ...input, conversionRate: 0.9 });
    expect(s.pessimistisch.revenue).toBeLessThan(s.realistisch.revenue);
    expect(s.realistisch.revenue).toBeLessThanOrEqual(s.optimistisch.revenue);
    expect(s.optimistisch.inquiries).toBeLessThanOrEqual(s.optimistisch.visitors);
  });

  it('lehnt ungültige Raten ab', () => {
    expect(() => calculateEconomics({ ...input, conversionRate: 1.2 })).toThrow();
    expect(() => calculateEconomics({ ...input, leadPrice: -1 })).toThrow();
    expect(() => calculateScenarios({ ...input, conversionRate: 1.5 })).toThrow();
  });

  it('Anzeigenwert trägt den Hinweis, dass er kein Umsatz ist', () => {
    expect(theoreticalAdValue(100, 2).note).toMatch(/kein Website-Umsatz/);
  });
});

describe('quality', () => {
  it('erkennt Seiten, die sich nur im Ortsnamen unterscheiden', () => {
    const base = 'Wir räumen Wohnungen, Keller und Dachböden schnell und zuverlässig in ORT und Umgebung. Kostenlose Besichtigung vor Ort.';
    const findings = comparePages([
      { id: 'erfurt', text: base.replace('ORT', 'Erfurt'), locationTerms: ['Erfurt'] },
      { id: 'jena', text: base.replace('ORT', 'Jena'), locationTerms: ['Jena'] },
      { id: 'anders', text: 'Ratgeber zur Entsorgung von Sperrmüll: Wertstoffhöfe, Abholtermine und Kosten im Landkreis.' },
    ]);
    expect(findings[0]).toMatchObject({ a: 'erfurt', b: 'jena', risk: 'hoch' });
    expect(findings[0].similarity).toBe(1);
    expect(findings.at(-1)?.risk).toBe('niedrig');
  });

  it('Grundfunktionen', () => {
    expect(normalizeText('Hallo, Welt!')).toEqual(['hallo', 'welt']);
    expect(shingles(['a', 'b'], 4).size).toBe(1);
    expect(jaccard(new Set(), new Set())).toBe(0);
  });
});

describe('providers', () => {
  it('blockiert ohne Zugangsdaten, liefert keine Daten', async () => {
    const r = await new DataForSeoAdapter(null, null).keywordData([{ keyword: 'entrümpelung erfurt', location: { kind: 'name', name: 'Erfurt,Thuringia,Germany' }, languageCode: 'de' }]);
    expect(r.status).toBe('blocked_missing_credentials');
    expect('data' in r).toBe(false);
  });

  it('blockiert ohne Budget', async () => {
    const r = await new DataForSeoAdapter({ login: 'x', password: 'y' }, null).serp({ keyword: 'k', location: { kind: 'name', name: 'l' }, languageCode: 'de', device: 'mobile' });
    expect(r.status).toBe('blocked_missing_budget');
  });

  it('Browserstatus nennt fehlende Zugangsdaten, keine Werte', () => {
    expect(DATAFORSEO_BROWSER_STATUS.missing).toEqual(['DATAFORSEO_LOGIN', 'DATAFORSEO_PASSWORD']);
  });
});
