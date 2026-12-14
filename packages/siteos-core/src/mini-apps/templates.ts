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

/** Alle freigegebenen Vorlagen, Reihenfolge = Anzeige im Editor. */
export const MINI_APP_TEMPLATES: readonly MiniAppTemplate[] = Object.freeze([HANDWERKER_ANGEBOT]);

export function miniAppTemplateById(id: string): MiniAppTemplate | undefined {
  return MINI_APP_TEMPLATES.find((t) => t.id === id);
}
