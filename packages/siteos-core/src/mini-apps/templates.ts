// Mini-App-Vorlagen (MA-02) — Vorlagenverzeichnis.
//
// Vorlagen sind Daten, kein Code. Jede Vorlage hier wird in den Tests
// gegen `validateMiniAppTemplate` geprüft und mit festen Beispielwerten
// nachgerechnet. Beträge in Vorlagen sind Angaben des Betriebs bzw. des
// Besuchers — keine Tarife der Plattform (Preise nur aus `shared/pricing.ts`).

import type { MiniAppTemplate } from './types.ts';

/** Fester Hinweis für Kalkulationsvorlagen. */
export const MINI_APP_ESTIMATE_NOTICE =
  'Unverbindliche Schätzung auf Basis Ihrer Angaben. Kein verbindliches Angebot; maßgeblich ist das Angebot des Betriebs.';

/**
 * Angebotsrechner für Handwerksbetriebe: Arbeitszeit, Material, Anfahrt und
 * Zuschlag ergeben einen Richtpreis. Die Umsatzsteuer wählt der Betrieb
 * bewusst aus (keine Vorbelegung), damit Kleinunternehmer nicht versehentlich
 * Umsatzsteuer ausweisen.
 */
export const HANDWERKER_ANGEBOT: MiniAppTemplate = {
  id: 'handwerker_angebot',
  version: 1,
  name: 'Angebotsrechner Handwerk',
  summary: 'Berechnet aus Arbeitsstunden, Materialkosten, Anfahrt und Zuschlag einen Richtpreis für ein Kundenangebot.',
  audience: 'Handwerksbetriebe',
  fields: [
    { id: 'stunden', label: 'Arbeitsstunden', kind: 'number', unit: 'Std.', required: true, max: 10_000 },
    { id: 'stundensatz', label: 'Stundensatz', kind: 'currency', unit: '€/Std.', required: true, max: 10_000 },
    { id: 'material', label: 'Materialkosten', kind: 'currency', unit: '€', required: false, default: 0, max: 10_000_000 },
    { id: 'km', label: 'Anfahrt (Kilometer gesamt)', kind: 'number', unit: 'km', required: false, default: 0, max: 100_000 },
    { id: 'km_satz', label: 'Kosten je Kilometer', kind: 'currency', unit: '€/km', required: false, default: 0, max: 100 },
    { id: 'zuschlag', label: 'Zuschlag (Wagnis und Gewinn)', kind: 'percent', unit: '%', required: false, default: 0, max: 500 },
    {
      id: 'ust',
      label: 'Umsatzsteuer',
      kind: 'select',
      required: true,
      options: [
        { value: 'keine', label: 'Keine Umsatzsteuer (z. B. Kleinunternehmer, § 19 UStG)', amount: 0 },
        { value: 'ermaessigt', label: '7 %', amount: 7 },
        { value: 'regel', label: '19 %', amount: 19 },
      ],
    },
  ],
  steps: [
    { id: 'arbeit', label: 'Arbeitskosten', format: 'currency', expr: { op: 'mul', args: [{ field: 'stunden' }, { field: 'stundensatz' }] } },
    { id: 'anfahrt', label: 'Anfahrt', format: 'currency', expr: { op: 'mul', args: [{ field: 'km' }, { field: 'km_satz' }] } },
    {
      id: 'zwischensumme',
      label: 'Zwischensumme',
      format: 'currency',
      expr: { op: 'add', args: [{ ref: 'arbeit' }, { field: 'material' }, { ref: 'anfahrt' }] },
    },
    { id: 'zuschlag_betrag', label: 'Zuschlag', format: 'currency', expr: { op: 'percent', args: [{ ref: 'zwischensumme' }, { field: 'zuschlag' }] } },
    { id: 'netto', label: 'Summe ohne Umsatzsteuer', format: 'currency', expr: { op: 'add', args: [{ ref: 'zwischensumme' }, { ref: 'zuschlag_betrag' }] } },
    { id: 'ust_betrag', label: 'Umsatzsteuer', format: 'currency', expr: { op: 'percent', args: [{ ref: 'netto' }, { field: 'ust' }] } },
    { id: 'gesamt', label: 'Richtpreis gesamt', format: 'currency', expr: { op: 'add', args: [{ ref: 'netto' }, { ref: 'ust_betrag' }] } },
  ],
  result: {
    primary: 'gesamt',
    lines: ['arbeit', 'anfahrt', 'zuschlag_betrag', 'netto', 'ust_betrag'],
  },
  notice: MINI_APP_ESTIMATE_NOTICE,
};

/** Fester Hinweis für Rechenhilfen ohne Angebotsbezug. */
export const MINI_APP_TOOL_NOTICE =
  'Rechenhilfe auf Basis Ihrer Angaben. Ergebnis ohne Gewähr; ersetzt keine Fach-, Steuer- oder Unternehmensberatung.';

/**
 * Materialbedarf: Fläche × Verbrauch je m² plus Verschnitt, aufgerundet auf
 * ganze Gebinde. Für Farbe, Fliesenkleber, Estrich, Dämmung usw.
 */
export const MATERIALBEDARF: MiniAppTemplate = {
  id: 'materialbedarf',
  version: 1,
  name: 'Materialrechner',
  summary: 'Berechnet aus Fläche, Verbrauch je m² und Verschnitt, wie viele Gebinde benötigt werden und was sie kosten.',
  audience: 'Handwerksbetriebe und ihre Kunden',
  fields: [
    { id: 'flaeche', label: 'Fläche', kind: 'number', unit: 'm²', required: true, min: 0.01, max: 1_000_000 },
    { id: 'verbrauch', label: 'Verbrauch je m²', kind: 'number', unit: 'je m²', required: true, min: 0.01, max: 10_000 },
    { id: 'verschnitt', label: 'Verschnitt / Reserve', kind: 'percent', unit: '%', required: false, default: 10, max: 100 },
    { id: 'gebinde', label: 'Inhalt je Gebinde', kind: 'number', unit: 'je Gebinde', required: true, min: 0.01, max: 100_000 },
    { id: 'preis_gebinde', label: 'Preis je Gebinde', kind: 'currency', unit: '€', required: false, default: 0, max: 1_000_000 },
  ],
  steps: [
    { id: 'grundbedarf', label: 'Bedarf ohne Verschnitt', format: 'number', expr: { op: 'mul', args: [{ field: 'flaeche' }, { field: 'verbrauch' }] } },
    {
      id: 'bedarf',
      label: 'Bedarf mit Verschnitt',
      format: 'number',
      expr: { op: 'add', args: [{ ref: 'grundbedarf' }, { op: 'percent', args: [{ ref: 'grundbedarf' }, { field: 'verschnitt' }] }] },
    },
    { id: 'gebinde_menge', label: 'Menge in ganzen Gebinden', format: 'number', expr: { op: 'ceilTo', args: [{ ref: 'bedarf' }, { field: 'gebinde' }] } },
    { id: 'anzahl', label: 'Benötigte Gebinde', format: 'number', unit: 'Stück', expr: { op: 'div', args: [{ ref: 'gebinde_menge' }, { field: 'gebinde' }] } },
    { id: 'kosten', label: 'Materialkosten', format: 'currency', expr: { op: 'mul', args: [{ ref: 'anzahl' }, { field: 'preis_gebinde' }] } },
  ],
  result: { primary: 'anzahl', lines: ['grundbedarf', 'bedarf', 'kosten'] },
  notice: MINI_APP_TOOL_NOTICE,
};

/**
 * Stundensatz: Welcher Satz deckt Wunschgewinn und Fixkosten bei den
 * tatsächlich abrechenbaren Stunden? Steuern und Sozialabgaben rechnet die
 * Vorlage bewusst nicht ein (siehe Beschreibung).
 */
export const STUNDENSATZ: MiniAppTemplate = {
  id: 'stundensatz',
  version: 1,
  name: 'Stundensatz-Rechner',
  summary:
    'Berechnet den Mindeststundensatz aus Wunschgewinn, Fixkosten und abrechenbaren Stunden. Steuern und Sozialabgaben sind nicht eingerechnet.',
  audience: 'Selbstständige und kleine Betriebe',
  fields: [
    { id: 'gewinn', label: 'Wunschgewinn pro Jahr', kind: 'currency', unit: '€', required: true, max: 100_000_000 },
    { id: 'fixkosten', label: 'Fixkosten pro Jahr', kind: 'currency', unit: '€', required: false, default: 0, max: 100_000_000 },
    { id: 'arbeitstage', label: 'Arbeitstage pro Jahr', kind: 'number', unit: 'Tage', required: true, min: 1, max: 366 },
    { id: 'stunden_tag', label: 'Arbeitsstunden pro Tag', kind: 'number', unit: 'Std.', required: true, min: 0.5, max: 24 },
    { id: 'produktiv', label: 'Anteil abrechenbarer Stunden', kind: 'percent', unit: '%', required: false, default: 70, min: 1, max: 100 },
  ],
  steps: [
    { id: 'jahresbedarf', label: 'Zu deckender Betrag pro Jahr', format: 'currency', expr: { op: 'add', args: [{ field: 'gewinn' }, { field: 'fixkosten' }] } },
    { id: 'stunden_jahr', label: 'Arbeitsstunden pro Jahr', format: 'number', unit: 'Std.', expr: { op: 'mul', args: [{ field: 'arbeitstage' }, { field: 'stunden_tag' }] } },
    {
      id: 'abrechenbar',
      label: 'Abrechenbare Stunden pro Jahr',
      format: 'number',
      unit: 'Std.',
      expr: { op: 'percent', args: [{ ref: 'stunden_jahr' }, { field: 'produktiv' }] },
    },
    { id: 'satz', label: 'Mindeststundensatz', format: 'currency', expr: { op: 'div', args: [{ ref: 'jahresbedarf' }, { ref: 'abrechenbar' }] } },
  ],
  result: { primary: 'satz', lines: ['jahresbedarf', 'stunden_jahr', 'abrechenbar'] },
  notice: MINI_APP_TOOL_NOTICE,
};

/** Alle freigegebenen Vorlagen, Reihenfolge = Anzeige im Editor. */
export const MINI_APP_TEMPLATES: readonly MiniAppTemplate[] = Object.freeze([HANDWERKER_ANGEBOT, MATERIALBEDARF, STUNDENSATZ]);

export function miniAppTemplateById(id: string): MiniAppTemplate | undefined {
  return MINI_APP_TEMPLATES.find((t) => t.id === id);
}
