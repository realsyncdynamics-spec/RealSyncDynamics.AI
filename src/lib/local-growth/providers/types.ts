// Provider-Schnittstelle für Keyword- und SERP-Daten.
//
// NUR SERVERSEITIG verwenden (Edge Function / Worker). Zugangsdaten werden
// über `ProviderCredentials` injiziert und dürfen nie aus `import.meta.env`
// (VITE_* ist öffentlich) oder dem Request-Body stammen.

import type { Metric } from '../types';

export interface KeywordQuery {
  keyword: string;
  /** Standort, z. B. "Erfurt,Thuringia,Germany" oder ein Provider-Location-Code. */
  location: string;
  languageCode: 'de';
}

export interface KeywordData {
  keyword: string;
  searchVolume: Metric<number>;
  cpcEur: Metric<number>;
  adCompetition: Metric<number>;
  keywordDifficulty: Metric<number>;
  /** Monatswerte für Saisonalität; unbekannt statt leerer Liste. */
  monthlyTrend: Metric<readonly number[]>;
}

export interface SerpQuery extends KeywordQuery {
  device: 'desktop' | 'mobile';
}

export interface SerpSnapshot {
  query: SerpQuery;
  collectedAt: string;
  source: string;
  organic: ReadonlyArray<{ rank: number; url: string; domain: string; title: string }>;
  hasLocalPack: Metric<boolean>;
  adsCount: Metric<number>;
}

export type ProviderStatus =
  | { status: 'ok' }
  | { status: 'blocked_missing_credentials'; provider: string; missing: readonly string[] }
  | { status: 'budget_exceeded'; provider: string; limitEur: number }
  | { status: 'error'; provider: string; message: string };

export type ProviderResult<T> = ({ status: 'ok'; data: T } | Exclude<ProviderStatus, { status: 'ok' }>);

export interface KeywordProvider {
  readonly id: string;
  keywordData(queries: readonly KeywordQuery[]): Promise<ProviderResult<KeywordData[]>>;
}

export interface SerpProvider {
  readonly id: string;
  serp(query: SerpQuery): Promise<ProviderResult<SerpSnapshot>>;
}

export interface ProviderCredentials {
  login?: string;
  password?: string;
}

export interface ProviderBudget {
  /** Obergrenze je Lauf in €. Ohne Budget wird nichts abgefragt. */
  maxEurPerRun: number;
}
