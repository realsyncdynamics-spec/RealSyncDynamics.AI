// SYNC Local Growth Engine — Opportunity Scoring (0–100, konfigurierbar).
//
// Regel für unbekannte Daten (verbindlich):
//   * Ein unbekanntes Kriterium wird NICHT als 0 gewertet. Stattdessen wird eine
//     Spanne berechnet: `min` (unbekannt = schlechtester Fall) und `max`
//     (unbekannt = bester Fall). Die UI zeigt die Spanne, nie eine Scheingenauigkeit.
//   * Die Klasse richtet sich nach `min` (konservativ).
//   * Das Kriterium „Datenqualität“ wird nicht eingegeben, sondern aus dem Anteil
//     bekannter Gewichte berechnet (Abdeckung).
//   * Abdeckung < 60 % → höchstens Klasse C („nur nach vertiefter Analyse“).
//
// Gates: Fehlt die rechtliche oder technische Freigabe oder liegt ein
// erheblicher Risikofaktor vor, ist höchstens Klasse C möglich — eine hohe
// Punktzahl überstimmt das nie.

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

export const CLASS_LABELS: Record<OpportunityClass, string> = {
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
  cls: OpportunityClass;
  /** Klasse allein nach Punktzahl, vor Gates/Risiken (für Transparenz). */
  scoreClass: OpportunityClass;
  reasons: string[];
}

const THRESHOLDS: ReadonlyArray<[OpportunityClass, number]> = [['A', 75], ['B', 60], ['C', 40]];
export const MIN_COVERAGE_FOR_AB = 0.6;

function classFor(points: number): OpportunityClass {
  for (const [cls, t] of THRESHOLDS) if (points >= t) return cls;
  return 'D';
}

function capAtC(cls: OpportunityClass): OpportunityClass {
  return cls === 'A' || cls === 'B' ? 'C' : cls;
}

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

export function scoreOpportunity(input: ScoringInput): ScoringResult {
  const weights = input.weights ?? DEFAULT_WEIGHTS;
  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  if (total <= 0) throw new Error('Gewichtung muss positiv sein.');

  const reasons: string[] = [];
  const unknownCriteria: CriterionId[] = [];
  let knownPoints = 0;
  let unknownWeight = 0;
  let knownWeight = 0;

  for (const [id, metric] of Object.entries(input.criteria) as [Exclude<CriterionId, 'dataQuality'>, Metric<number>][]) {
    const w = weights[id];
    if (isKnown(metric)) {
      const v = clamp01(metric.value);
      knownPoints += v * w;
      knownWeight += w;
      reasons.push(`${CRITERION_LABELS[id]}: ${(v * w).toFixed(1)} von ${w} (Quelle ${metric.source}, ${metric.quality}).`);
    } else {
      unknownWeight += w;
      unknownCriteria.push(id);
      reasons.push(`${CRITERION_LABELS[id]}: unbekannt (${metric.reason}) — nicht als 0 gewertet.`);
    }
  }

  const criteriaWeight = knownWeight + unknownWeight;
  const coverage = criteriaWeight > 0 ? knownWeight / criteriaWeight : 0;
  const dqPoints = coverage * weights.dataQuality;
  reasons.push(`${CRITERION_LABELS.dataQuality}: ${dqPoints.toFixed(1)} von ${weights.dataQuality} (Abdeckung ${Math.round(coverage * 100)} %).`);

  const scale = 100 / total;
  const min = round1((knownPoints + dqPoints) * scale);
  const max = round1((knownPoints + unknownWeight + dqPoints) * scale);

  const scoreClass = classFor(min);
  let cls = scoreClass;

  if (coverage < MIN_COVERAGE_FOR_AB && (cls === 'A' || cls === 'B')) {
    cls = capAtC(cls);
    reasons.push(`Abdeckung unter ${MIN_COVERAGE_FOR_AB * 100} % — höchstens Klasse C.`);
  }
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
