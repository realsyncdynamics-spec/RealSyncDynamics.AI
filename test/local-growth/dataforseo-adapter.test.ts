// Vertragstests DataForSEO-Adapter — ausschließlich Mock-Transport, kein Netzwerk.
// Fixtures unter ./fixtures sind SYNTHETISCHE Testdaten.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DataForSeoAdapter,
  DATAFORSEO_DEFAULT_PRICES,
  DATAFORSEO_ENDPOINTS,
  DATAFORSEO_PRICE_EVIDENCE,
  estimateKeywordCostUsd,
  estimateSerpCostUsd,
  decodeProviderKeyword,
  hasSearchOperator,
  type DataForSeoAdapterOptions,
} from '../../src/lib/local-growth/providers/dataforseo';
import { BudgetLedger } from '../../src/lib/local-growth/providers/budget';
import type { HttpTransport, TransportRequestInit } from '../../src/lib/local-growth/providers/transport';
import type { KeywordQuery, ProviderBudget, SerpQuery } from '../../src/lib/local-growth/providers/types';
import keywordsOk from './fixtures/dataforseo-keywords-ok.json';
import keywordsMissing from './fixtures/dataforseo-keywords-missing-fields.json';
import serpOk from './fixtures/dataforseo-serp-ok.json';
import http401 from './fixtures/dataforseo-http-401.json';
import taskError from './fixtures/dataforseo-task-error.json';

const CREDS = { login: 'test-login', password: 'test-pass' };
const BUDGET: ProviderBudget = { maxUsdPerRun: 5, maxUsdPerMonth: 20, spentUsdThisMonth: 0 };
const LOC = { kind: 'code', code: 1000001 } as const;
const FIXED_NOW = new Date('2026-12-14T10:00:00.000Z');

interface Call {
  url: string;
  init: TransportRequestInit;
  body: unknown;
}

type Reply = { status: number; body: unknown } | 'network' | 'hang';

function mockTransport(replies: Reply[]): { transport: HttpTransport; calls: Call[] } {
  const calls: Call[] = [];
  const transport: HttpTransport = (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    const reply = replies.shift();
    if (!reply) return Promise.reject(new Error('Unerwarteter zusätzlicher Request'));
    if (reply === 'network') return Promise.reject(new TypeError('fetch failed'));
    if (reply === 'hang') {
      return new Promise((_, reject) => {
        init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      });
    }
    return Promise.resolve({ status: reply.status, json: async () => reply.body });
  };
  return { transport, calls };
}

function adapter(replies: Reply[], opts: Partial<DataForSeoAdapterOptions> = {}, budget: ProviderBudget = BUDGET) {
  const { transport, calls } = mockTransport(replies);
  const sleeps: number[] = [];
  const a = new DataForSeoAdapter(CREDS, budget, {
    transport,
    minIntervalMs: 0,
    now: () => FIXED_NOW,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    prices: { serpOrganicLiveAdvancedUsdPer10Results: 0.002 },
    retry: { backoffBaseMs: 100, timeoutMs: 1_000 },
    ...opts,
  });
  return { a, calls, sleeps };
}

const kw = (keyword: string, location: KeywordQuery['location'] = LOC): KeywordQuery => ({ keyword, location, languageCode: 'de' });
const serpQ = (device: SerpQuery['device'], depth?: number): SerpQuery => ({ keyword: 'entrümpelung testort', location: LOC, languageCode: 'de', device, depth });

describe('DataForSEO Keywords Data (Mock-Transport)', () => {
  it('Erfolg: Request-Form, Basic Auth, Mapping mit Herkunft und Kosten', async () => {
    const { a, calls } = adapter([{ status: 200, body: keywordsOk }]);
    const r = await a.keywordData([kw('entrümpelung testort'), kw('Haushaltsauflösung testort')]);
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`https://api.dataforseo.com${DATAFORSEO_ENDPOINTS.keywordSearchVolumeLive}`);
    expect(calls[0].init.method).toBe('POST');
    expect(calls[0].init.headers.Authorization).toBe(`Basic ${btoa('test-login:test-pass')}`);
    expect(calls[0].body).toEqual([
      { keywords: ['entrümpelung testort', 'Haushaltsauflösung testort'], location_code: 1000001, language_code: 'de' },
    ]);

    const [first, second] = r.data;
    expect(first.searchVolume).toMatchObject({ state: 'known', value: 110, source: 'dataforseo:google_ads', collectedAt: FIXED_NOW.toISOString() });
    expect(first.cpcUsd).toMatchObject({ state: 'known', value: 1.5 });
    expect(first.adCompetitionLevel).toMatchObject({ state: 'known', value: 'LOW' });
    expect(first.adCompetition).toMatchObject({ state: 'known', value: 12 });
    expect(first.keywordDifficulty.state).toBe('unknown');
    expect(first.monthlyTrend).toMatchObject({ state: 'known', value: [{ year: 2026, month: 11, searchVolume: 90 }, { year: 2026, month: 10, searchVolume: 140 }] });
    // Groß-/Kleinschreibung der Antwort weicht ab → trotzdem zugeordnet; echte 0 bleibt 0.
    expect(second.keyword).toBe('Haushaltsauflösung testort');
    expect(second.searchVolume).toMatchObject({ state: 'known', value: 0 });

    expect(r.costs).toEqual([
      expect.objectContaining({ reservedUsd: DATAFORSEO_DEFAULT_PRICES.keywordSearchVolumeLiveUsdPerRequest, chargedUsd: 0.075, basis: 'response', attempt: 1 }),
    ]);
    expect(a.spentUsd).toBe(0.075);
  });

  it('null/fehlende Felder und fehlende Keywords → unknown, nie 0', async () => {
    const { a } = adapter([{ status: 200, body: keywordsMissing }]);
    const r = await a.keywordData([kw('gartenpflege testort'), kw('dachreinigung testort')]);
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    for (const d of r.data) {
      for (const m of [d.searchVolume, d.cpcUsd, d.lowTopOfPageBidUsd, d.highTopOfPageBidUsd, d.adCompetition, d.adCompetitionLevel, d.monthlyTrend, d.keywordDifficulty]) {
        expect(m.state).toBe('unknown');
      }
    }
    expect(r.data[1].searchVolume).toMatchObject({ reason: 'Keyword nicht in der Provider-Antwort' });
  });

  it('Batching: 1.001 Keywords → 2 Requests, Budget vorab für beide geprüft', async () => {
    const many = Array.from({ length: 1001 }, (_, i) => kw(`leistung ${i} testort`));
    const ok = { status: 200, body: { status_code: 20000, status_message: 'Ok.', cost: 0.09, tasks: [{ status_code: 20000, result: [] }] } };
    const { a, calls } = adapter([ok, ok]);
    const r = await a.keywordData(many);
    expect(r.status).toBe('ok');
    expect(calls).toHaveLength(2);
    expect((calls[0].body as Array<{ keywords: string[] }>)[0].keywords).toHaveLength(1000);
    expect((calls[1].body as Array<{ keywords: string[] }>)[0].keywords).toHaveLength(1);
  });

  it('getrennte Standorte → getrennte Requests (location_code ODER location_name)', async () => {
    const ok = { status: 200, body: { status_code: 20000, cost: 0.09, tasks: [{ status_code: 20000, result: [] }] } };
    const { a, calls } = adapter([ok, ok]);
    await a.keywordData([kw('a testort'), kw('b testort', { kind: 'name', name: 'Erfurt,Thuringia,Germany' })]);
    expect(calls[0].body).toEqual([{ keywords: ['a testort'], location_code: 1000001, language_code: 'de' }]);
    expect(calls[1].body).toEqual([{ keywords: ['b testort'], location_name: 'Erfurt,Thuringia,Germany', language_code: 'de' }]);
  });

  it('Keyword-Validierung: zu lang / zu viele Wörter / leer → abgelehnt, kein Request', async () => {
    const { a, calls } = adapter([]);
    const r = await a.keywordData([kw('x'.repeat(81)), kw('eins zwei drei vier fünf sechs sieben acht neun zehn elf'), kw('  ')]);
    expect(r.status).toBe('invalid_request');
    if (r.status === 'invalid_request') expect(r.issues).toHaveLength(3);
    expect(calls).toHaveLength(0);
  });

  it('HTTP 401 → Fehler ohne Retry, Zugangsdaten nicht in der Meldung', async () => {
    const { a, calls } = adapter([{ status: 401, body: http401 }]);
    const r = await a.keywordData([kw('entrümpelung testort')]);
    expect(r.status).toBe('error');
    if (r.status !== 'error') return;
    expect(r.httpStatus).toBe(401);
    expect(r.providerStatusCode).toBe(40100);
    expect(r.message).not.toContain('test-pass');
    expect(calls).toHaveLength(1);
    expect(r.costs?.[0]).toMatchObject({ chargedUsd: 0, basis: 'response' });
  });

  it('Task-Fehlercode ≠ 20000 → Fehler mit Provider-Code, kein Retry', async () => {
    const { a, calls } = adapter([{ status: 200, body: taskError }]);
    const r = await a.keywordData([kw('entrümpelung testort')]);
    expect(r).toMatchObject({ status: 'error', providerStatusCode: 40501, httpStatus: 200 });
    expect(calls).toHaveLength(1);
  });

  it('HTTP 429 → Retry mit Backoff, danach Erfolg', async () => {
    const { a, calls, sleeps } = adapter([{ status: 429, body: { status_code: 42900, cost: 0, tasks: [] } }, { status: 200, body: keywordsOk }]);
    const r = await a.keywordData([kw('entrümpelung testort')]);
    expect(r.status).toBe('ok');
    expect(calls).toHaveLength(2);
    expect(sleeps).toEqual([100]);
    expect(r.costs?.map((c) => c.attempt)).toEqual([1, 2]);
  });

  it('5xx/Netzfehler: begrenzte Retries (maxRetries), dann Fehler', async () => {
    const { a, calls, sleeps } = adapter([{ status: 503, body: null }, 'network', { status: 500, body: null }], { retry: { maxRetries: 2, backoffBaseMs: 100, timeoutMs: 1_000 } });
    const r = await a.keywordData([kw('entrümpelung testort')]);
    expect(r).toMatchObject({ status: 'error', httpStatus: 500, attempts: 3 });
    expect(calls).toHaveLength(3);
    expect(sleeps).toEqual([100, 200]);
    // Ohne cost in der Antwort bleibt die Reservierung konservativ abgebucht.
    expect(r.costs?.every((c) => c.basis === 'reservation_fallback')).toBe(true);
  });

  it('Timeout → Abbruch per AbortController, kein Retry', async () => {
    const { a, calls } = adapter(['hang'], { retry: { timeoutMs: 20, maxRetries: 2, backoffBaseMs: 1 } });
    const r = await a.keywordData([kw('entrümpelung testort')]);
    expect(r.status).toBe('error');
    if (r.status === 'error') expect(r.message).toContain('Zeitüberschreitung');
    expect(calls).toHaveLength(1);
    expect(calls[0].init.signal.aborted).toBe(true);
  });

  it('Budget-Überschreitung vor dem Aufruf → kein Request', async () => {
    const { a, calls } = adapter([], {}, { maxUsdPerRun: 0.05, maxUsdPerMonth: 10, spentUsdThisMonth: 0 });
    const r = await a.keywordData([kw('entrümpelung testort')]);
    expect(r).toMatchObject({ status: 'budget_exceeded', scope: 'run', limitUsd: 0.05, requiredUsd: 0.09 });
    expect(calls).toHaveLength(0);
  });

  it('Monatsbudget erschöpft → budget_exceeded (scope month), kein Request', async () => {
    const { a, calls } = adapter([], {}, { maxUsdPerRun: 5, maxUsdPerMonth: 10, spentUsdThisMonth: 9.95 });
    const r = await a.keywordData([kw('entrümpelung testort')]);
    expect(r).toMatchObject({ status: 'budget_exceeded', scope: 'month' });
    expect(calls).toHaveLength(0);
  });

  it('ohne Budget → blocked_missing_budget; ohne Zugangsdaten → blocked_missing_credentials', async () => {
    const { transport, calls } = mockTransport([]);
    expect((await new DataForSeoAdapter(CREDS, null, { transport }).keywordData([kw('a')])).status).toBe('blocked_missing_budget');
    expect((await new DataForSeoAdapter(CREDS, { maxUsdPerRun: 0, maxUsdPerMonth: 1, spentUsdThisMonth: 0 }, { transport }).keywordData([kw('a')])).status).toBe('blocked_missing_budget');
    expect((await new DataForSeoAdapter({ login: 'x' }, BUDGET, { transport }).keywordData([kw('a')]))).toMatchObject({ status: 'blocked_missing_credentials', missing: ['DATAFORSEO_PASSWORD'] });
    expect(calls).toHaveLength(0);
  });

  it('ohne Transport → Fehler, kein globales fetch', async () => {
    const r = await new DataForSeoAdapter(CREDS, BUDGET).keywordData([kw('a')]);
    expect(r.status).toBe('error');
  });
});

describe('DataForSEO SERP (Mock-Transport)', () => {
  it('Erfolg: Snapshot mit Zeitpunkt, Standort, Gerät, Quelle, Local Pack, Anzeigen', async () => {
    const { a, calls } = adapter([{ status: 200, body: serpOk }]);
    const r = await a.serp(serpQ('mobile'));
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    expect(calls[0].url).toBe(`https://api.dataforseo.com${DATAFORSEO_ENDPOINTS.serpOrganicLiveAdvanced}`);
    expect(calls[0].body).toEqual([{ keyword: 'entrümpelung testort', location_code: 1000001, language_code: 'de', device: 'mobile', depth: 10 }]);
    const s = r.data;
    expect(s).toMatchObject({ device: 'mobile', location: LOC, depth: 10, collectedAt: FIXED_NOW.toISOString(), source: 'dataforseo:serp/google/organic' });
    expect(s.organic).toEqual([
      { rank: 1, rankAbsolute: 3, url: 'https://a.example.de/', domain: 'a.example.de', title: 'Treffer A' },
      { rank: 2, rankAbsolute: 4, url: 'https://b.example.de/x', domain: 'b.example.de', title: 'Treffer B' },
    ]);
    expect(s.items).toHaveLength(4); // Element ohne type wird übersprungen
    expect(s.hasLocalPack).toMatchObject({ state: 'known', value: true });
    expect(s.adsCount).toMatchObject({ state: 'known', value: 1 });
    expect(r.costs?.[0]).toMatchObject({ reservedUsd: 0.002, chargedUsd: 0.002, basis: 'response' });
  });

  it('Desktop und Mobil: zwei getrennte Requests und Snapshots', async () => {
    const { a, calls } = adapter([{ status: 200, body: serpOk }, { status: 200, body: serpOk }]);
    const { desktop, mobile } = await a.serpDesktopAndMobile({ keyword: 'entrümpelung testort', location: LOC, languageCode: 'de' });
    expect(calls.map((c) => (c.body as Array<{ device: string }>)[0].device)).toEqual(['desktop', 'mobile']);
    expect(desktop.status === 'ok' && desktop.data.device).toBe('desktop');
    expect(mobile.status === 'ok' && mobile.data.device).toBe('mobile');
  });

  it('depth > 10 wird explizit in die Reservierung eingerechnet', async () => {
    const { a } = adapter([], {}, { maxUsdPerRun: 0.005, maxUsdPerMonth: 1, spentUsdThisMonth: 0 });
    const r = await a.serp(serpQ('desktop', 30));
    expect(r).toMatchObject({ status: 'budget_exceeded', requiredUsd: 0.006 });
  });

  it('ohne verifizierte SERP-Preisannahme → kein Request (fail-closed)', async () => {
    const { a, calls } = adapter([], { prices: { serpOrganicLiveAdvancedUsdPer10Results: null } });
    const r = await a.serp(serpQ('desktop'));
    expect(r.status).toBe('error');
    expect(calls).toHaveLength(0);
  });

  it('ungültige depth / leeres Keyword → invalid_request', async () => {
    const { a, calls } = adapter([]);
    expect((await a.serp(serpQ('desktop', 0))).status).toBe('invalid_request');
    expect((await a.serp({ ...serpQ('desktop'), keyword: '' })).status).toBe('invalid_request');
    expect(calls).toHaveLength(0);
  });

  it('Ergebnis ohne result → Fehler, keine erfundenen Werte', async () => {
    const { a } = adapter([{ status: 200, body: { status_code: 20000, cost: 0.002, tasks: [{ status_code: 20000, result: null }] } }]);
    const r = await a.serp(serpQ('desktop'));
    expect(r.status).toBe('error');
    expect(r.costs?.[0].chargedUsd).toBe(0.002);
  });
});

describe('Drossel und Budget-Ledger', () => {
  it('Mindestabstand zwischen Requests (Rate-Limit) wird eingehalten', async () => {
    let t = 0;
    const sleeps: number[] = [];
    const ok = { status: 200, body: { status_code: 20000, cost: 0.002, tasks: [{ status_code: 20000, result: [{ items: [] }] }] } };
    const { transport } = mockTransport([ok, ok]);
    const a = new DataForSeoAdapter(CREDS, BUDGET, {
      transport,
      minIntervalMs: 5_000,
      now: () => new Date(t),
      sleep: async (ms) => {
        sleeps.push(ms);
        t += ms;
      },
      prices: { serpOrganicLiveAdvancedUsdPer10Results: 0.002 },
    });
    await a.serpDesktopAndMobile({ keyword: 'k', location: LOC, languageCode: 'de' });
    expect(sleeps).toEqual([5_000]);
  });

  it('Reservierung wird mit tatsächlichem Betrag abgerechnet', () => {
    const l = new BudgetLedger({ maxUsdPerRun: 1, maxUsdPerMonth: 10, spentUsdThisMonth: 0 });
    const r = l.reserve(0.09);
    expect(r.ok).toBe(true);
    expect(l.committedUsd).toBe(0.09);
    if (r.ok) l.settle(r.reservation, 0.075);
    expect(l.spentUsd).toBe(0.075);
    expect(l.committedUsd).toBe(0.075);
    if (r.ok) expect(() => l.settle(r.reservation, 0)).toThrow();
  });
});

describe('Browser-Trennung', () => {
  it('UI importiert nur providers/status, nie den Adapter', () => {
    const page = readFileSync(resolve(__dirname, '../../src/features/local-growth/LocalGrowthPage.tsx'), 'utf8');
    const index = readFileSync(resolve(__dirname, '../../src/lib/local-growth/index.ts'), 'utf8');
    expect(page).toContain("providers/status'");
    expect(page).not.toMatch(/providers\/(dataforseo|transport|budget)/);
    expect(index).not.toMatch(/from '\.\/providers/);
  });
});

describe('Verifizierte Preise (E-LG-8) und depth-Berechnung', () => {
  it('Defaults tragen Herkunftsnachweis und sind nicht mehr null', () => {
    expect(DATAFORSEO_DEFAULT_PRICES).toEqual({
      keywordSearchVolumeLiveUsdPerRequest: 0.09,
      serpOrganicLiveAdvancedUsdPer10Results: 0.002,
    });
    expect(DATAFORSEO_PRICE_EVIDENCE.keywordSearchVolumeLive.source).toBe('https://dataforseo.com/pricing/keywords-data/google-ads');
    expect(DATAFORSEO_PRICE_EVIDENCE.serpOrganicLiveAdvanced.source).toBe('https://dataforseo.com/pricing/serp/google-organic-serp-api');
  });

  it('SERP: ceil(depth/10) × 0,002 USD', () => {
    expect(estimateSerpCostUsd(1)).toBe(0.002);
    expect(estimateSerpCostUsd(10)).toBe(0.002);
    expect(estimateSerpCostUsd(11)).toBe(0.004);
    expect(estimateSerpCostUsd(30)).toBe(0.006);
    expect(estimateSerpCostUsd(700)).toBe(0.14);
    for (const bad of [0, -1, 1.5, 701, Number.NaN]) expect(estimateSerpCostUsd(bad)).toBeNull();
    expect(estimateSerpCostUsd(10, { ...DATAFORSEO_DEFAULT_PRICES, serpOrganicLiveAdvancedUsdPer10Results: null })).toBeNull();
  });

  it('Keywords: je angefangene 1.000 Keywords ein Task à 0,09 USD', () => {
    expect(estimateKeywordCostUsd(1)).toBe(0.09);
    expect(estimateKeywordCostUsd(1000)).toBe(0.09);
    expect(estimateKeywordCostUsd(1001)).toBe(0.18);
    expect(estimateKeywordCostUsd(0)).toBeNull();
  });

  it('SERP mit Default-Preis reserviert depth-genau (ohne explizite Preisoption)', async () => {
    const { transport, calls } = mockTransport([]);
    const a = new DataForSeoAdapter(CREDS, { maxUsdPerRun: 0.005, maxUsdPerMonth: 1, spentUsdThisMonth: 0 }, { transport, minIntervalMs: 0 });
    expect(await a.serp(serpQ('mobile', 21))).toMatchObject({ status: 'budget_exceeded', requiredUsd: 0.006 });
    expect(calls).toHaveLength(0);
  });

  it('Suchoperatoren (5-facher Preis) → invalid_request, kein Request', async () => {
    const { a, calls } = adapter([]);
    for (const keyword of ['site:example.org entrümpelung', 'intitle:test', '"entrümpelung erfurt"', 'a -inurl:x']) {
      expect((await a.serp({ ...serpQ('desktop'), keyword })).status).toBe('invalid_request');
    }
    expect(hasSearchOperator('entrümpelung erfurt')).toBe(false);
    // fail-closed: jeder Doppelpunkt gilt als möglicher Operator
    expect(hasSearchOperator('dach: reinigung')).toBe(true);
    expect(hasSearchOperator('c++ kurs erfurt')).toBe(false);
    expect(hasSearchOperator('50% rabatt reinigung')).toBe(false);
    expect(calls).toHaveLength(0);
  });
});

describe('Suchoperatoren: kodierte und weitere Formen (Copilot-Review #2690)', () => {
  it.each([
    'site%3Aexample.org%20reinigung',
    'site%3aexample.org+reinigung',
    'site%253Aexample.org',
    'link:example.org',
    'id:example.org',
    'definition:reinigung',
    'info:example.org',
    'inanchor:reinigung',
    'allinurl:reinigung',
    'reinigung+filetype%3Apdf',
    '%22entr%C3%BCmpelung%20erfurt%22',
    'reinigung «erfurt»',
  ])('%s → abgewiesen, kein Request', async (keyword) => {
    expect(hasSearchOperator(keyword)).toBe(true);
    const { a, calls } = adapter([]);
    expect((await a.serp({ ...serpQ('desktop'), keyword })).status).toBe('invalid_request');
    expect(calls).toHaveLength(0);
  });

  it('dekodiert wie der Provider: %xx und +', () => {
    expect(decodeProviderKeyword('entr%C3%BCmpelung+erfurt')).toBe('entrümpelung erfurt');
    expect(decodeProviderKeyword('site%253A')).toBe('site:');
  });
});
