// Gemeinsamer Zugang für Edge Functions, die KI-Aufrufe für einen bereits
// geprüften Mandanten über den ai-gateway schicken (M1 CP-03), statt einen
// LLM-Provider direkt aufzurufen. Damit gelten für sie dieselben Kontrollen
// wie für jeden Gateway-Aufruf: PDP, Evidence (ai_evidence_events),
// Vorab-Kontingentprüfung, Buchung (usage_events), Rate-Limit, EU-lokaler
// Provider.
//
// Zwei Zugänge — beide vorhandene Pfade des Gateways, kein neuer:
//   - Nutzerkontext: der Nutzer-JWT des Aufrufers wird durchgereicht
//     (wie classify-document). Der Gateway prüft Identität und
//     Mitgliedschaft selbst noch einmal (requireAuthAndTenant).
//   - Kein Nutzer (Cron): Service-Pfad über internalGatewayConfig mit
//     signierter Tenant-Bestätigung (MP-0). Fehlen die Secrets, lehnt der
//     Gateway mandantengebundene Aufrufe ab — kein Rückfall auf einen
//     Direktaufruf.
//
// Keine Deno-/jsr-Importe: `env` wird injiziert (vitest-importierbar).

import { AiGatewayEdgeClient, AiGatewayEdgeError, type EdgeClientConfig } from './edgeClient.ts';
import { internalGatewayConfig } from './internalClient.ts';
import { MAX_TIMEOUT_MS } from './access.ts';

/**
 * Provider-Timeout (`timeout_ms`) für die umgestellten Aufrufer (CP-03).
 * Ohne Angabe greift im Gateway der Router-/Adapter-Default von 8 s
 * (router.ts DEFAULTS.timeoutMs, lmStudioAdapter.ts) — zu kurz für 1.000–
 * 2.000 Ausgabe-Tokens auf einem lokalen Modell. 90 s ist die Obergrenze des
 * Gateways (access.ts MAX_TIMEOUT_MS) und derselbe Wert wie beim App-Builder
 * (src/features/app-builder/gateway.ts BUILDER_TIMEOUT_MS) und beim
 * Frontend-Default für Qualitätsaufrufe (src/core/ai-gateway/gateway.ts).
 */
export const TENANT_GATEWAY_PROVIDER_TIMEOUT_MS = MAX_TIMEOUT_MS;

/**
 * Client-Timeout des Aufrufers: Provider-Timeout plus 10 s für PDP, Evidence
 * und Kontingentprüfung, damit der Gateway seine eigene Fehlerantwort
 * (z. B. 503 LOCAL_PROVIDER_UNREACHABLE) liefern kann, bevor der Aufrufer
 * abbricht. Der Edge-Client-Default (30 s) läge unter dem Provider-Timeout.
 */
export const TENANT_GATEWAY_CLIENT_TIMEOUT_MS = TENANT_GATEWAY_PROVIDER_TIMEOUT_MS + 10_000;

export type TenantGatewayAccess =
  | { kind: 'user'; authToken: string }
  | { kind: 'service'; caller: string };

export type TenantGatewayClient =
  | { ok: true; client: AiGatewayEdgeClient }
  | { ok: false; code: 'AI_GATEWAY_NOT_CONFIGURED' | 'AI_GATEWAY_UNAUTHORIZED'; missing: string[] };

/** Bearer-Token aus dem Authorization-Header; '' wenn keiner vorhanden. */
export function bearerToken(headers: Headers): string {
  const raw = headers.get('Authorization') ?? headers.get('authorization') ?? '';
  return raw.startsWith('Bearer ') ? raw.slice(7).trim() : '';
}

export function tenantGatewayClient(
  access: TenantGatewayAccess,
  env: (name: string) => string | undefined,
  opts: {
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    /**
     * Service-Pfad mit Mandant: ohne AI_GATEWAY_TENANT_SIGNING_KEY lehnt der
     * Gateway jeden Aufruf mit 403 ab. Mit true wird das schon hier als
     * fehlende Konfiguration gemeldet (fail-closed, klare Meldung).
     */
    requireTenantAssertion?: boolean;
  } = {},
): TenantGatewayClient {
  const extra: Pick<EdgeClientConfig, 'fetchImpl' | 'timeoutMs'> = {
    ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}),
    ...(opts.timeoutMs ? { timeoutMs: opts.timeoutMs } : {}),
  };

  if (access.kind === 'user') {
    if (!access.authToken) return { ok: false, code: 'AI_GATEWAY_UNAUTHORIZED', missing: ['user session'] };
    const supabaseUrl = env('SUPABASE_URL');
    const apiKey = env('SUPABASE_ANON_KEY');
    const missing = [
      !supabaseUrl ? 'SUPABASE_URL' : null,
      !apiKey ? 'SUPABASE_ANON_KEY' : null,
    ].filter((x): x is string => x !== null);
    if (missing.length > 0) return { ok: false, code: 'AI_GATEWAY_NOT_CONFIGURED', missing };
    // Kein internalKey: Nutzerpfad, der Gateway autorisiert über den JWT.
    return { ok: true, client: new AiGatewayEdgeClient({ supabaseUrl: supabaseUrl!, apiKey: apiKey!, authToken: access.authToken, ...extra }) };
  }

  const cfg = internalGatewayConfig(access.caller, env);
  const missing = cfg.ok ? [] : [...cfg.missing];
  if (opts.requireTenantAssertion && !env('AI_GATEWAY_TENANT_SIGNING_KEY')) missing.push('AI_GATEWAY_TENANT_SIGNING_KEY');
  if (!cfg.ok || missing.length > 0) return { ok: false, code: 'AI_GATEWAY_NOT_CONFIGURED', missing };
  return { ok: true, client: new AiGatewayEdgeClient({ ...cfg.config, ...extra }) };
}

// ── Fehlerantworten für Nutzer (Blocker 7) ───────────────────────────

export interface GatewayFailure {
  status: number;
  code: string;
  /** Nutzerverständlich, ohne interne Details (Hosts, Secrets, Stacktraces). */
  message: string;
}

/** Nutzertexte je Gateway-Code. Unbekannte Codes behalten Status und Code. */
const USER_MESSAGES: Record<string, string> = {
  LOCAL_PROVIDER_UNREACHABLE:
    'Der KI-Dienst (EU-lokal) ist gerade nicht erreichbar. Es gibt bewusst keinen Ausweich-Anbieter. Bitte später erneut versuchen.',
  QUOTA_EXCEEDED: 'Das KI-Kontingent des Arbeitsbereichs ist für diesen Monat aufgebraucht.',
  QUOTA_CHECK_UNAVAILABLE: 'Die Kontingentprüfung ist gerade nicht verfügbar. Bitte später erneut versuchen.',
  EVIDENCE_UNAVAILABLE: 'Der Prüfpfad ist gerade nicht verfügbar; ohne ihn läuft kein KI-Aufruf. Bitte später erneut versuchen.',
  POLICY_UNAVAILABLE: 'Die Richtlinienprüfung ist gerade nicht verfügbar. Bitte später erneut versuchen.',
  POLICY_TIMEOUT: 'Die Richtlinienprüfung hat nicht rechtzeitig geantwortet. Bitte später erneut versuchen.',
  POLICY_UNCLEAR: 'Die Richtlinienprüfung lieferte kein eindeutiges Ergebnis. Der Aufruf wurde nicht ausgeführt.',
  POLICY_BLOCKED: 'Der KI-Aufruf ist durch eine Richtlinie des Arbeitsbereichs gesperrt.',
  APPROVAL_REQUIRED: 'Für diesen KI-Aufruf ist eine Freigabe erforderlich.',
  RATE_LIMITED: 'Zu viele KI-Anfragen in kurzer Zeit. Bitte kurz warten.',
};

export const AI_GATEWAY_NOT_CONFIGURED_MESSAGE =
  'Die KI-Funktion ist auf dem Server nicht eingerichtet. Der Aufruf wurde nicht ausgeführt.';

/**
 * Übersetzt einen Fehler des Gateway-Aufrufs in Status, Code und Nutzertext.
 * Kein Rückfall auf einen anderen Provider (MP-0) — nur eine klare Antwort.
 */
export function describeGatewayFailure(err: unknown): GatewayFailure {
  if (err instanceof AiGatewayEdgeError && err.status >= 400 && err.status < 600) {
    return { status: err.status, code: err.code, message: USER_MESSAGES[err.code] ?? err.message };
  }
  const name = err && typeof err === 'object' ? (err as { name?: unknown }).name : undefined;
  if (name === 'AbortError' || name === 'TimeoutError') {
    return {
      status: 504,
      code: 'AI_GATEWAY_TIMEOUT',
      message: 'Der KI-Dienst hat nicht rechtzeitig geantwortet. Bitte später erneut versuchen.',
    };
  }
  if (err instanceof TypeError) {
    // fetch() selbst gescheitert: Gateway-Function nicht erreichbar.
    return {
      status: 503,
      code: 'AI_GATEWAY_UNREACHABLE',
      message: 'Der KI-Dienst ist gerade nicht erreichbar. Bitte später erneut versuchen.',
    };
  }
  return { status: 502, code: 'AI_GATEWAY_ERROR', message: 'Der KI-Aufruf ist fehlgeschlagen.' };
}

/** Fehler eines Gateway-Aufrufs, bereits in eine Nutzerantwort übersetzt. */
export class GatewayCallFailed extends Error {
  constructor(public readonly failure: GatewayFailure) {
    super(failure.message);
    this.name = 'GatewayCallFailed';
  }
}

/**
 * Führt genau den Gateway-Aufruf aus und übersetzt seine Fehler
 * (describeGatewayFailure). Andere Fehler des Aufrufers (DB, Parsing) bleiben
 * so von Gateway-Fehlern unterscheidbar.
 */
export async function callGateway<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    throw new GatewayCallFailed(describeGatewayFailure(e));
  }
}
