// DataForSEO-Adapter — implementiert, NICHT aktiv. Serverseitiger Aufrufer:
// supabase/functions/local-growth-provider (S-3); aktiv erst nach Migration,
// Secrets und Deploy. Imports mit `.ts`-Endung, weil Deno diese Dateien direkt lädt.
//
// SERVERSEITIG. Wird nicht im Browser instanziiert; die UI importiert nur
// `./status`. Zugangsdaten kommen ausschließlich als Function-Secrets über
// den Konstruktor, nie aus `import.meta.env` oder dem Request-Body.
//
// Ablauf je Request: Precheck (Zugangsdaten, Budget, Transport) → Eingabe-
// validierung → Budgetreservierung (Preistabelle, Annahme) → Drossel →
// Request mit Timeout → Abrechnung mit `cost` aus der Antwort → Mapping.
// Ohne Zugangsdaten oder ohne Budget erfolgt KEIN Netzwerkaufruf.

import { BudgetLedger, isBudgetConfigured } from './budget.ts';
import {
  DATAFORSEO_OK,
  keywordTaskBody,
  mapKeywordResults,
  mapSerpResult,
  parseEnvelope,
  serpTaskBody,
  type DfsTask,
} from './dataforseo-schema.ts';
import {
  attemptRequest,
  backoffDelayMs,
  defaultSleep,
  isRetryable,
  RequestThrottle,
  type HttpTransport,
  type RetryPolicy,
} from './transport.ts';
import type {
  KeywordData,
  KeywordProvider,
  KeywordQuery,
  ProviderBudget,
  ProviderCostEvent,
  ProviderCredentials,
  ProviderFailure,
  ProviderLocation,
  ProviderResult,
  SerpProvider,
  SerpQuery,
  SerpSnapshot,
} from './types.ts';

export { DATAFORSEO_PROVIDER_ID } from './status.ts';
import { DATAFORSEO_PROVIDER_ID } from './status.ts';

export const DATAFORSEO_API_BASE = 'https://api.dataforseo.com';
export const DATAFORSEO_ENDPOINTS = {
  keywordSearchVolumeLive: '/v3/keywords_data/google_ads/search_volume/live',
  serpOrganicLiveAdvanced: '/v3/serp/google/organic/live/advanced',
} as const;

/** Grenzen laut DataForSEO-Doku (Keywords Data, Google Ads Search Volume). */
export const KEYWORD_LIMITS = { maxPerTask: 1000, maxChars: 80, maxWords: 10 } as const;
export const SERP_LIMITS = { defaultDepth: 10, maxDepth: 700, maxKeywordChars: 700 } as const;

/**
 * Preistabelle für die Reservierung VOR dem Aufruf (USD).
 * Abgerechnet wird danach mit dem tatsächlichen `cost` der Antwort.
 */
export interface DataForSeoPriceTable {
  /** Je Request (ein Task, bis 1.000 Keywords — Abrechnung je Request, nicht je Keyword). */
  keywordSearchVolumeLiveUsdPerRequest: number | null;
  /** Je angefangene 10 SERP-Ergebnisse (`depth`). */
  serpOrganicLiveAdvancedUsdPer10Results: number | null;
}

/**
 * Herkunftsnachweis der Preise (E-LG-8, von Dominik am 14.12.2026 bestätigt).
 * Preise ändern sich: vor jeder Budgetänderung erneut auf den Quellseiten prüfen.
 */
export const DATAFORSEO_PRICE_EVIDENCE = {
  keywordSearchVolumeLive: {
    usd: 0.09,
    unit: 'je Task (Live, bis 1.000 Keywords; Standard-Queue 0,06 USD)',
    source: 'https://dataforseo.com/pricing/keywords-data/google-ads',
    retrieved: '2026-12-13/2026-12-14',
    pageAsOf: '2026-11-26',
  },
  serpOrganicLiveAdvanced: {
    usd: 0.002,
    unit: 'je SERP = je angefangene 10 Ergebnisse (Live; Standard 0,0006, Priority 0,0012 USD)',
    source: 'https://dataforseo.com/pricing/serp/google-organic-serp-api',
    retrieved: '2026-12-13/2026-12-14',
    pageAsOf: null,
  },
} as const;

/** Verifizierte Defaults (Quelle: `DATAFORSEO_PRICE_EVIDENCE`). */
export const DATAFORSEO_DEFAULT_PRICES: DataForSeoPriceTable = {
  keywordSearchVolumeLiveUsdPerRequest: DATAFORSEO_PRICE_EVIDENCE.keywordSearchVolumeLive.usd,
  serpOrganicLiveAdvancedUsdPer10Results: DATAFORSEO_PRICE_EVIDENCE.serpOrganicLiveAdvanced.usd,
};

const roundUsd = (n: number) => Math.round(n * 1e6) / 1e6;
const validPrice = (p: number | null | undefined): p is number => typeof p === 'number' && Number.isFinite(p) && p >= 0;

/**
 * Kostenschätzung Keywords Data für EINEN Standort: je angefangene 1.000 Keywords
 * ein Task. `null` = kein gültiger Preis (Reservierung unmöglich → fail-closed).
 */
export function estimateKeywordCostUsd(keywordCount: number, prices: DataForSeoPriceTable = DATAFORSEO_DEFAULT_PRICES): number | null {
  const price = prices.keywordSearchVolumeLiveUsdPerRequest;
  if (!validPrice(price) || !Number.isInteger(keywordCount) || keywordCount < 1) return null;
  return roundUsd(Math.ceil(keywordCount / KEYWORD_LIMITS.maxPerTask) * price);
}

/**
 * Kostenschätzung SERP Live Advanced: Basispreis je SERP (10 Ergebnisse), jede
 * weitere angefangene 10 Ergebnisse +1× Basispreis → `ceil(depth/10) × Basis`.
 * Aufpreis-Optionen (calculate_rectangles, load_async_ai_overview,
 * resolve_poisoned_results je +1×) sendet der Adapter nie; Suchoperatoren (5×)
 * werden bei der Validierung abgewiesen. `null` = ungültig/kein Preis.
 */
export function estimateSerpCostUsd(depth: number, prices: DataForSeoPriceTable = DATAFORSEO_DEFAULT_PRICES): number | null {
  const per10 = prices.serpOrganicLiveAdvancedUsdPer10Results;
  if (!validPrice(per10) || !Number.isInteger(depth) || depth < 1 || depth > SERP_LIMITS.maxDepth) return null;
  return roundUsd(Math.ceil(depth / 10) * per10);
}

/**
 * Suchoperatoren lösen bei DataForSEO den 5-fachen SERP-Preis aus. Statt den
 * Aufpreis zu schätzen, werden sie abgewiesen (fail-closed).
 *
 * DataForSEO dekodiert `%xx` und `+` im Keyword. Deshalb wird zuerst genauso
 * (wiederholt) dekodiert und erst dann geprüft. Gesperrt ist danach JEDER
 * Doppelpunkt (deckt `site:`, `link:`, `id:`, `definition:`, `info:`,
 * `inanchor:`, `intext:`, `intitle:`, `inurl:`, `allin…:`, `filetype:`,
 * `cache:`, `related:` und künftige `wort:`-Operatoren ab), jedes
 * Anführungszeichen (Phrasensuche) und ein verbleibendes `%xx`.
 */
export function decodeProviderKeyword(keyword: string): string {
  let cur = keyword;
  for (let i = 0; i < 5; i++) {
    const bytes: number[] = [];
    for (const part of cur.replace(/\+/g, ' ').split(/(%[0-9a-fA-F]{2})/)) {
      if (/^%[0-9a-fA-F]{2}$/.test(part)) bytes.push(parseInt(part.slice(1), 16));
      else bytes.push(...new TextEncoder().encode(part));
    }
    const next = new TextDecoder().decode(new Uint8Array(bytes));
    if (next === cur) return next;
    cur = next;
  }
  return cur;
}

const OPERATOR_CHARS = /[:："“”„«»]|%[0-9a-f]{2}/i;

export function hasSearchOperator(keyword: string): boolean {
  return OPERATOR_CHARS.test(decodeProviderKeyword(keyword));
}

/**
 * Drossel-Default: 12 Requests/Minute (Live-Endpunkte, Angabe laut Doku pro Konto;
 * vor Produktivnahme erneut prüfen) → mindestens 5 s Abstand zwischen Request-Starts.
 */
export const DATAFORSEO_DEFAULT_MIN_INTERVAL_MS = 60_000 / 12;

export interface DataForSeoAdapterOptions {
  /** `fetch`-kompatibler Transport. Ohne Transport wird nichts gesendet. */
  transport?: HttpTransport;
  prices?: Partial<DataForSeoPriceTable>;
  retry?: Partial<RetryPolicy>;
  /** Mindestabstand zwischen Request-Starts in ms (Rate-Limit). */
  minIntervalMs?: number;
  baseUrl?: string;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
}

const DEFAULT_RETRY: RetryPolicy = { timeoutMs: 60_000, maxRetries: 2, backoffBaseMs: 1_000 };

type Executed =
  | { ok: true; task: DfsTask; collectedAt: string }
  | { ok: false; failure: ProviderFailure };

function base64Utf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function locationKey(l: ProviderLocation): string {
  return l.kind === 'code' ? `code:${l.code}` : `name:${l.name}`;
}

function validateLocation(l: ProviderLocation | undefined, prefix: string): string[] {
  if (!l) return [`${prefix}: Standort fehlt`];
  if (l.kind === 'code') return Number.isInteger(l.code) && l.code > 0 ? [] : [`${prefix}: location_code ungültig`];
  if (l.kind === 'name') return typeof l.name === 'string' && l.name.trim() ? [] : [`${prefix}: location_name leer`];
  return [`${prefix}: Standort braucht location_code ODER location_name`];
}

export function validateKeyword(keyword: string, prefix: string, maxChars: number = KEYWORD_LIMITS.maxChars, maxWords: number | null = KEYWORD_LIMITS.maxWords): string[] {
  if (typeof keyword !== 'string' || !keyword.trim()) return [`${prefix}: Keyword leer`];
  const issues: string[] = [];
  if (keyword.length > maxChars) issues.push(`${prefix}: Keyword länger als ${maxChars} Zeichen (wird nicht gekürzt)`);
  if (maxWords !== null && keyword.trim().split(/\s+/).length > maxWords) {
    issues.push(`${prefix}: Keyword mit mehr als ${maxWords} Wörtern (wird nicht gekürzt)`);
  }
  return issues;
}

export class DataForSeoAdapter implements KeywordProvider, SerpProvider {
  readonly id = DATAFORSEO_PROVIDER_ID;

  private readonly prices: DataForSeoPriceTable;
  private readonly retry: RetryPolicy;
  private readonly ledger: BudgetLedger | null;
  private readonly throttle: RequestThrottle;
  private readonly now: () => Date;
  private readonly sleep: (ms: number) => Promise<void>;

  /** Eine Instanz = ein Lauf (Laufbudget). */
  constructor(
    private readonly credentials: ProviderCredentials | null,
    private readonly budget: ProviderBudget | null,
    private readonly options: DataForSeoAdapterOptions = {},
  ) {
    this.prices = { ...DATAFORSEO_DEFAULT_PRICES, ...options.prices };
    this.retry = { ...DEFAULT_RETRY, ...options.retry };
    this.ledger = isBudgetConfigured(budget) ? new BudgetLedger(budget) : null;
    this.now = options.now ?? (() => new Date());
    this.sleep = options.sleep ?? defaultSleep;
    this.throttle = new RequestThrottle(
      options.minIntervalMs ?? DATAFORSEO_DEFAULT_MIN_INTERVAL_MS,
      () => this.now().getTime(),
      this.sleep,
    );
  }

  /** Abgerechnete Kosten dieses Laufs in USD. */
  get spentUsd(): number {
    return this.ledger?.spentUsd ?? 0;
  }

  private precheck(): ProviderFailure | null {
    const missing: string[] = [];
    if (!this.credentials?.login) missing.push('DATAFORSEO_LOGIN');
    if (!this.credentials?.password) missing.push('DATAFORSEO_PASSWORD');
    if (missing.length) return { status: 'blocked_missing_credentials', provider: this.id, missing };
    if (!this.ledger) return { status: 'blocked_missing_budget', provider: this.id };
    if (!this.options.transport) {
      return { status: 'error', provider: this.id, message: 'Kein Transport konfiguriert (Adapter nur serverseitig mit injiziertem fetch).' };
    }
    return null;
  }

  private budgetCheck(amountUsd: number): ProviderFailure | null {
    const fits = this.ledger!.check(amountUsd);
    return fits.ok ? null : { status: 'budget_exceeded', provider: this.id, ...stripOk(fits) };
  }

  private async execute(endpoint: string, body: unknown, estimateUsd: number, costs: ProviderCostEvent[]): Promise<Executed> {
    const transport = this.options.transport!;
    const url = `${this.options.baseUrl ?? DATAFORSEO_API_BASE}${endpoint}`;
    const init = {
      method: 'POST' as const,
      headers: {
        Authorization: `Basic ${base64Utf8(`${this.credentials!.login}:${this.credentials!.password}`)}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    };

    const maxAttempts = 1 + Math.max(0, Math.floor(this.retry.maxRetries));
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const reserved = this.ledger!.reserve(estimateUsd);
      if (!reserved.ok) return { ok: false, failure: { status: 'budget_exceeded', provider: this.id, ...stripOk(reserved) } };

      await this.throttle.acquire();
      const outcome = await attemptRequest(transport, url, init, this.retry.timeoutMs);
      const at = this.now().toISOString();

      const envelope = outcome.kind === 'response' ? parseEnvelope(outcome.body) : null;
      const reportedCost = envelope?.cost ?? envelope?.tasks[0]?.cost ?? null;
      const charged = reportedCost !== null && reportedCost >= 0 ? reportedCost : estimateUsd;
      this.ledger!.settle(reserved.reservation, charged);
      costs.push({
        provider: this.id,
        endpoint,
        reservedUsd: estimateUsd,
        chargedUsd: charged,
        basis: reportedCost !== null && reportedCost >= 0 ? 'response' : 'reservation_fallback',
        attempt,
        at,
      });

      if (isRetryable(outcome) && attempt < maxAttempts) {
        await this.sleep(backoffDelayMs(this.retry, attempt - 1));
        continue;
      }

      if (outcome.kind === 'timeout') {
        return { ok: false, failure: { status: 'error', provider: this.id, message: `Zeitüberschreitung nach ${this.retry.timeoutMs} ms (kein Retry: Request evtl. verarbeitet)`, attempts: attempt } };
      }
      if (outcome.kind === 'network') {
        return { ok: false, failure: { status: 'error', provider: this.id, message: `Netzfehler (${outcome.message})`, attempts: attempt } };
      }
      if (outcome.status < 200 || outcome.status >= 300) {
        return {
          ok: false,
          failure: {
            status: 'error',
            provider: this.id,
            message: outcome.status === 401 ? 'HTTP 401: Zugangsdaten abgelehnt' : `HTTP ${outcome.status}${envelope?.statusMessage ? `: ${envelope.statusMessage}` : ''}`,
            httpStatus: outcome.status,
            providerStatusCode: envelope?.statusCode,
            attempts: attempt,
          },
        };
      }
      if (!envelope) {
        return { ok: false, failure: { status: 'error', provider: this.id, message: 'Antwort strukturell ungültig', httpStatus: outcome.status, attempts: attempt } };
      }
      if (envelope.statusCode !== DATAFORSEO_OK) {
        return { ok: false, failure: { status: 'error', provider: this.id, message: `Provider-Status ${envelope.statusCode}: ${envelope.statusMessage}`, httpStatus: outcome.status, providerStatusCode: envelope.statusCode, attempts: attempt } };
      }
      const task = envelope.tasks.length === 1 ? envelope.tasks[0] : undefined;
      if (!task) {
        return { ok: false, failure: { status: 'error', provider: this.id, message: `Erwartet genau 1 Task, erhalten ${envelope.tasks.length}`, httpStatus: outcome.status, attempts: attempt } };
      }
      if (task.statusCode !== DATAFORSEO_OK) {
        return { ok: false, failure: { status: 'error', provider: this.id, message: `Task-Status ${task.statusCode}: ${task.statusMessage}`, httpStatus: outcome.status, providerStatusCode: task.statusCode, attempts: attempt } };
      }
      return { ok: true, task, collectedAt: at };
    }
    // Unerreichbar (Schleife endet immer mit return), für den Typprüfer.
    return { ok: false, failure: { status: 'error', provider: this.id, message: 'Kein Versuch ausgeführt' } };
  }

  /**
   * Suchvolumen, CPC, Anzeigenwettbewerb (Google Ads). Bündelt je Standort bis zu
   * 1.000 Keywords in einen Request (Abrechnung je Request). Prüft das Gesamtbudget
   * aller Requests VOR dem ersten Aufruf.
   */
  async keywordData(queries: readonly KeywordQuery[]): Promise<ProviderResult<KeywordData[]>> {
    const blocked = this.precheck();
    if (blocked) return blocked;

    const issues: string[] = [];
    if (!queries.length) issues.push('Keine Keywords angefragt');
    queries.forEach((q, i) => {
      issues.push(...validateKeyword(q.keyword, `#${i}`), ...validateLocation(q.location, `#${i}`));
      if (q.languageCode !== 'de') issues.push(`#${i}: language_code muss "de" sein`);
    });
    if (issues.length) return { status: 'invalid_request', provider: this.id, issues };

    const price = this.prices.keywordSearchVolumeLiveUsdPerRequest;
    if (price === null || !Number.isFinite(price) || price < 0) {
      return { status: 'error', provider: this.id, message: 'Keine Preisannahme für Keywords Data konfiguriert (Reservierung unmöglich).' };
    }

    // Gruppieren je Standort, dann in Pakete zu max. 1.000 Keywords.
    const groups = new Map<string, number[]>();
    queries.forEach((q, i) => {
      const k = `${locationKey(q.location)}|${q.languageCode}`;
      const list = groups.get(k) ?? [];
      list.push(i);
      groups.set(k, list);
    });
    const batches: number[][] = [];
    for (const idx of groups.values()) {
      for (let s = 0; s < idx.length; s += KEYWORD_LIMITS.maxPerTask) batches.push(idx.slice(s, s + KEYWORD_LIMITS.maxPerTask));
    }

    const overBudget = this.budgetCheck(roundUsd(batches.length * price));
    if (overBudget) return overBudget;

    const costs: ProviderCostEvent[] = [];
    const out: KeywordData[] = new Array(queries.length);
    for (const batch of batches) {
      const first = queries[batch[0]];
      const keywords = batch.map((i) => queries[i].keyword);
      const res = await this.execute(
        DATAFORSEO_ENDPOINTS.keywordSearchVolumeLive,
        keywordTaskBody(keywords, first.location, first.languageCode),
        price,
        costs,
      );
      if (!res.ok) return { ...res.failure, costs };
      const mapped = mapKeywordResults(keywords, first.location, first.languageCode, res.task.result, res.collectedAt);
      batch.forEach((qi, j) => {
        out[qi] = mapped[j];
      });
    }
    return { status: 'ok', data: out, costs };
  }

  /** Organische SERP (Live Advanced) für genau ein Gerät. */
  async serp(query: SerpQuery): Promise<ProviderResult<SerpSnapshot>> {
    const blocked = this.precheck();
    if (blocked) return blocked;

    const depth = query.depth ?? SERP_LIMITS.defaultDepth;
    const issues = [
      ...validateKeyword(query.keyword, 'keyword', SERP_LIMITS.maxKeywordChars, null),
      ...validateLocation(query.location, 'location'),
    ];
    if (query.languageCode !== 'de') issues.push('language_code muss "de" sein');
    if (query.device !== 'desktop' && query.device !== 'mobile') issues.push('device muss desktop oder mobile sein');
    if (!Number.isInteger(depth) || depth < 1 || depth > SERP_LIMITS.maxDepth) issues.push(`depth muss 1–${SERP_LIMITS.maxDepth} sein`);
    if (typeof query.keyword === 'string' && hasSearchOperator(query.keyword)) {
      issues.push('keyword: Suchoperatoren/Anführungszeichen nicht zulässig (5-facher SERP-Preis, wird nicht geschätzt)');
    }
    if (issues.length) return { status: 'invalid_request', provider: this.id, issues };

    const estimate = estimateSerpCostUsd(depth, this.prices);
    if (estimate === null) {
      return { status: 'error', provider: this.id, message: 'Keine verifizierte Preisannahme für SERP konfiguriert (Reservierung unmöglich).' };
    }
    const overBudget = this.budgetCheck(estimate);
    if (overBudget) return overBudget;

    const costs: ProviderCostEvent[] = [];
    const res = await this.execute(DATAFORSEO_ENDPOINTS.serpOrganicLiveAdvanced, serpTaskBody(query, depth), estimate, costs);
    if (!res.ok) return { ...res.failure, costs };
    const snapshot = mapSerpResult({ ...query, depth }, depth, res.task.result, res.collectedAt);
    if (!snapshot) return { status: 'error', provider: this.id, message: 'SERP-Ergebnis fehlt oder ist strukturell ungültig', costs };
    return { status: 'ok', data: snapshot, costs };
  }

  /** Desktop und Mobil als zwei getrennte Requests und getrennte Snapshots. */
  async serpDesktopAndMobile(query: Omit<SerpQuery, 'device'>): Promise<{
    desktop: ProviderResult<SerpSnapshot>;
    mobile: ProviderResult<SerpSnapshot>;
  }> {
    const desktop = await this.serp({ ...query, device: 'desktop' });
    const mobile = await this.serp({ ...query, device: 'mobile' });
    return { desktop, mobile };
  }
}

function stripOk<T extends { ok: false }>(r: T): Omit<T, 'ok'> {
  const { ok: _ok, ...rest } = r;
  return rest;
}
