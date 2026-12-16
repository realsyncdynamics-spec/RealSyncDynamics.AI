// SYNC Local Growth Engine — gemeinsame Typen (MVP, reine Logik, kein I/O).
//
// Grundregel: Fehlende Daten sind `unknown` und werden NIE als 0 behandelt.
// Jeder gemessene Wert trägt seine Herkunft (Quelle, Zeitpunkt, Qualität).

export type DataQuality = 'measured' | 'estimated' | 'assumption';

/** Ein Wert mit Herkunftsnachweis. */
export interface KnownMetric<T = number> {
  state: 'known';
  value: T;
  /** Datenquelle, z. B. "dataforseo:keywords_data/google_ads" oder "annahme:nutzer". */
  source: string;
  /** ISO-Zeitpunkt der Erhebung. */
  collectedAt: string;
  quality: DataQuality;
}

/** Explizit unbekannt — mit Grund, damit die UI ehrlich bleibt. */
export interface UnknownMetric {
  state: 'unknown';
  reason: string;
}

export type Metric<T = number> = KnownMetric<T> | UnknownMetric;

export function unknown(reason: string): UnknownMetric {
  return { state: 'unknown', reason };
}

export function known<T>(value: T, source: string, collectedAt: string, quality: DataQuality): KnownMetric<T> {
  if (!source.trim()) throw new Error('Messwert ohne Quelle ist nicht zulässig.');
  if (Number.isNaN(Date.parse(collectedAt))) throw new Error('Messwert ohne gültigen Erhebungszeitpunkt.');
  return { state: 'known', value, source, collectedAt, quality };
}

export function isKnown<T>(m: Metric<T>): m is KnownMetric<T> {
  return m.state === 'known';
}

/** Anzeige: unbekannte Werte erscheinen als „unbekannt“, nie als 0. */
export function formatMetric(m: Metric<number>, format: (n: number) => string = (n) => String(n)): string {
  return isKnown(m) ? format(m.value) : 'unbekannt';
}
