// DataForSEO — Laufzeitvalidierung der Antworten und Mapping auf Messwert-Typen.
//
// Handgeschriebene Guards (keine neue Abhängigkeit; zod wird im Repo nicht genutzt).
// Grundregel: fehlende oder ungültige Felder → `unknown`, NIE 0.

import { known, unknown, type Metric } from '../types.ts';
import type {
  AdCompetitionLevel,
  KeywordData,
  KeywordQuery,
  MonthlySearch,
  ProviderLocation,
  SerpItem,
  SerpQuery,
  SerpSnapshot,
} from './types.ts';

export const DATAFORSEO_OK = 20000;
export const KEYWORD_SOURCE = 'dataforseo:google_ads';
export const SERP_SOURCE = 'dataforseo:serp/google/organic';

// ---------------------------------------------------------------- Guards

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const strOrNull = (v: unknown): string | null => (isStr(v) ? v : null);
const numOrNull = (v: unknown): number | null => (isNum(v) ? v : null);

export interface DfsTask {
  id: string | null;
  statusCode: number;
  statusMessage: string;
  cost: number | null;
  result: readonly unknown[] | null;
}

export interface DfsEnvelope {
  statusCode: number;
  statusMessage: string;
  /** Gesamtkosten des Requests in USD laut Antwort; `null` = nicht geliefert. */
  cost: number | null;
  tasks: readonly DfsTask[];
}

/** Prüft die Hülle `{status_code, status_message, cost, tasks[]}`. `null` = Struktur ungültig. */
export function parseEnvelope(body: unknown): DfsEnvelope | null {
  if (!isRec(body) || !isNum(body.status_code)) return null;
  const tasksRaw = body.tasks;
  if (tasksRaw !== undefined && tasksRaw !== null && !Array.isArray(tasksRaw)) return null;
  const tasks: DfsTask[] = [];
  for (const t of (tasksRaw as unknown[] | null | undefined) ?? []) {
    if (!isRec(t) || !isNum(t.status_code)) return null;
    if (t.result !== undefined && t.result !== null && !Array.isArray(t.result)) return null;
    tasks.push({
      id: strOrNull(t.id),
      statusCode: t.status_code,
      statusMessage: isStr(t.status_message) ? t.status_message : '',
      cost: numOrNull(t.cost),
      result: Array.isArray(t.result) ? t.result : null,
    });
  }
  return {
    statusCode: body.status_code,
    statusMessage: isStr(body.status_message) ? body.status_message : '',
    cost: numOrNull(body.cost),
    tasks,
  };
}

// ---------------------------------------------------------------- Request-Bodies

function locationParams(location: ProviderLocation): { location_code: number } | { location_name: string } {
  return location.kind === 'code' ? { location_code: location.code } : { location_name: location.name };
}

export function keywordTaskBody(keywords: readonly string[], location: ProviderLocation, languageCode: 'de') {
  return [{ keywords: [...keywords], ...locationParams(location), language_code: languageCode }];
}

export function serpTaskBody(query: SerpQuery, depth: number) {
  return [
    {
      keyword: query.keyword,
      ...locationParams(query.location),
      language_code: query.languageCode,
      device: query.device,
      depth,
    },
  ];
}

// ---------------------------------------------------------------- Keyword-Mapping
//
// Hinweise zur Interpretation (Google Ads über DataForSEO):
// - Google Ads liefert keinen Wert für den laufenden Monat; `monthly_searches`
//   endet mit dem letzten abgeschlossenen Monat.
// - `cpc` ist ein Klickpreis für Anzeigen — kein Lead-Preis.
// - `competition` / `competition_index` beschreiben Anzeigenwettbewerb, nicht
//   organische Ranking-Schwierigkeit (dafür wäre DataForSEO Labs nötig).

const COMPETITION_LEVELS: readonly AdCompetitionLevel[] = ['HIGH', 'MEDIUM', 'LOW'];

function nonNegative(v: unknown, field: string, collectedAt: string): Metric<number> {
  if (v === null || v === undefined) return unknown(`${field}: von Google Ads nicht geliefert`);
  if (!isNum(v) || v < 0) return unknown(`${field}: ungültiger Wert in Provider-Antwort`);
  return known(v, KEYWORD_SOURCE, collectedAt, 'estimated');
}

function monthly(v: unknown, collectedAt: string): Metric<readonly MonthlySearch[]> {
  if (!Array.isArray(v) || v.length === 0) return unknown('monthly_searches: nicht geliefert');
  const out: MonthlySearch[] = [];
  for (const m of v) {
    if (!isRec(m) || !isNum(m.year) || !isNum(m.month) || m.month < 1 || m.month > 12) {
      return unknown('monthly_searches: ungültiger Eintrag in Provider-Antwort');
    }
    const sv = m.search_volume;
    out.push({ year: m.year, month: m.month, searchVolume: isNum(sv) && sv >= 0 ? sv : null });
  }
  return known(out, KEYWORD_SOURCE, collectedAt, 'estimated');
}

/** Datensatz ohne Werte — Keyword angefragt, aber nicht in der Antwort. */
export function emptyKeywordData(query: Pick<KeywordQuery, 'keyword' | 'location' | 'languageCode'>, reason: string): KeywordData {
  const u = unknown(reason);
  return {
    keyword: query.keyword,
    location: query.location,
    languageCode: query.languageCode,
    searchVolume: u,
    cpcUsd: u,
    lowTopOfPageBidUsd: u,
    highTopOfPageBidUsd: u,
    adCompetitionLevel: u,
    adCompetition: u,
    keywordDifficulty: unknown('Keyword Difficulty: Google Ads liefert keine organische Schwierigkeit'),
    monthlyTrend: u,
  };
}

/** Mappt `tasks[0].result[]` auf die angefragten Keywords (Reihenfolge der Anfrage). */
export function mapKeywordResults(
  keywords: readonly string[],
  location: ProviderLocation,
  languageCode: 'de',
  result: readonly unknown[] | null,
  collectedAt: string,
): KeywordData[] {
  const byKeyword = new Map<string, Rec>();
  for (const item of result ?? []) {
    if (isRec(item) && isStr(item.keyword)) byKeyword.set(item.keyword.toLocaleLowerCase('de-DE'), item);
  }
  return keywords.map((keyword) => {
    const item = byKeyword.get(keyword.toLocaleLowerCase('de-DE'));
    if (!item) return emptyKeywordData({ keyword, location, languageCode }, 'Keyword nicht in der Provider-Antwort');
    const level = item.competition;
    const index = item.competition_index;
    return {
      keyword,
      location,
      languageCode,
      searchVolume: nonNegative(item.search_volume, 'search_volume', collectedAt),
      cpcUsd: nonNegative(item.cpc, 'cpc', collectedAt),
      lowTopOfPageBidUsd: nonNegative(item.low_top_of_page_bid, 'low_top_of_page_bid', collectedAt),
      highTopOfPageBidUsd: nonNegative(item.high_top_of_page_bid, 'high_top_of_page_bid', collectedAt),
      adCompetitionLevel:
        isStr(level) && (COMPETITION_LEVELS as readonly string[]).includes(level)
          ? known(level as AdCompetitionLevel, KEYWORD_SOURCE, collectedAt, 'estimated')
          : unknown(level === null || level === undefined ? 'competition: nicht geliefert' : 'competition: ungültiger Wert'),
      adCompetition:
        isNum(index) && index >= 0 && index <= 100
          ? known(index, KEYWORD_SOURCE, collectedAt, 'estimated')
          : unknown(index === null || index === undefined ? 'competition_index: nicht geliefert' : 'competition_index: ungültiger Wert'),
      keywordDifficulty: unknown('Keyword Difficulty: Google Ads liefert keine organische Schwierigkeit'),
      monthlyTrend: monthly(item.monthly_searches, collectedAt),
    };
  });
}

// ---------------------------------------------------------------- SERP-Mapping

/** `null` = Ergebnis fehlt oder ist strukturell ungültig. */
export function mapSerpResult(
  query: SerpQuery,
  depth: number,
  result: readonly unknown[] | null,
  collectedAt: string,
): SerpSnapshot | null {
  const first = result?.[0];
  if (!isRec(first)) return null;
  const rawItems = first.items;
  if (rawItems !== undefined && rawItems !== null && !Array.isArray(rawItems)) return null;

  const items: SerpItem[] = [];
  for (const it of (rawItems as unknown[] | null | undefined) ?? []) {
    if (!isRec(it) || !isStr(it.type)) continue; // unbekannte Elemente überspringen, nicht raten
    items.push({
      type: it.type,
      rankGroup: numOrNull(it.rank_group),
      rankAbsolute: numOrNull(it.rank_absolute),
      domain: strOrNull(it.domain),
      url: strOrNull(it.url),
      title: strOrNull(it.title),
    });
  }

  const organic = items
    .filter((i) => i.type === 'organic' && i.rankGroup !== null && i.url && i.domain)
    .map((i) => ({
      rank: i.rankGroup as number,
      rankAbsolute: i.rankAbsolute ?? (i.rankGroup as number),
      url: i.url as string,
      domain: i.domain as string,
      title: i.title ?? '',
    }));

  const itemsKnown = Array.isArray(rawItems);
  return {
    query,
    device: query.device,
    location: query.location,
    languageCode: query.languageCode,
    depth,
    collectedAt,
    source: SERP_SOURCE,
    checkUrl: strOrNull(first.check_url),
    items,
    organic,
    hasLocalPack: itemsKnown
      ? known(items.some((i) => i.type === 'local_pack' || i.type === 'maps'), SERP_SOURCE, collectedAt, 'measured')
      : unknown('SERP ohne items geliefert'),
    adsCount: itemsKnown
      ? known(items.filter((i) => i.type === 'paid').length, SERP_SOURCE, collectedAt, 'measured')
      : unknown('SERP ohne items geliefert'),
  };
}
