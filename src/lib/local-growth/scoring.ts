// SYNC Local Growth Engine — Opportunity Scoring (0–100, konfigurierbar).
//
// Regel für unbekannte Daten (verbindlich):
//   * Ein unbekanntes Kriterium wird NICHT als 0 gewertet. Stattdessen wird eine
//     Spanne berechnet: `min` (unbekannt = schlechtester Fall) und `max`
//     (unbekannt = bester Fall). Die UI zeigt die Spanne, nie eine Scheingenauigkeit.
//   * Ungültige Messwerte (NaN, ±Infinity, außerhalb 0..1) gelten als unbekannt.
//   * Das Kriterium „Datenqualität“ wird nicht eingegeben, sondern aus dem Anteil
//     bekannter Gewichte berechnet (Abdeckung).
//   * Eine Klasse A–D wird nur vergeben, wenn die unbekannten Kriterien sie nicht
//     mehr ändern können (Klasse aus `min` = Klasse aus `max`) und die Abdeckung
//     mindestens 60 % beträgt. Sonst lautet das Ergebnis „Daten unzureichend“
//     (`INSUFFICIENT`) — ausdrücklich NICHT D/„ungeeignet“.
//
// Gates: Fehlt die rechtliche oder technische Freigabe oder liegt ein
// erheblicher Risikofaktor vor, ist höchstens Klasse C möglich — eine hohe
// Punktzahl überstimmt das nie. Eine abgelehnte Prüfung ergibt immer D.
//
// Eingaben werden zur Laufzeit geprüft (Gewichte endlich, ≥ 0, vollständig,
// Summe > 0; alle Kriterien vorhanden). Verstöße werfen `ScoringInputError`.

import type { LocalService, ServiceRiskFlag } from './catalog';
import { isKnown, type Metric } from './types';

export type CriterionId =
  | 'demand'
  | 'commercialIntent'
  | 'organicOpportunity'
  | 'serpQuality'
  | 'orderValue'
  | 'partnerAvailability'
  | 'regionalScalability'
  | 'dataQuality';

export type ScoringWeights = Record<CriterionId, number>;

export const DEFAULT_WEIGHTS: ScoringWeights = {
  demand: 20,
  commercialIntent: 15,
  organicOpportunity: 20,
  serpQuality: 15,
  orderValue: 10,
  partnerAvailability: 10,
  regionalScalability: 5,
  dataQuality: 5,
};

export const CRITERION_LABELS: Record<CriterionId, string> = {
  demand: 'Suchnachfrage',
  commercialIntent: 'Kommerzielle Suchintention und CPC',
  organicOpportunity: 'Organische Wettbewerbschancen',
  serpQuality: 'Qualität der bestehenden Suchergebnisse',
  orderValue: 'Wirtschaftlicher Auftragswert',
  partnerAvailability: 'Verfügbarkeit geeigneter Partnerbetriebe',
  regionalScalability: 'Regionale Skalierbarkeit',
  dataQuality: 'Datenqualität',
};

/** Normierte Teilwerte 0..1 je Kriterium (außer dataQuality, das berechnet wird). */
export type CriterionInputs = Record<Exclude<CriterionId, 'dataQuality'>, Metric<number>>;

export type RiskFactorId =
  | 'consumer_protection'
  | 'licensed_activity'
  | 'insufficient_data'
  | 'seasonality'
  | 'strong_incumbents'
  | 'missing_partners'
  | 'high_operating_costs'
  | 'low_regional_relevance'
  | 'search_engine_risk';

export interface RiskFactor {
  id: RiskFactorId;
  severity: 'hinweis' | 'erheblich';
  note: string;
}

export type GateState = 'freigegeben' | 'offen' | 'abgelehnt';

export interface ScoringInput {
  criteria: CriterionInputs;
  risks?: readonly RiskFactor[];
  gates: { legal: GateState; technical: GateState };
  weights?: ScoringWeights;
}

export type OpportunityClass = 'A' | 'B' | 'C' | 'D';
/** Ergebnis ohne belastbare Klasse: unbekannte Daten könnten die Klasse noch ändern. */
export type ScoringOutcome = OpportunityClass | 'INSUFFICIENT';

export class ScoringInputError extends Error {}

export const CRITERION_IDS: readonly Exclude<CriterionId, 'dataQuality'>[] = [
  'demand', 'commercialIntent', 'organicOpportunity', 'serpQuality', 'orderValue', 'partnerAvailability', 'regionalScalability',
];
const WEIGHT_IDS: readonly CriterionId[] = [...CRITERION_IDS, 'dataQuality'];

export const CLASS_LABELS: Record<ScoringOutcome, string> = {
  INSUFFICIENT: 'Daten unzureichend',
  A: 'Besonders interessanter Pilotkandidat',
  B: 'Geeigneter Entwicklungskandidat',
  C: 'Nur nach vertiefter Analyse',
  D: 'Derzeit nicht priorisieren',
};

export interface ScoringResult {
  min: number;
  max: number;
  /** Anteil der bekannten Gewichte (ohne dataQuality), 0..1. */
  coverage: number;
  unknownCriteria: CriterionId[];
  cls: ScoringOutcome;
  /** Ergebnis allein nach Punktzahl und Datenlage, vor Gates/Risiken (für Transparenz). */
  scoreClass: ScoringOutcome;
  reasons: string[];
}

const THRESHOLDS: ReadonlyArray<[OpportunityClass, number]> = [['A', 75], ['B', 60], ['C', 40]];
export const MIN_COVERAGE_FOR_AB = 0.6;

function classFor(points: number): OpportunityClass {
  for (const [cls, t] of THRESHOLDS) if (points >= t) return cls;
  return 'D';
}

function capAtC(cls: ScoringOutcome): ScoringOutcome {
  return cls === 'A' || cls === 'B' ? 'C' : cls;
}

function validateWeights(weights: ScoringWeights): number {
  let total = 0;
  for (const id of WEIGHT_IDS) {
    const w = (weights as Partial<ScoringWeights>)[id];
    if (typeof w !== 'number' || !Number.isFinite(w) || w < 0) {
      throw new ScoringInputError(`Gewicht „${id}“ muss eine endliche Zahl ≥ 0 sein.`);
    }
    total += w;
  }
  if (!(total > 0)) throw new ScoringInputError('Summe der Gewichte muss größer als 0 sein.');
  return total;
}

/** Normierter Messwert ist nur gültig, wenn endlich und in 0..1. */
function validValue(metric: Metric<number>): { ok: true; value: number } | { ok: false; reason: string } {
  if (!isKnown(metric)) return { ok: false, reason: metric.reason };
  const v = metric.value;
  if (typeof v !== 'number' || !Number.isFinite(v)) return { ok: false, reason: 'ungültiger Messwert (nicht endlich)' };
  if (v < 0 || v > 1) return { ok: false, reason: `ungültiger Messwert (${v} außerhalb 0..1)` };
  return { ok: true, value: v };
}

export function scoreOpportunity(input: ScoringInput): ScoringResult {
  const weights = input.weights ?? DEFAULT_WEIGHTS;
  const total = validateWeights(weights);
  const criteria = input.criteria as Partial<CriterionInputs>;
  const missing = CRITERION_IDS.filter((id) => !criteria[id] || typeof criteria[id] !== 'object');
  if (missing.length) throw new ScoringInputError(`Kriterien fehlen: ${missing.join(', ')}.`);

  const reasons: string[] = [];
  const unknownCriteria: CriterionId[] = [];
  let knownPoints = 0;
  let unknownWeight = 0;
  let knownWeight = 0;

  for (const id of CRITERION_IDS) {
    const metric = criteria[id]!;
    const w = weights[id];
    const v = validValue(metric);
    if (v.ok && isKnown(metric)) {
      knownPoints += v.value * w;
      knownWeight += w;
      reasons.push(`${CRITERION_LABELS[id]}: ${(v.value * w).toFixed(1)} von ${w} (Quelle ${metric.source}, ${metric.quality}).`);
    } else {
      unknownWeight += w;
      unknownCriteria.push(id);
      reasons.push(`${CRITERION_LABELS[id]}: unbekannt (${v.ok ? '' : v.reason}) — nicht als 0 gewertet.`);
    }
  }

  const criteriaWeight = knownWeight + unknownWeight;
  const coverage = criteriaWeight > 0 ? knownWeight / criteriaWeight : 0;
  const dqPoints = coverage * weights.dataQuality;
  reasons.push(`${CRITERION_LABELS.dataQuality}: ${dqPoints.toFixed(1)} von ${weights.dataQuality} (Abdeckung ${Math.round(coverage * 100)} %).`);

  const scale = 100 / total;
  const min = round1((knownPoints + dqPoints) * scale);
  const max = round1((knownPoints + unknownWeight + dqPoints) * scale);

  let scoreClass: ScoringOutcome = classFor(min);
  if (unknownCriteria.length > 0 && (coverage < MIN_COVERAGE_FOR_AB || classFor(min) !== classFor(max))) {
    scoreClass = 'INSUFFICIENT';
    reasons.push(
      coverage < MIN_COVERAGE_FOR_AB
        ? `Abdeckung unter ${MIN_COVERAGE_FOR_AB * 100} % — Daten unzureichend, keine Klasse.`
        : `Unbekannte Kriterien könnten die Klasse noch ändern (${classFor(min)}–${classFor(max)}) — Daten unzureichend.`,
    );
  }
  let cls: ScoringOutcome = scoreClass;

  if (input.gates.legal === 'abgelehnt' || input.gates.technical === 'abgelehnt') {
    cls = 'D';
    reasons.push('Rechtliche oder technische Prüfung abgelehnt — Klasse D.');
  } else {
    if (input.gates.legal !== 'freigegeben') {
      cls = capAtC(cls);
      reasons.push('Rechtliche Freigabe fehlt — höchstens Klasse C.');
    }
    if (input.gates.technical !== 'freigegeben') {
      cls = capAtC(cls);
      reasons.push('Technische Freigabe fehlt — höchstens Klasse C.');
    }
  }
  for (const r of input.risks ?? []) {
    if (r.severity === 'erheblich') {
      cls = capAtC(cls);
      reasons.push(`Erheblicher Risikofaktor (${r.id}): ${r.note} — höchstens Klasse C.`);
    } else {
      reasons.push(`Risikohinweis (${r.id}): ${r.note}`);
    }
  }

  return { min, max, coverage, unknownCriteria, cls, scoreClass, reasons };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

const FLAG_TO_RISK: Record<ServiceRiskFlag, RiskFactor> = {
  possibly_licensed_trade: { id: 'licensed_activity', severity: 'erheblich', note: 'Möglicherweise zulassungs-/meisterpflichtige Tätigkeit — Partnerqualifikation prüfen.' },
  special_permit: { id: 'licensed_activity', severity: 'erheblich', note: 'Sachkunde- oder Genehmigungsanforderungen möglich — prüfen.' },
  consumer_protection: { id: 'consumer_protection', severity: 'erheblich', note: 'Erhöhter Verbraucherschutzbezug — Vermittlungsaussagen und Preisangaben prüfen.' },
  abuse_prone: { id: 'consumer_protection', severity: 'hinweis', note: 'Branche mit bekannt vielen unseriösen Angeboten — Partnerprüfung verschärfen.' },
};

/** Risikofaktoren aus den Katalog-Flags einer Leistung ableiten. */
export function risksForService(service: LocalService): RiskFactor[] {
  return service.risk.map((f) => FLAG_TO_RISK[f]);
}

/** Ohne Provider-Daten: alle Kriterien unbekannt (Ausgangszustand des MVP). */
export function allUnknownCriteria(reason: string): CriterionInputs {
  const u = { state: 'unknown' as const, reason };
  return {
    demand: u,
    commercialIntent: u,
    organicOpportunity: u,
    serpQuality: u,
    orderValue: u,
    partnerAvailability: u,
    regionalScalability: u,
  };
}
