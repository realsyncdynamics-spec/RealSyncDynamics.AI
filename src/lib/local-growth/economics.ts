// SYNC Local Growth Engine — Wirtschaftlichkeitsrechner (Masterprompt §18).
//
// ALLE Eingaben sind Annahmen des Nutzers, keine Messwerte. Das Ergebnis ist
// ein Rechenmodell, keine Umsatzprognose.
//
// Formeln (wörtlich §18):
//   Organische Besucher   = Suchvolumen × erreichbarer Traffic-Anteil
//   Anfragen              = Besucher × Conversion Rate
//   Qualifizierte Leads   = Anfragen × Qualifizierungsquote
//   Gewonnene Aufträge    = qualifizierte Leads × Abschlussquote
//   Lead-Umsatz           = qualifizierte Leads × Lead-Preis
//   Provisionsumsatz      = gewonnene Aufträge × Ø Auftragswert × Provisionssatz
//   Deckungsbeitrag       = Umsatz − zurechenbare Kosten
//
// Suchvolumen × CPC ist nur ein theoretischer Anzeigenwert und KEIN Website-
// Umsatz und KEIN Mietwert (siehe THEORETICAL_AD_VALUE_NOTE).

export type RevenueModel = 'pay_per_lead' | 'commission' | 'rent';

export const REVENUE_MODEL_LABELS: Record<RevenueModel, string> = {
  pay_per_lead: 'Lead-Verkauf (Pay per Lead)',
  commission: 'Umsatzbeteiligung (Provision)',
  rent: 'Vermietung (Rank and Rent)',
};

export interface EconomicsInput {
  model: RevenueModel;
  /** Monatliches Suchvolumen (Summe der Ziel-Keywords). */
  monthlySearchVolume: number;
  /** Erreichbarer organischer Traffic-Anteil, 0..1. */
  trafficShare: number;
  /** Website-Conversion-Rate (Besucher → Anfrage), 0..1. */
  conversionRate: number;
  /** Anteil qualifizierter Leads, 0..1. */
  qualificationRate: number;
  /** Abschlussquote Lead → Auftrag, 0..1. */
  closeRate: number;
  /** € je qualifiziertem Lead. */
  leadPrice: number;
  /** Ø Auftragswert in €. */
  avgOrderValue: number;
  /** Provisionssatz, 0..1. */
  commissionRate: number;
  /** Monatsmiete in € (Modell rent; volle Auslastung angenommen). */
  monthlyRent: number;
  /** Laufende Kosten je Monat in €. */
  hostingPerMonth: number;
  domainPerYear: number;
  aiPerMonth: number;
  maintenancePerMonth: number;
  /** Einmalige Kosten in €. */
  researchOneTime: number;
  salesOneTime: number;
  /** Monate ohne nennenswerten Traffic bis zur Sichtbarkeit (Annahme). */
  rampMonths: number;
}

export interface EconomicsResult {
  visitors: number;
  inquiries: number;
  qualifiedLeads: number;
  wonOrders: number;
  leadRevenue: number;
  commissionRevenue: number;
  rentRevenue: number;
  /** Umsatz des gewählten Modells je Monat. */
  revenue: number;
  monthlyCosts: number;
  oneTimeCosts: number;
  /** Deckungsbeitrag je Monat (nach Anlaufphase). */
  contribution: number;
  /** Monatsumsatz, ab dem die laufenden Kosten gedeckt sind. */
  breakEvenRevenue: number;
  /** Kapitalbedarf = Einmalkosten + laufende Kosten der Anlaufphase. */
  capitalRequirement: number;
  /** Amortisation in Monaten ab Start; null = keine Amortisation (Deckungsbeitrag ≤ 0). */
  paybackMonths: number | null;
  /** Kosten je qualifiziertem Lead; null bei 0 Leads. */
  costPerLead: number | null;
  /** Kosten je gewonnenem Auftrag; null bei 0 Aufträgen. */
  costPerOrder: number | null;
}

export const THEORETICAL_AD_VALUE_NOTE =
  'Suchvolumen × CPC ist ein theoretischer Anzeigenwert. Er ist kein Website-Umsatz, kein Mietwert und kein Lead-Preis.';

export const ECONOMICS_DISCLAIMER =
  'Alle Eingaben sind Annahmen. Rechenmodell, keine Umsatzprognose. Vor Steuern und ohne nicht erfasste Unternehmens-, Personal- und Vertriebskosten. Bei Vermietung wird volle Auslastung angenommen.';

function rate(n: number, name: string): number {
  if (!Number.isFinite(n) || n < 0 || n > 1) throw new Error(`${name} muss zwischen 0 % und 100 % liegen.`);
  return n;
}

function amount(n: number, name: string): number {
  if (!Number.isFinite(n) || n < 0) throw new Error(`${name} darf nicht negativ sein.`);
  return n;
}

export function validateEconomicsInput(i: EconomicsInput): void {
  rate(i.trafficShare, 'Traffic-Anteil');
  rate(i.conversionRate, 'Conversion Rate');
  rate(i.qualificationRate, 'Qualifizierungsquote');
  rate(i.closeRate, 'Abschlussquote');
  rate(i.commissionRate, 'Provisionssatz');
  for (const [k, v] of Object.entries({
    Suchvolumen: i.monthlySearchVolume, 'Lead-Preis': i.leadPrice, Auftragswert: i.avgOrderValue,
    Miete: i.monthlyRent, Hosting: i.hostingPerMonth, Domain: i.domainPerYear, 'KI-Kosten': i.aiPerMonth,
    Wartung: i.maintenancePerMonth, Recherche: i.researchOneTime, Vertrieb: i.salesOneTime, Anlaufphase: i.rampMonths,
  })) amount(v, k);
}

export function calculateEconomics(i: EconomicsInput): EconomicsResult {
  validateEconomicsInput(i);
  const visitors = i.monthlySearchVolume * i.trafficShare;
  const inquiries = visitors * i.conversionRate;
  const qualifiedLeads = inquiries * i.qualificationRate;
  const wonOrders = qualifiedLeads * i.closeRate;
  const leadRevenue = qualifiedLeads * i.leadPrice;
  const commissionRevenue = wonOrders * i.avgOrderValue * i.commissionRate;
  const rentRevenue = i.monthlyRent;
  const revenue = i.model === 'pay_per_lead' ? leadRevenue : i.model === 'commission' ? commissionRevenue : rentRevenue;

  const monthlyCosts = i.hostingPerMonth + i.domainPerYear / 12 + i.aiPerMonth + i.maintenancePerMonth;
  const oneTimeCosts = i.researchOneTime + i.salesOneTime;
  const contribution = revenue - monthlyCosts;
  const capitalRequirement = oneTimeCosts + monthlyCosts * i.rampMonths;
  const paybackMonths = contribution > 0 ? i.rampMonths + capitalRequirement / contribution : null;

  return {
    visitors,
    inquiries,
    qualifiedLeads,
    wonOrders,
    leadRevenue,
    commissionRevenue,
    rentRevenue,
    revenue,
    monthlyCosts,
    oneTimeCosts,
    contribution,
    breakEvenRevenue: monthlyCosts,
    capitalRequirement,
    paybackMonths,
    costPerLead: qualifiedLeads > 0 ? monthlyCosts / qualifiedLeads : null,
    costPerOrder: wonOrders > 0 ? monthlyCosts / wonOrders : null,
  };
}

export type ScenarioId = 'pessimistisch' | 'realistisch' | 'optimistisch';

/** Faktoren auf Traffic-Anteil, Conversion und Abschlussquote (Annahme, im UI sichtbar). */
export const SCENARIO_FACTORS: Record<ScenarioId, number> = {
  pessimistisch: 0.5,
  realistisch: 1,
  optimistisch: 1.5,
};

export function calculateScenarios(i: EconomicsInput): Record<ScenarioId, EconomicsResult> {
  validateEconomicsInput(i); // vor der Kappung auf 1 prüfen, sonst würden ungültige Raten still korrigiert
  const apply = (f: number): EconomicsInput => ({
    ...i,
    trafficShare: Math.min(1, i.trafficShare * f),
    conversionRate: Math.min(1, i.conversionRate * f),
    closeRate: Math.min(1, i.closeRate * f),
  });
  return {
    pessimistisch: calculateEconomics(apply(SCENARIO_FACTORS.pessimistisch)),
    realistisch: calculateEconomics(apply(SCENARIO_FACTORS.realistisch)),
    optimistisch: calculateEconomics(apply(SCENARIO_FACTORS.optimistisch)),
  };
}

/** Theoretischer Anzeigenwert — nur zur Einordnung, nie als Umsatz darstellen. */
export function theoreticalAdValue(monthlySearchVolume: number, cpc: number): { value: number; note: string } {
  return { value: amount(monthlySearchVolume, 'Suchvolumen') * amount(cpc, 'CPC'), note: THEORETICAL_AD_VALUE_NOTE };
}

/** Neutrale Startwerte für das Formular. Bewusst Annahmen, keine Marktdaten. */
export const DEFAULT_ECONOMICS_INPUT: EconomicsInput = {
  model: 'pay_per_lead',
  monthlySearchVolume: 0,
  trafficShare: 0.1,
  conversionRate: 0.03,
  qualificationRate: 0.6,
  closeRate: 0.3,
  leadPrice: 0,
  avgOrderValue: 0,
  commissionRate: 0.05,
  monthlyRent: 0,
  hostingPerMonth: 0,
  domainPerYear: 0,
  aiPerMonth: 0,
  maintenancePerMonth: 0,
  researchOneTime: 0,
  salesOneTime: 0,
  rampMonths: 6,
};
