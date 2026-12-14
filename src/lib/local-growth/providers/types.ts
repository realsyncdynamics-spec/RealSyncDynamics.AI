// Provider-Schnittstelle für Keyword- und SERP-Daten.
//
// NUR SERVERSEITIG verwenden (Edge Function / Worker). Zugangsdaten werden
// über `ProviderCredentials` injiziert und dürfen nie aus `import.meta.env`
// (VITE_* ist öffentlich) oder dem Request-Body stammen. Die Browser-Seite
// importiert ausschließlich `./status`.

import type { Metric } from '../types.ts';

/** Standort: entweder Provider-Location-Code ODER Name — nie beides. */
export type ProviderLocation =
  | { kind: 'code'; code: number }
  /** z. B. "Erfurt,Thuringia,Germany" (Schreibweise des Providers). */
  | { kind: 'name'; name: string };

/** Standort: entweder Provider-Location-Code ODER Name — nie beides. */
export type ProviderLocation =
  | { kind: 'code'; code: number }
  /** z. B. "Erfurt,Thuringia,Germany" (Schreibweise des Providers). */
  | { kind: 'name'; name: string };

export interface KeywordQuery {
  keyword: string;
  location: ProviderLocation;
  languageCode: 'de';
}

export interface MonthlySearch {
  year: number;
  month: number;
  /** `null` = Provider liefert für diesen Monat keinen Wert (nicht 0). */
  searchVolume: number | null;
}

export type AdCompetitionLevel = 'HIGH' | 'MEDIUM' | 'LOW';

export interface KeywordData {
  keyword: string;
  location: ProviderLocation;
  languageCode: 'de';
  searchVolume: Metric<number>;
  /** Google-Ads-Klickpreis in USD. CPC ist KEIN Lead-Preis. */
  cpcUsd: Metric<number>;
  lowTopOfPageBidUsd: Metric<number>;
  highTopOfPageBidUsd: Metric<number>;
  /** Anzeigenwettbewerb (Google Ads), NICHT organische Schwierigkeit. */
  adCompetitionLevel: Metric<AdCompetitionLevel>;
  /** Anzeigenwettbewerb als Index 0–100 (Google Ads). */
  adCompetition: Metric<number>;
  /** Organische Keyword Difficulty — von dieser Quelle nicht geliefert. */
  keywordDifficulty: Metric<number>;
  /** Monatswerte für Saisonalität; unbekannt statt leerer Liste. */
  monthlyTrend: Metric<readonly MonthlySearch[]>;
}

export interface SerpQuery extends KeywordQuery {
  device: 'desktop' | 'mobile';
  /**
   * Anzahl Ergebnisse (Default 10). Abrechnung je angefangene 10 Ergebnisse;
   * Werte über 10 nur explizit setzen — die Reservierung rechnet sie ein.
   */
  depth?: number;
}

export interface SerpItem {
  /** z. B. organic, paid, local_pack, maps, featured_snippet … */
  type: string;
  rankGroup: number | null;
  rankAbsolute: number | null;
  domain: string | null;
  url: string | null;
  title: string | null;
}

export interface SerpSnapshot {
  query: SerpQuery;
  device: 'desktop' | 'mobile';
  location: ProviderLocation;
  languageCode: 'de';
  depth: number;
  collectedAt: string;
  source: string;
  /** Prüf-URL des Providers (Herkunftsnachweis), falls geliefert. */
  checkUrl: string | null;
  items: readonly SerpItem[];
  organic: ReadonlyArray<{ rank: number; rankAbsolute: number; url: string; domain: string; title: string }>;
  hasLocalPack: Metric<boolean>;
  /** Anzahl bezahlter Treffer innerhalb der abgefragten Tiefe. */
  adsCount: Metric<number>;
}

/** Kostenereignis je ausgeführtem Request (Grundlage für spätere Persistenz, S-3). */
export interface ProviderCostEvent {
  provider: string;
  endpoint: string;
  /** Vor dem Aufruf reservierter Betrag (Preistabelle, Annahme). */
  reservedUsd: number;
  /** Abgerechneter Betrag. */
  chargedUsd: number;
  /**
   * `response` = `cost` aus der Provider-Antwort;
   * `reservation_fallback` = Antwort ohne verwertbares `cost` → Reservierung bleibt
   * konservativ abgebucht (unbestätigt).
   */
  basis: 'response' | 'reservation_fallback';
  attempt: number;
  at: string;
}

export type ProviderFailure =
  | { status: 'blocked_missing_credentials'; provider: string; missing: readonly string[] }
  | { status: 'blocked_missing_budget'; provider: string }
  | {
      status: 'budget_exceeded';
      provider: string;
      scope: 'run' | 'month';
      limitUsd: number;
      remainingUsd: number;
      requiredUsd: number;
    }
  | { status: 'invalid_request'; provider: string; issues: readonly string[] }
  | {
      status: 'error';
      provider: string;
      message: string;
      httpStatus?: number;
      providerStatusCode?: number;
      attempts?: number;
    };

export type ProviderStatus = { status: 'ok' } | ProviderFailure;

export type ProviderResult<T> = ({ status: 'ok'; data: T } | ProviderFailure) & {
  /** Kostenereignisse aller tatsächlich gesendeten Requests (auch bei Fehlern). */
  costs?: readonly ProviderCostEvent[];
};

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

/**
 * Budget in USD (Abrechnungswährung des Providers; keine stille Umrechnung).
 * Ohne Budget wird nichts abgefragt (`blocked_missing_budget`).
 */
export interface ProviderBudget {
  /** Obergrenze je Lauf (= eine Adapter-Instanz). */
  maxUsdPerRun: number;
  /** Obergrenze je Kalendermonat. */
  maxUsdPerMonth: number;
  /** Bereits abgerechnete Monatskosten (kommt später aus der Persistenz, S-3). */
  spentUsdThisMonth: number;
}
