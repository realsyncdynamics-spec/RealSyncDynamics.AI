// SYNC Local Growth Engine — Arbeitsbereich /app/local-growth (Vorschau, MVP).
//
// Was echt funktioniert: Katalog (48 Leistungen × 42 Orte), Opportunity-
// Scoring mit ehrlicher Spanne, Wirtschaftlichkeitsrechner (§18).
// Was blockiert ist: Marktdaten (DataForSEO u. a.) — ohne serverseitige
// Zugangsdaten und Budget-Freigabe gibt es keine Werte. Unbekannt bleibt
// „unbekannt“, nie 0. Keine Datenbank, keine Schreibzugriffe.
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, MapPin } from 'lucide-react';
import {
  CLASS_LABELS,
  DEFAULT_ECONOMICS_INPUT,
  ECONOMICS_DISCLAIMER,
  LOCAL_CITIES,
  LOCAL_SERVICES,
  REVENUE_MODEL_LABELS,
  SCENARIO_FACTORS,
  THEORETICAL_AD_VALUE_NOTE,
  allUnknownCriteria,
  buildKeywordCombinations,
  calculateScenarios,
  risksForService,
  scoreOpportunity,
  type EconomicsInput,
  type RevenueModel,
  type ScenarioId,
} from '../../lib/local-growth';
import { DATAFORSEO_BROWSER_STATUS } from '../../lib/local-growth/providers/status';

const eur = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const num = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });

const DATA_SOURCES: ReadonlyArray<{ name: string; purpose: string; missing: string }> = [
  { name: 'DataForSEO', purpose: 'Suchvolumen, CPC, Keyword Difficulty, SERP', missing: DATAFORSEO_BROWSER_STATUS.missing.join(', ') },
  { name: 'Google Search Console', purpose: 'Impressionen, Klicks, Indexierung eigener Seiten', missing: 'OAuth-Verbindung, verifizierte Property' },
  { name: 'Bing Webmaster Tools', purpose: 'Indexierung und Suchanfragen (Bing)', missing: 'API-Schlüssel, verifizierte Website' },
  { name: 'OpenStreetMap / Overpass', purpose: 'Regionale Strukturdaten, Anbieterdichte', missing: 'Serverseitiger Abruf mit Nutzungsregeln (noch nicht gebaut)' },
];

export function LocalGrowthPage() {
  return (
    <div className="min-h-screen bg-obsidian-950 text-titanium-100" data-testid="local-growth-page">
      <header className="flex h-14 items-center justify-between border-b border-titanium-900 bg-obsidian-900 px-4">
        <div className="flex items-center gap-3">
          <Link to="/app/dashboard" aria-label="Zurück zum Dashboard" className="p-1.5 text-titanium-400 hover:bg-obsidian-800 hover:text-titanium-200">
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <MapPin className="h-4 w-4 text-security-400" aria-hidden="true" />
          <h1 className="font-display text-sm font-semibold tracking-tight text-titanium-50">Local Growth Engine</h1>
          <span className="border border-titanium-700 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-titanium-400">In Entwicklung</span>
        </div>
      </header>
      <main className="mx-auto max-w-6xl space-y-10 px-4 py-6 sm:px-6">
        <p className="max-w-3xl text-sm text-titanium-300">
          Regionale Marktchancen für lokale Dienstleistungen bewerten und wirtschaftlich durchrechnen. Ohne angebundene
          Datenquellen sind alle Marktwerte <span className="font-mono">unbekannt</span> — sie werden nicht geschätzt und nicht als 0 gezählt.
        </p>
        <SourcesSection />
        <CalculatorSection />
        <CatalogSection />
      </main>
    </div>
  );
}

function SectionTitle({ id, children }: { id: string; children: string }) {
  return <h2 id={id} className="mb-3 font-mono text-[11px] uppercase tracking-wider text-titanium-400">{children}</h2>;
}

function SourcesSection() {
  return (
    <section aria-labelledby="lg-quellen">
      <SectionTitle id="lg-quellen">Datenquellen</SectionTitle>
      <ul className="grid gap-2 sm:grid-cols-2">
        {DATA_SOURCES.map((s) => (
          <li key={s.name} className="border border-titanium-800 px-4 py-3" data-testid="lg-source">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm text-titanium-100">{s.name}</p>
              <span className="border border-risk-high px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-risk-high">Blockiert</span>
            </div>
            <p className="mt-1 text-xs text-titanium-400">{s.purpose}</p>
            <p className="mt-1 font-mono text-[10px] text-titanium-500">Fehlt: {s.missing}</p>
          </li>
        ))}
      </ul>
      <button
        type="button"
        disabled
        className="mt-3 cursor-not-allowed border border-titanium-800 px-3 py-1.5 font-mono text-[11px] text-titanium-600"
        aria-describedby="lg-abruf-grund"
      >
        Keyword-Daten abrufen
      </button>
      <p id="lg-abruf-grund" className="mt-1 font-mono text-[10px] text-titanium-500">
        Deaktiviert: serverseitige Abfrage implementiert, aber nicht aktiv — Migration nicht angewendet, Function nicht
        deployt, Zugangsdaten und Budget nicht gesetzt.
      </p>
    </section>
  );
}

type NumField = Exclude<keyof EconomicsInput, 'model'>;
const FIELDS: ReadonlyArray<{ key: NumField; label: string; pct?: boolean; group: 'markt' | 'erloes' | 'kosten' }> = [
  { key: 'monthlySearchVolume', label: 'Suchvolumen / Monat', group: 'markt' },
  { key: 'trafficShare', label: 'Erreichbarer Traffic-Anteil', pct: true, group: 'markt' },
  { key: 'conversionRate', label: 'Conversion Rate', pct: true, group: 'markt' },
  { key: 'qualificationRate', label: 'Anteil qualifizierter Leads', pct: true, group: 'markt' },
  { key: 'closeRate', label: 'Abschlussquote', pct: true, group: 'markt' },
  { key: 'leadPrice', label: 'Lead-Preis (€)', group: 'erloes' },
  { key: 'avgOrderValue', label: 'Ø Auftragswert (€)', group: 'erloes' },
  { key: 'commissionRate', label: 'Provisionssatz', pct: true, group: 'erloes' },
  { key: 'monthlyRent', label: 'Monatsmiete (€)', group: 'erloes' },
  { key: 'hostingPerMonth', label: 'Hosting (€/Monat)', group: 'kosten' },
  { key: 'domainPerYear', label: 'Domain (€/Jahr)', group: 'kosten' },
  { key: 'aiPerMonth', label: 'KI-Kosten (€/Monat)', group: 'kosten' },
  { key: 'maintenancePerMonth', label: 'Wartung (€/Monat)', group: 'kosten' },
  { key: 'researchOneTime', label: 'Recherche (€ einmalig)', group: 'kosten' },
  { key: 'salesOneTime', label: 'Vertrieb (€ einmalig)', group: 'kosten' },
  { key: 'rampMonths', label: 'Anlaufphase (Monate)', group: 'kosten' },
];

function CalculatorSection() {
  const [input, setInput] = useState<EconomicsInput>(DEFAULT_ECONOMICS_INPUT);
  const result = useMemo(() => {
    try {
      return { ok: true as const, scenarios: calculateScenarios(input) };
    } catch (e) {
      return { ok: false as const, message: e instanceof Error ? e.message : 'Ungültige Eingabe' };
    }
  }, [input]);

  const setNum = (key: NumField, pct: boolean | undefined, raw: string) => {
    const n = raw === '' ? 0 : Number(raw.replace(',', '.'));
    setInput((prev) => ({ ...prev, [key]: pct ? n / 100 : n }));
  };

  return (
    <section aria-labelledby="lg-rechner">
      <SectionTitle id="lg-rechner">Wirtschaftlichkeitsrechner</SectionTitle>
      <p className="mb-3 font-mono text-[10px] text-titanium-500">{ECONOMICS_DISCLAIMER}</p>
      <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
        <form className="space-y-3" onSubmit={(e) => e.preventDefault()} aria-label="Annahmen">
          <label className="block text-xs text-titanium-300">
            Geschäftsmodell
            <select
              value={input.model}
              onChange={(e) => setInput((p) => ({ ...p, model: e.target.value as RevenueModel }))}
              className="mt-1 block w-full border border-titanium-800 bg-obsidian-900 px-2 py-1.5 text-sm text-titanium-100"
            >
              {(Object.keys(REVENUE_MODEL_LABELS) as RevenueModel[]).map((m) => (
                <option key={m} value={m}>{REVENUE_MODEL_LABELS[m]}</option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            {FIELDS.map((f) => (
              <label key={f.key} className="block text-[11px] text-titanium-400">
                {f.label}{f.pct ? ' (%)' : ''} <span className="font-mono text-[9px] uppercase text-titanium-600">Annahme</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={f.pct ? 100 : undefined}
                  step="any"
                  value={f.pct ? Math.round(input[f.key] * 10000) / 100 : input[f.key]}
                  onChange={(e) => setNum(f.key, f.pct, e.target.value)}
                  className="mt-1 block w-full border border-titanium-800 bg-obsidian-900 px-2 py-1 font-mono text-sm text-titanium-100"
                  data-testid={`lg-input-${f.key}`}
                />
              </label>
            ))}
          </div>
        </form>
        <div>
          {result.ok ? <ScenarioTable scenarios={result.scenarios} /> : (
            <p role="alert" className="border border-risk-high px-3 py-2 text-sm text-risk-high">{result.message}</p>
          )}
          <p className="mt-3 font-mono text-[10px] text-titanium-500">
            Szenarien: Traffic-Anteil, Conversion und Abschlussquote × {SCENARIO_FACTORS.pessimistisch} / {SCENARIO_FACTORS.realistisch} / {SCENARIO_FACTORS.optimistisch} (Annahme).
          </p>
          <p className="mt-1 font-mono text-[10px] text-titanium-500">{THEORETICAL_AD_VALUE_NOTE}</p>
        </div>
      </div>
    </section>
  );
}

function ScenarioTable({ scenarios }: { scenarios: ReturnType<typeof calculateScenarios> }) {
  const ids = Object.keys(scenarios) as ScenarioId[];
  const rows: ReadonlyArray<[string, (r: (typeof scenarios)[ScenarioId]) => string]> = [
    ['Besucher / Monat', (r) => num.format(r.visitors)],
    ['Anfragen / Monat', (r) => num.format(r.inquiries)],
    ['Qualifizierte Leads', (r) => num.format(r.qualifiedLeads)],
    ['Gewonnene Aufträge', (r) => num.format(r.wonOrders)],
    ['Umsatz / Monat', (r) => eur.format(r.revenue)],
    ['Laufende Kosten / Monat', (r) => eur.format(r.monthlyCosts)],
    ['Deckungsbeitrag / Monat', (r) => eur.format(r.contribution)],
    ['Kapitalbedarf', (r) => eur.format(r.capitalRequirement)],
    ['Amortisation', (r) => (r.paybackMonths === null ? 'keine' : `${num.format(r.paybackMonths)} Monate`)],
    ['Kosten je Lead', (r) => (r.costPerLead === null ? '—' : eur.format(r.costPerLead))],
    ['Kosten je Auftrag', (r) => (r.costPerOrder === null ? '—' : eur.format(r.costPerOrder))],
  ];
  return (
    <table className="w-full border border-titanium-800 text-sm" data-testid="lg-scenarios">
      <thead>
        <tr className="border-b border-titanium-800 font-mono text-[10px] uppercase tracking-wider text-titanium-400">
          <th className="px-3 py-2 text-left">Kennzahl</th>
          {ids.map((id) => <th key={id} className="px-3 py-2 text-right">{id}</th>)}
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, fmt]) => (
          <tr key={label} className="border-b border-titanium-900">
            <td className="px-3 py-1.5 text-titanium-300">{label}</td>
            {ids.map((id) => <td key={id} className="px-3 py-1.5 text-right font-mono text-titanium-100">{fmt(scenarios[id])}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function CatalogSection() {
  const [cityId, setCityId] = useState(LOCAL_CITIES.find((c) => c.pilotRegion)?.id ?? LOCAL_CITIES[0].id);
  const comboCount = useMemo(() => buildKeywordCombinations().length, []);
  const rows = useMemo(
    () => LOCAL_SERVICES.map((svc) => ({
      svc,
      score: scoreOpportunity({
        criteria: allUnknownCriteria('Keine Marktdaten (Datenquelle blockiert)'),
        gates: { legal: 'offen', technical: 'offen' },
        risks: risksForService(svc),
      }),
    })),
    [],
  );
  const city = LOCAL_CITIES.find((c) => c.id === cityId)!;

  return (
    <section aria-labelledby="lg-katalog">
      <SectionTitle id="lg-katalog">Nischen- und Standortkatalog</SectionTitle>
      <p className="mb-3 text-xs text-titanium-400">
        {LOCAL_SERVICES.length} Leistungen × {LOCAL_CITIES.length} Orte = {comboCount.toLocaleString('de-DE')} primäre Keyword-Kombinationen.
        Punktzahlen erscheinen als Spanne, solange Kriterien unbekannt sind. Eine Klasse A–D gibt es erst, wenn fehlende Daten sie nicht mehr ändern können — sonst „Daten unzureichend“.
      </p>
      <label className="mb-3 block max-w-xs text-xs text-titanium-300">
        Ort
        <select value={cityId} onChange={(e) => setCityId(e.target.value)} className="mt-1 block w-full border border-titanium-800 bg-obsidian-900 px-2 py-1.5 text-sm text-titanium-100" data-testid="lg-city">
          {LOCAL_CITIES.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.state}){c.pilotRegion ? ' · Pilotregion' : ''}</option>)}
        </select>
      </label>
      <div className="overflow-x-auto">
        <table className="w-full border border-titanium-800 text-sm" data-testid="lg-catalog">
          <thead>
            <tr className="border-b border-titanium-800 font-mono text-[10px] uppercase tracking-wider text-titanium-400">
              <th className="px-3 py-2 text-left">Keyword</th>
              <th className="px-3 py-2 text-right">Suchvolumen</th>
              <th className="px-3 py-2 text-right">CPC</th>
              <th className="px-3 py-2 text-right">Punkte</th>
              <th className="px-3 py-2 text-left">Klasse</th>
              <th className="px-3 py-2 text-left">Prüfhinweise</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ svc, score }) => (
              <tr key={svc.id} className="border-b border-titanium-900 align-top">
                <td className="px-3 py-1.5 text-titanium-100">{svc.label} {city.name}</td>
                <td className="px-3 py-1.5 text-right font-mono text-titanium-500">unbekannt</td>
                <td className="px-3 py-1.5 text-right font-mono text-titanium-500">unbekannt</td>
                <td className="px-3 py-1.5 text-right font-mono text-titanium-300">{score.min}–{score.max}</td>
                <td className="px-3 py-1.5 font-mono text-titanium-300" title={CLASS_LABELS[score.cls]}>{score.cls === 'INSUFFICIENT' ? CLASS_LABELS.INSUFFICIENT : score.cls}</td>
                <td className="px-3 py-1.5 text-[11px] text-titanium-400">
                  {svc.risk.length === 0 ? '—' : svc.risk.map((r) => RISK_LABELS[r]).join(' · ')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 font-mono text-[10px] text-titanium-500">
        Klassen ohne rechtliche und technische Freigabe höchstens C. Prüfhinweise sind keine rechtliche Bewertung.
      </p>
    </section>
  );
}

const RISK_LABELS = {
  possibly_licensed_trade: 'ggf. zulassungspflichtig',
  special_permit: 'Sachkunde/Genehmigung prüfen',
  consumer_protection: 'Verbraucherschutz',
  abuse_prone: 'missbrauchsanfällig',
} as const;
