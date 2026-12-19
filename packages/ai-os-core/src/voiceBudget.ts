// Akquisitionskosten des Sprach-Onboardings (AP-VOICE-BUDGET-01).
//
// Quelle ist der Budget-Ledger im Worker `vva-onboarding-import` (Repo
// vertical-voice-agent, Durable Object `VoiceBudget`): GET /voice/budget und
// POST /voice/budget/kill, beide mit `Authorization: Bearer VOICE_ADMIN_TOKEN`.
// Das AI-OS ruft sie nur serverseitig aus `ai-os-control` auf; der Token bleibt
// ein Function-Secret und erreicht nie den Browser.
//
// Diese Datei prüft die Konfiguration und reduziert die Antwort des Workers auf
// eine feste Feldliste (keine durchgereichten Fremdfelder). Getrennt von
// Kundenminuten, Mandanten und `tenant_cost_ledger`: Akquisitionskosten sind
// Betreiberkosten, keine Kundenabrechnung.

export interface VoiceBudgetConfig {
  baseUrl: string;
  token: string;
}

export type VoiceBudgetConfigResult = { ok: true; config: VoiceBudgetConfig } | { ok: false; message: string };

export const VOICE_BUDGET_NOT_CONFIGURED_MESSAGE =
  'Sprach-Onboarding nicht verbunden. Benötigt werden die Supabase-Function-Secrets VVA_ONBOARDING_URL (https-Adresse des Workers vva-onboarding-import) und VVA_VOICE_ADMIN_TOKEN (gleicher Wert wie VOICE_ADMIN_TOKEN im Worker).';

/** Liest die Konfiguration; nur https ohne Pfad, Abfrage oder Zugangsdaten. */
export function voiceBudgetConfig(get: (name: string) => string | undefined): VoiceBudgetConfigResult {
  const raw = (get('VVA_ONBOARDING_URL') ?? '').trim().replace(/\/+$/, '');
  const token = (get('VVA_VOICE_ADMIN_TOKEN') ?? '').trim();
  if (!raw || !token) return { ok: false, message: VOICE_BUDGET_NOT_CONFIGURED_MESSAGE };
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, message: 'VVA_ONBOARDING_URL ist keine gültige Adresse.' };
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || (url.pathname !== '/' && url.pathname !== '')) {
    return { ok: false, message: 'VVA_ONBOARDING_URL muss eine https-Adresse ohne Pfad sein.' };
  }
  return { ok: true, config: { baseUrl: url.origin, token } };
}

export interface VoicePeriodView {
  date: string;
  sessions: number;
  anonymous: number;
  verified: number;
  aborted: number;
  refused: number;
  released: number;
  voiceMinutes: number;
  billedMinutes: number;
  /** Schätzung: gemessene Dauer × Listenpreis (angefangene Minute voll). */
  estimatedCostEur: number | null;
  /** Laufende Reservierungen (noch nicht abgerechnet). */
  reservedCostEur: number | null;
  /** Unklare Abrechnungen, zum Höchstbetrag angerechnet. */
  unreconciledCostEur: number | null;
  costPerSessionEur: number | null;
  /** Tatsächlich vom Anbieter abgerechnet — bis zum Rechnungsabgleich immer null. */
  providerBilledEur: number | null;
  budgetEur: number | null;
  remainingEur: number | null;
  warnLevel: number;
}

export interface VoiceBudgetView {
  configured: boolean;
  voiceEnabled: boolean;
  killSwitch: { active: boolean; at: string | null };
  day: VoicePeriodView;
  month: VoicePeriodView;
  openReservationsEur: number | null;
  unreconciledCount: number;
  costBasis: { usdPerMinute: number; usdPerEur: number; note: string } | null;
  freeSeconds: number | null;
  verifiedSeconds: number | null;
  notTracked: string[];
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const numOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown, max = 40): string => (typeof v === 'string' ? v.slice(0, max) : '');

function period(raw: unknown): VoicePeriodView {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    date: str(p.date, 10),
    sessions: num(p.sessions),
    anonymous: num(p.anonymous),
    verified: num(p.verified),
    aborted: num(p.aborted),
    refused: num(p.refused),
    released: num(p.released),
    voiceMinutes: num(p.voice_minutes),
    billedMinutes: num(p.billed_minutes),
    estimatedCostEur: numOrNull(p.estimated_cost_eur),
    reservedCostEur: numOrNull(p.reserved_cost_eur),
    unreconciledCostEur: numOrNull(p.unreconciled_cost_eur),
    costPerSessionEur: numOrNull(p.cost_per_session_eur),
    providerBilledEur: numOrNull(p.provider_billed_eur),
    budgetEur: numOrNull(p.budget_eur),
    remainingEur: numOrNull(p.remaining_eur),
    warnLevel: num(p.warn_level),
  };
}

/** Bericht des Workers → feste Feldliste. Unerwartete Form → null (fail-closed in der Anzeige). */
export function parseVoiceBudgetReport(raw: unknown): VoiceBudgetView | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.ok !== true || r.category !== 'acquisition') return null;
  const kill = (r.kill_switch && typeof r.kill_switch === 'object' ? r.kill_switch : {}) as Record<string, unknown>;
  const basis = r.cost_basis && typeof r.cost_basis === 'object' ? (r.cost_basis as Record<string, unknown>) : null;
  return {
    configured: r.configured === true,
    voiceEnabled: r.voice_enabled === true,
    killSwitch: {
      active: kill.active === true,
      at: typeof kill.at === 'number' && Number.isFinite(kill.at) ? new Date(kill.at).toISOString() : null,
    },
    day: period(r.day),
    month: period(r.month),
    openReservationsEur: numOrNull(r.open_reservations_eur),
    unreconciledCount: Array.isArray(r.unreconciled) ? r.unreconciled.length : 0,
    costBasis: basis
      ? { usdPerMinute: num(basis.usd_per_minute), usdPerEur: num(basis.usd_per_eur), note: str(basis.note, 300) }
      : null,
    freeSeconds: numOrNull(r.free_seconds),
    verifiedSeconds: numOrNull(r.verified_seconds),
    notTracked: Array.isArray(r.not_tracked) ? r.not_tracked.filter((x): x is string => typeof x === 'string').map((x) => x.slice(0, 80)).slice(0, 10) : [],
  };
}

/** Fehlercodes des Workers → kurze deutsche Meldung (ohne Details aus der Antwort). */
export function voiceBudgetError(status: number): string {
  if (status === 401) return 'Der Worker lehnt den Admin-Token ab (VVA_VOICE_ADMIN_TOKEN prüfen).';
  if (status === 404) return 'Der Worker hat keinen Admin-Token konfiguriert (VOICE_ADMIN_TOKEN fehlt).';
  if (status === 503) return 'Der Budget-Ledger des Workers ist nicht erreichbar.';
  return `Unerwartete Antwort des Workers (HTTP ${status}).`;
}
