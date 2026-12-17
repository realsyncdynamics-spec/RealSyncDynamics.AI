// Request-Handler des ai-gateway. index.ts verdrahtet die echten
// Abhängigkeiten (Deno.env, requireAuthAndTenant, gateFeature, Provider-
// Gateway, PDP); Tests injizieren Fakes. Keine Deno-/jsr-Importe hier, damit
// der Handler vitest-importierbar bleibt (test/edge/ai-gateway-auth.test.ts).
//
// Sicherheitsrelevante Reihenfolge (P0-Härtung, siehe PR-Text):
//   1. Body parsen (400) — keine Provider-/DB-Arbeit
//   2. Principal bestimmen:
//        x-internal-key vorhanden → Service-Pfad (fail-closed, konstante Zeit)
//        sonst                    → requireAuthAndTenant (Nutzer-JWT + Mitglied)
//      Anon-Key / service_role-Bearer / kein Header → 401, fremder Tenant → 403
//   3. Builder: Entitlement siteos.builder (nur feature app_builder_code)
//   4. Politik: Profil-Allowlist, max_tokens-Clamp, system_prompt-Regeln
//   5. Rate-Limit pro Principal (ohne feature) + optional Feature-Bucket
//   5b. Not-Aus je Mandant (M1 CP-02, agent_configuration.enabled) — false →
//      403 AGENT_DISABLED, Lesefehler → 503 KILL_SWITCH_UNAVAILABLE; KEIN PDP,
//      keine Kontingentprüfung, kein Provider; Evidence `ai:call_blocked` mit
//      Grund `kill_switch`. Siehe _shared/agentKillSwitch.ts.
//   6. PDP (PEP) mit Tenant, Provider, Modell und Region — fail-closed (MP-0)
//   6b. Kontingent-Reservierung des Mandanten (M1 CP-01, D2) — atomar in der
//      DB (ai_quota_reserve): Aufrufe +1, Tokens = geschätzte Eingabe +
//      geklemmtes max_tokens. Überschritten → 402 QUOTA_EXCEEDED, Request-ID
//      schon reserviert → 409 DUPLICATE_REQUEST_ID, Prüf-/DB-Fehler → 503
//      QUOTA_CHECK_UNAVAILABLE; in allen Fällen KEIN Provider-Aufruf, Evidence
//      `blocked` an derselben Request-ID. Nach Erfolg settle (tatsächlicher
//      Verbrauch), bei Fehler/Abbruch release — siehe ai-gateway/quota.ts.
//   7. Evidence-Reservierung `ai:call_started` — schlägt sie fehl, KEIN
//      Provider-Aufruf (503 EVIDENCE_UNAVAILABLE) (MP-0)
//   8. Provider, danach Abschluss `ai:call` / `ai:call_failed`. Scheitert der
//      Abschluss, wird das als Alarm geloggt und die Antwort markiert
//      (`x-evidence-status: incomplete` bzw. `evidence_status` im Stream).
//
// Mandant (MP-0): Nutzerpfad aus requireAuthAndTenant, Service-Pfad NUR aus
// einer signierten Tenant-Bestätigung (_shared/aiGateway/serviceTenant.ts).
// Ein tenant_id aus Body/x-tenant-id ohne passende Bestätigung → 403.
//
// Sonderpfad `mode: 'audit_anon'` (öffentlicher Audit-Copilot, ohne Login):
//   Cloudflare Turnstile (fail-closed, vor allem anderen), fester Zweck/
//   Prompt/Profil/Token-Limit, IP-Hash-Rate-Limit ohne Feature,
//   anon_chat_runs-Protokoll fail-closed, audit_id nur als correlation_id
//   (kein Kontext, kein DB-Read), nur EU-lokaler Provider.
//   Siehe _shared/aiGateway/anonAuditCopilot.ts und turnstile.ts.
//
// Cloud-Kette (Anthropic/OpenAI): in KEINEM Pfad (Entscheidung 26.09.).
// index.ts baut den Gateway mit allowCloudFallback=false; `cloud-fallback`
// wird im Nutzer- und im Service-Pfad mit 400 abgelehnt.

import type { AiGatewayRequest, AiGatewayUsage, AiStreamChunk } from '../_shared/aiGateway/types.ts';
import {
  routeOf,
  modelsResponse,
  parseChatRequest,
  formatChatResponse,
  mapInferenceError,
  type OpenAIChatRequest,
} from '../_shared/aiGateway/openaiCompat.ts';
import { isTransportLevelFailure } from '../_shared/aiGateway/router.ts';
import { primaryPolicySource } from '../_shared/aiGateway/pdpGuard.ts';
import { verifyTurnstile } from '../_shared/aiGateway/turnstile.ts';
import {
  decideRateLimit,
  clientIp,
  FEATURE_LIMITS,
  type WindowState,
} from '../_shared/aiGateway/rateLimit.ts';
import {
  applyServicePolicy,
  applyUserPolicy,
  isRejection,
  principalBuckets,
  resolveServiceCaller,
  BUILDER_FEATURE,
  type InternalCaller,
  type RatePrincipal,
  type Rejection,
} from '../_shared/aiGateway/access.ts';
import {
  ANON_AUDIT_OP,
  ANON_FEATURE,
  ANON_LIMITS,
  anonRateKey,
  buildAnonAuditRequest,
  isAnonAuditBody,
  parseAnonAuditBody,
  type AnonAuditLog,
} from '../_shared/aiGateway/anonAuditCopilot.ts';
import {
  buildAiCallEvidenceRow,
  resolveResidencyAndRegion,
  type AiEvidenceEventInsert,
} from '../_shared/aiGateway/callEvidence.ts';
import { serviceTenantFrom, verifyTenantAssertion } from '../_shared/aiGateway/serviceTenant.ts';
import { sha256Hex } from '../_shared/hash.ts';

/** MA-01: KI-Formulierung der Preisrechner-Einleitung (Builder-Funktion). */
export const PRICE_COPY_FEATURE = 'siteos_price_copy';
import {
  IMAGE_FEATURE,
  IMAGE_MAX_BYTES,
  IMAGE_MODEL_PROFILE,
  IMAGE_OP,
  IMAGE_TASK_TYPE,
  ImageProviderError,
  bytesToBase64,
  parseImageRequest,
  sha256HexBytes,
  type ImageProviderLike,
} from '../_shared/aiGateway/imageGeneration.ts';
import {
  AI_IMAGE_DESCRIPTION,
  ImageFormatError,
  embedXmpInJpeg,
} from '../_shared/aiGateway/imageProvenance.ts';
import {
  RESEARCH_FEATURE,
  RESEARCH_MAX_TOKENS,
  RESEARCH_MODEL_PROFILE,
  RESEARCH_OP,
  RESEARCH_SYSTEM_PROMPT,
  RESEARCH_TASK_TYPE,
  SearchProviderError,
  buildResearchInput,
  parseResearchRequest,
  toSources,
  type SearchHit,
  type SearchProviderLike,
} from '../_shared/aiGateway/webResearch.ts';
import { buildCorsHeaders, handleOptions, jsonResponse, jsonError } from '../_shared/gateway.ts';
import { decideKillSwitch, KILL_SWITCH_REASON, type KillSwitchState } from '../_shared/agentKillSwitch.ts';

export type { AiEvidenceEventInsert };
export const corsHeaders = buildCorsHeaders('GET, POST, OPTIONS');

const ALLOWED_OPS = new Set(['health', 'generate', 'extract_json', 'embed', 'stream', IMAGE_OP, RESEARCH_OP]);

// ── Abhängigkeiten ──────────────────────────────────────────────────

/** Strukturelle Teilmenge des Auth-Ergebnisses aus _shared/auth.ts. */
export interface VerifiedAuth {
  user: { id: string };
  tenantId: string;
  // deno-lint-ignore no-explicit-any
  admin: any;
}

export type RequireAuthAndTenant = (
  req: Request,
  clientTenantId: string | null | undefined,
  allowedRoles?: string[],
) => Promise<VerifiedAuth | Response>;

export interface GatewayLike {
  health(): Promise<{ ok: boolean } & Record<string, unknown>>;
  generate(req: AiGatewayRequest): Promise<Record<string, unknown> & { output: unknown }>;
  extractJson(req: AiGatewayRequest): Promise<Record<string, unknown> & { output: unknown }>;
  embed(req: AiGatewayRequest): Promise<Record<string, unknown> & { output: unknown }>;
  generateStream(req: AiGatewayRequest): AsyncIterable<AiStreamChunk>;
}

/**
 * Verbrauchsbuchung pro Mandant (#1646). tenantId kommt ausschließlich aus
 * dem aufgelösten Principal: im Nutzerpfad aus requireAuthAndTenant, im
 * Service-Pfad aus der signierten Tenant-Bestätigung (MP-0). Ohne Mandant
 * wird nichts gebucht.
 */
export interface UsageBooking {
  tenantId: string;
  path: 'user' | 'service';
  userId: string | null;
  internalCaller: InternalCaller | null;
  feature: string;
  route: string;
  /** Summe aus total_tokens bzw. input+output; 0, wenn der Provider nichts meldet. */
  tokens: number;
}

/** Tokens aus einer Provider-Antwort; unbekannt → 0 (keine erfundene Zahl). */
export function usageTokens(usage: AiGatewayUsage | undefined | null): number {
  if (!usage) return 0;
  const total = typeof usage.total_tokens === 'number' && Number.isFinite(usage.total_tokens)
    ? usage.total_tokens
    : (Number.isFinite(usage.input_tokens) ? usage.input_tokens ?? 0 : 0)
      + (Number.isFinite(usage.output_tokens) ? usage.output_tokens ?? 0 : 0);
  return total > 0 ? Math.floor(total) : 0;
}

/** Eingabe der Kontingent-Reservierung VOR dem Provider-Aufruf (M1 CP-01, D2). */
export interface QuotaCheck {
  /** Aus dem Principal (requireAuthAndTenant bzw. signierte Bestätigung), nie aus dem Body. */
  tenantId: string;
  path: 'user' | 'service';
  userId: string | null;
  internalCaller: InternalCaller | null;
  feature: string;
  route: string;
  /** Idempotenzschlüssel der Reservierung (= Request-ID des Prüfpfads). */
  requestId: string;
  /** Zu reservierende Aufrufe (immer 1). */
  calls: number;
  /** Zu reservierende Tokens: geschätzte Eingabe + geklemmtes max_tokens. */
  tokens: number;
}

/** Abrechnung einer Reservierung nach Erfolg: tatsächlicher Verbrauch. */
export interface QuotaSettlement extends UsageBooking {
  requestId: string;
  calls: number;
}

/** Freigabe einer Reservierung bei Fehler/Abbruch (keine Buchung). */
export interface QuotaRelease {
  tenantId: string;
  requestId: string;
  reason: string;
}

/**
 * Router-Default für max_tokens, wenn die Politik keinen Wert setzt
 * (_shared/aiGateway/router.ts DEFAULTS.maxTokens). Nur für die Schätzung.
 */
export const DEFAULT_MAX_OUTPUT_TOKENS = 1200;
/** Zuschlag je Aufruf für Chat-Vorlage/Rollen-Token in der Schätzung. */
export const RESERVATION_OVERHEAD_TOKENS = 32;

/**
 * Token-Reservierung VOR dem Provider-Aufruf: geschätzte Eingabe (UTF-8-Bytes
 * / 3, aufgerundet, plus Zuschlag) + geklemmtes max_tokens (embed: keine
 * Ausgabe). Eine SCHÄTZUNG, keine Messung — settle bucht den echten Verbrauch.
 */
export function estimateReservedTokens(request: AiGatewayRequest, op: string): number {
  const input = typeof request.input === 'string' ? request.input : JSON.stringify(request.input ?? '');
  const schema = request.response_schema === undefined ? '' : JSON.stringify(request.response_schema);
  const text = `${request.system_prompt ?? ''}\n${input}\n${schema}`;
  const bytes = new TextEncoder().encode(text).length;
  const inputTokens = Math.ceil(bytes / 3) + RESERVATION_OVERHEAD_TOKENS;
  const maxOut = typeof request.max_tokens === 'number' && Number.isFinite(request.max_tokens) && request.max_tokens > 0
    ? Math.floor(request.max_tokens)
    : DEFAULT_MAX_OUTPUT_TOKENS;
  return inputTokens + (op === 'embed' ? 0 : maxOut);
}

/** Ergebnis: ok, oder Ablehnung (402 überschritten, 5xx Prüfung nicht möglich). */
export type QuotaDecision =
  | { ok: true }
  | { ok: false; status: number; code: string; message: string; details?: Record<string, unknown> };

export interface PdpVerdict {
  decision: string;
  /**
   * `policy_id` und `policy_source` je Grund werden gebraucht, um vor dem
   * Evidence-Insert die Policy-Quelle zu bestimmen (Codex P1
   * governance-router:410) — `ai_evidence_events.policy_id` zeigt per
   * Fremdschluessel nur auf `ai_policies`.
   */
  reasons: Array<{ text_de: string; policy_id?: string; policy_source?: string }>;
  primary_policy_id?: string | null;
}

/** Was der PEP VOR dem Provider-Aufruf über das Ziel weiß (MP-0). */
export interface ProviderTarget {
  /** Provider, der laut Routing antworten wird (lm_studio | ollama | …), null = unbekannt. */
  provider: string | null;
  /** Konfigurierte Region selbst betriebener Endpunkte ('eu'), null = nicht belegt. */
  localRegion: string | null;
}

/** Kontext für die Policy-Prüfung (MP-0: mandantenspezifisch, Provider als Ziel). */
export interface PdpContext {
  tenantId: string | null;
  path: 'user' | 'service' | 'anon';
  userId: string | null;
  feature: string;
  modelProfile: string;
  provider: string | null;
  providerRegion: string;
  residency: string;
}

export interface GatewayHandlerDeps {
  env: (name: string) => string | undefined;
  requireAuthAndTenant: RequireAuthAndTenant;
  /** Entitlement-Gate für den Builder. Response = abgelehnt, null = ok. */
  gateBuilder: (admin: unknown, tenantId: string) => Promise<Response | null>;
  /**
   * Baut den Gateway — in index.ts IMMER mit allowCloudFallback=false (alle
   * Pfade, auch Service): ohne Anthropic/OpenAI-Kette. Ein lokaler
   * Timeout/5xx endet als Fehler (503) statt still bei einem US-Anbieter.
   */
  buildGateway: () => Promise<GatewayLike | Response>;
  /**
   * PEP (MP-0). Response = abgelehnt (Policy-Block im enforce-Modus ODER
   * Prüfung nicht verfügbar/Timeout/unklar — fail-closed), Verdikt = weiter,
   * null = PDP per Betreiber-Einstellung `off`.
   */
  pdpCheck: (ctx: PdpContext) => Promise<Response | PdpVerdict | null>;
  /** Routing-Ziel je Profil. Default: Provider unbekannt, Region aus AI_GATEWAY_LOCAL_REGION. */
  providerTarget?: (modelProfile: string) => ProviderTarget;
  /** Uhr für die Tenant-Bestätigung (Echtzeit). Default Date.now. */
  wallClock?: () => number;
  /** anon_chat_runs-Protokoll (reserve fail-closed). null → anon-Pfad antwortet 503 LOG_UNAVAILABLE. */
  anonAuditLog: () => Promise<AnonAuditLog | null>;
  /** fetch für die Turnstile-Siteverify (Tests injizieren einen Mock). */
  turnstileFetch?: typeof fetch;
  now?: () => number;
  log?: (line: Record<string, unknown>) => void;
  newId?: () => string;
  /**
   * Bucht einen erfolgreichen Aufruf auf den Mandanten (usage_events).
   * Fehler hier brechen die Antwort nicht — sie werden geloggt. Fehlt die
   * Abhängigkeit, wird nicht gebucht.
   */
  recordUsage?: (booking: UsageBooking) => Promise<void>;
  /**
   * Kontingent-Reservierung (M1 CP-01, D2) VOR Evidence-Reservierung und
   * Provider-Aufruf, nur für Aufrufe mit Mandant (wie die Buchung). index.ts
   * verdrahtet sie immer (Vertragstest). Fail-closed: `ok:false` → Ablehnung
   * mit dem gelieferten Status; wirft die Prüfung → 503
   * QUOTA_CHECK_UNAVAILABLE. Fehlt die Abhängigkeit (nur Test-Harnesses),
   * wird nicht geprüft.
   */
  checkQuota?: (q: QuotaCheck) => Promise<QuotaDecision>;
  /**
   * Abrechnung einer von checkQuota angelegten Reservierung nach Erfolg (D2).
   * Ist sie verdrahtet, ERSETZT sie recordUsage für diesen Aufruf (die RPC
   * bucht selbst in usage_events) — keine Doppelbuchung. Fehler werden als
   * Alarm geloggt; die Reservierung verfällt dann nach ihrer Ablaufzeit.
   */
  settleQuota?: (s: QuotaSettlement) => Promise<void>;
  /** Freigabe einer von checkQuota angelegten Reservierung bei Fehler/Abbruch (D2). */
  releaseQuota?: (r: QuotaRelease) => Promise<void>;
  /**
   * Not-Aus je Mandant (M1 CP-02) — als ERSTE Prüfung in govern(), vor PDP,
   * Kontingent, Evidence-Reservierung und Provider. Liest
   * agent_configuration.enabled frisch pro Aufruf (kein Cache). 'disabled' →
   * 403 AGENT_DISABLED; wirft → 503 KILL_SWITCH_UNAVAILABLE (fail-closed).
   * Nur für Aufrufe mit Mandant. index.ts verdrahtet sie immer (Vertragstest);
   * fehlt die Abhängigkeit (nur Test-Harnesses), wird nicht geprüft.
   */
  checkKillSwitch?: (tenantId: string) => Promise<KillSwitchState>;
  /**
   * Schreibt Evidence nach ai_evidence_events (MP-0, fail-closed):
   * `ai:call_started` VOR dem Provider — Fehler oder fehlende Abhängigkeit
   * → 503 EVIDENCE_UNAVAILABLE ohne Provider-Aufruf. Danach `ai:call` bzw.
   * `ai:call_failed`; ein Fehler dort wird als Alarm geloggt und markiert.
   * Gilt auch für mandantenlose Service-Aufrufe (tenant_id null, globale Kette).
   */
  recordEvidence?: (entry: AiEvidenceEventInsert) => Promise<void>;
  /**
   * Bildanbieter für `op: 'generate_image'` (M6). Response = nicht
   * konfiguriert (z. B. 503 NEBIUS_NOT_CONFIGURED). Fehlt die Abhängigkeit,
   * antwortet der Bildpfad 503 IMAGE_PROVIDER_UNAVAILABLE — nach PDP und
   * Evidence-Reservierung, mit Abschluss `ai:call_failed`.
   */
  buildImageProvider?: () => Promise<ImageProviderLike | Response>;
  /**
   * Suchanbieter für `op: 'research'` (AP-GS-05a, nur EU/selbst betrieben).
   * Response = nicht konfiguriert. Der op ist zusätzlich nur aktiv, wenn
   * `AI_RESEARCH_ENABLED=true` gesetzt ist (Standard aus).
   */
  buildSearchProvider?: () => Promise<SearchProviderLike | Response>;
  /** Rate-Limit-Speicher; Default: modulweite Maps (pro Isolate). */
  minuteWindows?: Map<string, WindowState>;
  hourWindows?: Map<string, WindowState>;
}

type Principal =
  | { kind: 'user'; userId: string; tenantId: string; builderEntitled: boolean }
  | { kind: 'service'; caller: InternalCaller; tenantId: string | null };

// ── Handler-Fabrik ──────────────────────────────────────────────────

/**
 * Fehler-Mapping fail-closed: ohne Cloud-Kette ist ein Transportfehler des
 * lokalen Providers (Timeout, Abbruch, Verbindungsfehler, lokaler 5xx, kein
 * Modell geladen) kein „Upstream"-Problem, sondern „kein Provider verfügbar"
 * → 503 LOCAL_PROVIDER_UNREACHABLE. Sonst unverändert mapInferenceError.
 */
function mapGatewayError(error: unknown): { status: number; code: string; message: string } {
  if (isTransportLevelFailure(error)) {
    const message = error instanceof Error ? error.message : String(error);
    return { status: 503, code: 'LOCAL_PROVIDER_UNREACHABLE', message };
  }
  return mapInferenceError(error);
}

export function createAiGatewayHandler(deps: GatewayHandlerDeps): (req: Request) => Promise<Response> {
  const minuteWindows = deps.minuteWindows ?? new Map<string, WindowState>();
  const hourWindows = deps.hourWindows ?? new Map<string, WindowState>();
  const now = deps.now ?? (() => Date.now());
  const log = deps.log ?? ((line: Record<string, unknown>) => console.log(JSON.stringify(line)));
  const newId = deps.newId ?? (() => crypto.randomUUID());
  const wallClock = deps.wallClock ?? (() => Date.now());
  const providerTarget = deps.providerTarget ?? ((): ProviderTarget => ({
    provider: null,
    localRegion: deps.env('AI_GATEWAY_LOCAL_REGION') ?? null,
  }));

  function reject(r: Rejection): Response {
    return jsonError(r.status, r.code, r.message, corsHeaders);
  }

  // ── Principal ──────────────────────────────────────────────────────

  async function resolvePrincipal(
    req: Request,
    tenantClaim: unknown,
    feature: string,
  ): Promise<Principal | Response> {
    const service = await resolveServiceCaller(req.headers, deps.env);
    if (service.kind === 'reject') return reject(service.rejection);
    if (service.kind === 'service') {
      // MP-0: Mandant nur aus signierter Bestätigung, nie aus dem Body.
      const binding = await verifyTenantAssertion({
        headers: req.headers,
        caller: service.caller,
        env: deps.env,
        now: wallClock(),
      });
      const tenant = serviceTenantFrom(binding, tenantClaim);
      if (isRejection(tenant)) {
        log({ scope: 'ai-gateway-auth', event: 'service_tenant_rejected', internal_caller: service.caller, code: tenant.code });
        return reject(tenant);
      }
      return { kind: 'service', caller: service.caller, tenantId: tenant.tenantId };
    }

    // Nutzerpfad: jedes Mitglied des Tenants (keine Rollenbeschränkung) —
    // die Features sind lesende Assistenz für normale Workspace-Nutzer.
    const auth = await deps.requireAuthAndTenant(
      req,
      typeof tenantClaim === 'string' ? tenantClaim : null,
    );
    if (auth instanceof Response) return auth;

    let builderEntitled = false;
    // Bildgenerierung (M6) gehört zum Builder und braucht dasselbe Entitlement.
    if (feature === BUILDER_FEATURE || feature === IMAGE_FEATURE) {
      const gate = await deps.gateBuilder(auth.admin, auth.tenantId);
      if (gate) return gate;
      builderEntitled = true;
    }
    // Preisrechner-Einleitung (MA-01) ist eine Builder-Funktion: gleiches
    // Entitlement wie M6, aber ohne die erweiterte Builder-Politik
    // (`builderEntitled` bleibt false → normale Profil-/Token-Grenzen).
    if (feature === PRICE_COPY_FEATURE) {
      const gate = await deps.gateBuilder(auth.admin, auth.tenantId);
      if (gate) return gate;
    }
    return { kind: 'user', userId: auth.user.id, tenantId: auth.tenantId, builderEntitled };
  }

  function applyPolicy(request: AiGatewayRequest, p: Principal): AiGatewayRequest | Rejection {
    if (p.kind === 'service') return applyServicePolicy(request);
    return applyUserPolicy(request, { tenantId: p.tenantId, userId: p.userId }, { builderEntitled: p.builderEntitled });
  }


  // ── Rate-Limit ─────────────────────────────────────────────────────

  async function enforceRateLimit(req: Request, p: Principal, feature: string): Promise<Response | null> {
    let principal: RatePrincipal;
    if (p.kind === 'user') {
      principal = { kind: 'user', userId: p.userId, tenantId: p.tenantId };
    } else if (p.caller !== 'unknown' || p.tenantId) {
      principal = { kind: 'service', caller: p.caller, tenantId: p.tenantId };
    } else {
      // Fallback ohne Identität (Service-Key, aber weder bekannte Kennung
      // noch Tenant): IP-Hash mit strengem Limit.
      const salt = deps.env('AI_GATEWAY_IP_HASH_SALT') ?? 'ai-gateway-default-salt';
      principal = { kind: 'ip', ipHash: await sha256Hex(clientIp(req.headers) + ':' + salt) };
    }
    const buckets = principalBuckets(principal);
    // Strengere Feature-Limits (z. B. remediation_plan 3/min) als ZUSÄTZLICHER
    // Bucket pro Principal — der Principal-Bucket deckelt die Summe.
    if (FEATURE_LIMITS[feature]) {
      buckets.push({ key: `${buckets[0].key}:f:${feature}`, limits: FEATURE_LIMITS[feature] });
    }
    const t = now();
    for (const b of buckets) {
      const decision = decideRateLimit({
        key: b.key,
        feature,
        now: t,
        minuteWindows,
        hourWindows,
        limits: b.limits,
      });
      if (!decision.ok) return rateLimited(decision.scope, decision.retryAfterMs);
    }
    return null;
  }

  function logAccess(p: Principal, route: string, request: AiGatewayRequest): void {
    log({
      scope: 'ai-gateway-auth',
      route,
      path: p.kind,
      ...(p.kind === 'service' ? { internal_caller: p.caller } : { user_id: p.userId }),
      tenant_id: p.tenantId,
      feature: request.feature,
      model_profile: request.model_profile,
      max_tokens: request.max_tokens ?? null,
    });
  }

  // ── Verbrauch dem Mandanten zuordnen (#1646) ───────────────────────

  async function bookUsage(p: Principal, route: string, feature: string, usage: AiGatewayUsage | undefined | null): Promise<void> {
    if (!deps.recordUsage || !p.tenantId) return;
    const booking: UsageBooking = {
      tenantId: p.tenantId,
      path: p.kind,
      userId: p.kind === 'user' ? p.userId : null,
      internalCaller: p.kind === 'service' ? p.caller : null,
      feature,
      route,
      tokens: usageTokens(usage),
    };
    try {
      await deps.recordUsage(booking);
    } catch (e) {
      log({ scope: 'ai-gateway-usage', event: 'record_failed', tenant_id: p.tenantId, feature, error: String((e as Error)?.message ?? e).slice(0, 200) });
    }
  }

  // ── Kontingent-Reservierung (M1 CP-01, D2, fail-closed) ────────────

  /**
   * 'reserved' = Reservierung angelegt (muss settle/release folgen),
   * 'skipped' = keine Prüfung (kein Mandant / nicht verdrahtet),
   * Response = KEIN Provider-Aufruf.
   */
  async function enforceQuota(
    p: Principal, route: string, op: string, request: AiGatewayRequest, requestId: string,
  ): Promise<'reserved' | 'skipped' | Response> {
    if (!deps.checkQuota || !p.tenantId) return 'skipped';
    const feature = request.feature;
    let decision: QuotaDecision;
    try {
      decision = await deps.checkQuota({
        tenantId: p.tenantId,
        path: p.kind,
        userId: p.kind === 'user' ? p.userId : null,
        internalCaller: p.kind === 'service' ? p.caller : null,
        feature,
        route,
        requestId,
        calls: 1,
        tokens: estimateReservedTokens(request, op),
      });
    } catch (e) {
      log({ scope: 'ai-gateway-quota', event: 'check_failed', severity: 'critical', tenant_id: p.tenantId, feature, route, request_id: requestId, error: String((e as Error)?.message ?? e).slice(0, 200) });
      return jsonError(503, 'QUOTA_CHECK_UNAVAILABLE', 'Anfrage abgelehnt: Die Kontingentprüfung ist nicht verfügbar.', corsHeaders);
    }
    if (decision && decision.ok === true) return 'reserved';
    if (!decision || typeof decision !== 'object') {
      // Unklare Antwort der Prüfung gilt als Fehler — nie als Freigabe.
      log({ scope: 'ai-gateway-quota', event: 'check_failed', severity: 'critical', tenant_id: p.tenantId, feature, route, request_id: requestId, error: 'invalid decision' });
      return jsonError(503, 'QUOTA_CHECK_UNAVAILABLE', 'Anfrage abgelehnt: Die Kontingentprüfung ist nicht verfügbar.', corsHeaders);
    }
    log({ scope: 'ai-gateway-quota', event: 'denied', tenant_id: p.tenantId, feature, route, request_id: requestId, code: decision.code });
    const status = Number.isInteger(decision.status) && decision.status >= 400 ? decision.status : 402;
    return jsonError(status, decision.code || 'QUOTA_EXCEEDED', decision.message, corsHeaders, decision.details);
  }

  /** Nur für Reservierungen, die DIESER Aufruf angelegt hat (nie für 409-Duplikate). */
  async function releaseQuota(p: Principal, g: Governed, reason: string): Promise<void> {
    if (!g.quotaReserved || !p.tenantId || !deps.releaseQuota) return;
    try {
      await deps.releaseQuota({ tenantId: p.tenantId, requestId: g.requestId, reason });
    } catch (e) {
      log({ scope: 'ai-gateway-quota', event: 'release_failed', severity: 'critical', alert: true, tenant_id: p.tenantId, request_id: g.requestId, reason, error: String((e as Error)?.message ?? e).slice(0, 200) });
    }
  }

  /**
   * Verbrauch nach Erfolg: mit Reservierung → settle (bucht selbst), sonst
   * die bisherige Buchung (recordUsage). Fehler brechen die Antwort nicht.
   */
  async function settleOrBook(p: Principal, g: Governed, route: string, feature: string, usage: AiGatewayUsage | undefined | null): Promise<void> {
    if (g.quotaReserved && p.tenantId && deps.settleQuota) {
      const settlement: QuotaSettlement = {
        tenantId: p.tenantId,
        path: p.kind,
        userId: p.kind === 'user' ? p.userId : null,
        internalCaller: p.kind === 'service' ? p.caller : null,
        feature,
        route,
        tokens: usageTokens(usage),
        requestId: g.requestId,
        calls: 1,
      };
      try {
        await deps.settleQuota(settlement);
      } catch (e) {
        log({ scope: 'ai-gateway-quota', event: 'settle_failed', severity: 'critical', alert: true, tenant_id: p.tenantId, feature, route, request_id: g.requestId, error: String((e as Error)?.message ?? e).slice(0, 200) });
      }
      return;
    }
    await bookUsage(p, route, feature, usage);
  }

  // ── Not-Aus je Mandant (M1 CP-02, fail-closed) ─────────────────────

  /** null = weiter; Response = KEIN Provider-Aufruf. */
  async function enforceKillSwitch(p: Principal, route: string, feature: string, requestId: string): Promise<Response | null> {
    if (!deps.checkKillSwitch || !p.tenantId) return null;
    const tenantId = p.tenantId;
    const decision = await decideKillSwitch(() => deps.checkKillSwitch!(tenantId));
    if (decision.ok) return null;
    log({
      scope: 'ai-gateway-kill-switch',
      event: decision.status === 403 ? 'denied' : 'check_failed',
      severity: decision.status === 403 ? 'warning' : 'critical',
      tenant_id: tenantId, feature, route, request_id: requestId, code: decision.code,
    });
    return jsonError(decision.status, decision.code, decision.message, corsHeaders);
  }

  // ── Evidence pro KI-Call (WP9 / M3, fail-closed seit MP-0) ─────────

  interface EvidenceOutcome {
    stage: 'started' | 'completed' | 'failed' | 'blocked';
    verdict?: string | null;
    reasons?: string[];
    policyId?: string | null;
    /** 'ai_policies' | 'governance_policies' — siehe primaryPolicySource. */
    policySource?: string | null;
    provider?: string | null;
    model?: string | null;
    usage?: AiGatewayUsage | null;
    errorCode?: string | null;
    requestId: string;
    latencyMs: number;
    /** Medien-Ausgabe (nur `generate_image`): Prüfsumme der ausgelieferten Bytes. */
    output?: { kind: 'image'; sha256: string; bytes: number } | null;
  }

  async function evidenceRow(
    p: Principal,
    route: string,
    op: string,
    request: AiGatewayRequest,
    target: ProviderTarget,
    outcome: EvidenceOutcome,
  ): Promise<AiEvidenceEventInsert> {
    return await buildAiCallEvidenceRow({
      tenantId: p.tenantId,
      stage: outcome.stage,
      errorCode: outcome.errorCode ?? null,
      path: p.kind,
      userId: p.kind === 'user' ? p.userId : null,
      internalCaller: p.kind === 'service' ? p.caller : null,
      feature: request.feature,
      route,
      op,
      provider: outcome.provider ?? null,
      model: outcome.model ?? request.model_profile,
      modelProfile: request.model_profile,
      // MP-0: kein fester EU-Wert mehr — abgeleitet aus dem Provider.
      localRegion: target.localRegion,
      usage: outcome.usage,
      verdict: outcome.verdict,
      blocked: outcome.stage === 'blocked',
      reasons: outcome.reasons,
      policyId: outcome.policyId ?? null,
      policySource: outcome.policySource ?? null,
      requestId: outcome.requestId,
      latencyMs: outcome.latencyMs,
      input: request.input,
      output: outcome.output ?? null,
    });
  }

  /** Reservierung VOR dem Provider. false = fehlgeschlagen → Aufruf abbrechen. */
  async function reserveEvidence(
    p: Principal, route: string, op: string, request: AiGatewayRequest, target: ProviderTarget, outcome: EvidenceOutcome,
  ): Promise<boolean> {
    if (!deps.recordEvidence) {
      log({ scope: 'ai-gateway-evidence', event: 'reserve_unavailable', severity: 'critical', reason: 'not_configured', tenant_id: p.tenantId, feature: request.feature, route });
      return false;
    }
    try {
      await deps.recordEvidence(await evidenceRow(p, route, op, request, target, outcome));
      return true;
    } catch (e) {
      log({ scope: 'ai-gateway-evidence', event: 'reserve_failed', severity: 'critical', tenant_id: p.tenantId, feature: request.feature, route, request_id: outcome.requestId, error: String((e as Error)?.message ?? e).slice(0, 200) });
      return false;
    }
  }

  /** Abschluss bzw. Block-Eintrag. false = nicht geschrieben (Alarm geloggt). */
  async function finalizeEvidence(
    p: Principal, route: string, op: string, request: AiGatewayRequest, target: ProviderTarget, outcome: EvidenceOutcome,
  ): Promise<boolean> {
    if (!deps.recordEvidence) {
      log({ scope: 'ai-gateway-evidence', event: 'complete_failed', severity: 'critical', alert: true, reason: 'not_configured', stage: outcome.stage, tenant_id: p.tenantId, feature: request.feature, route, request_id: outcome.requestId });
      return false;
    }
    try {
      await deps.recordEvidence(await evidenceRow(p, route, op, request, target, outcome));
      return true;
    } catch (e) {
      log({
        scope: 'ai-gateway-evidence',
        event: 'complete_failed',
        severity: 'critical',
        alert: true,
        stage: outcome.stage,
        tenant_id: p.tenantId,
        feature: request.feature,
        route,
        request_id: outcome.requestId,
        error: String((e as Error)?.message ?? e).slice(0, 200),
      });
      return false;
    }
  }

  function evidenceUnavailable(): Response {
    return jsonError(503, 'EVIDENCE_UNAVAILABLE', 'Anfrage abgelehnt: Der Prüfpfad (Evidence) ist nicht verfügbar.', corsHeaders);
  }

  function markIncomplete(res: Response, ok: boolean): Response {
    if (!ok) res.headers.set('x-evidence-status', 'incomplete');
    return res;
  }

  async function errorCodeOf(res: Response): Promise<string | null> {
    try {
      const j = await res.clone().json() as { error?: { code?: unknown } };
      return typeof j?.error?.code === 'string' ? j.error.code : null;
    } catch {
      return null;
    }
  }

  interface Governed {
    target: ProviderTarget;
    verdict: PdpVerdict | null;
    requestId: string;
    startedAt: number;
    governance?: { decision: string; reasons: string[] };
    /** true = dieser Aufruf hat eine Kontingent-Reservierung angelegt (D2). */
    quotaReserved: boolean;
  }

  /**
   * Gemeinsame Vorprüfung beider Routen (MP-0): PDP mit Mandant/Provider/
   * Region (fail-closed), danach Evidence-Reservierung (fail-closed). Liefert
   * Response, wenn KEIN Provider-Aufruf stattfinden darf.
   */
  async function govern(p: Principal, route: string, op: string, request: AiGatewayRequest): Promise<Governed | Response> {
    const startedAt = now();
    // Codex P2 (:492): Die erzeugte ID muss auch im Request stehen, VOR der
    // Evidence-Reservierung. Sonst erzeugen Router bzw. Adapter fuer denselben
    // Aufruf eine zweite ID, die Antwort traegt diese — und eine vom Nutzer
    // gemeldete Antwort-ID laesst sich nicht mehr mit ihrem Pruefpfad
    // verknuepfen. Der governance-router macht es genauso (index.ts: 380/381).
    const requestId = request.trace_id ?? newId();
    request.trace_id = requestId;
    const target = providerTarget(request.model_profile);
    const planned = resolveResidencyAndRegion(target.provider, undefined, undefined, target.localRegion);

    // M1 CP-02: Not-Aus je Mandant als erste Sperre — vor PDP, Kontingent
    // (inkl. Reservierung), Evidence-Reservierung und Provider.
    const killed = await enforceKillSwitch(p, route, request.feature, requestId);
    if (killed) {
      const code = await errorCodeOf(killed);
      await finalizeEvidence(p, route, op, request, target, {
        stage: 'blocked',
        verdict: 'block',
        reasons: code ? [KILL_SWITCH_REASON, code] : [KILL_SWITCH_REASON],
        errorCode: code,
        provider: target.provider,
        requestId,
        latencyMs: Math.max(0, now() - startedAt),
      });
      return killed;
    }

    const verdict = await deps.pdpCheck({
      tenantId: p.tenantId,
      path: p.kind,
      userId: p.kind === 'user' ? p.userId : null,
      feature: request.feature,
      modelProfile: request.model_profile,
      provider: target.provider,
      providerRegion: planned.providerRegion,
      residency: planned.residency,
    });
    if (verdict instanceof Response) {
      const code = await errorCodeOf(verdict);
      await finalizeEvidence(p, route, op, request, target, {
        stage: 'blocked',
        verdict: code === 'APPROVAL_REQUIRED' ? 'require_approval' : 'block',
        reasons: code ? [code] : [],
        provider: target.provider,
        requestId,
        latencyMs: Math.max(0, now() - startedAt),
      });
      return verdict;
    }

    // M1 CP-01 / D2: Kontingent reservieren VOR Evidence-Reservierung und Provider-Aufruf.
    const quota = await enforceQuota(p, route, op, request, requestId);
    if (quota instanceof Response) {
      const quotaDenied = quota;
      const code = await errorCodeOf(quotaDenied);
      await finalizeEvidence(p, route, op, request, target, {
        stage: 'blocked',
        verdict: 'block',
        reasons: code ? [code] : [],
        provider: target.provider,
        requestId,
        latencyMs: Math.max(0, now() - startedAt),
      });
      return quotaDenied;
    }

    const reserved = await reserveEvidence(p, route, op, request, target, {
      stage: 'started',
      verdict: verdict?.decision ?? 'allow',
      reasons: verdict?.reasons?.map((r) => r.text_de),
      policyId: verdict?.primary_policy_id ?? null,
      policySource: primaryPolicySource(verdict),
      provider: target.provider,
      requestId,
      latencyMs: 0,
    });
    const quotaReserved = quota === 'reserved';
    if (!reserved) {
      await releaseQuota(p, { target, verdict, requestId, startedAt, quotaReserved }, 'EVIDENCE_UNAVAILABLE');
      return evidenceUnavailable();
    }

    const governance = verdict && verdict.decision === 'warn'
      ? { decision: verdict.decision, reasons: verdict.reasons.map((r) => r.text_de) }
      : undefined;
    return { target, verdict, requestId, startedAt, governance, quotaReserved };
  }

  function completedOutcome(g: Governed, result: Record<string, unknown> | AiStreamChunk | undefined, request: AiGatewayRequest): EvidenceOutcome {
    const r = (result ?? {}) as Record<string, unknown>;
    return {
      stage: 'completed',
      verdict: g.verdict?.decision ?? 'allow',
      reasons: g.verdict?.reasons?.map((r) => r.text_de),
      policyId: g.verdict?.primary_policy_id ?? null,
      policySource: primaryPolicySource(g.verdict),
      provider: typeof r.provider === 'string' ? r.provider : null,
      model: typeof r.model === 'string' ? r.model : request.model_profile,
      usage: (r.usage ?? null) as AiGatewayUsage | null,
      requestId: g.requestId,
      latencyMs: typeof r.latency_ms === 'number' ? r.latency_ms : Math.max(0, now() - g.startedAt),
    };
  }

  function failedOutcome(g: Governed, errorCode: string): EvidenceOutcome {
    return {
      stage: 'failed',
      verdict: g.verdict?.decision ?? 'allow',
      policyId: g.verdict?.primary_policy_id ?? null,
      policySource: primaryPolicySource(g.verdict),
      provider: g.target.provider,
      errorCode,
      requestId: g.requestId,
      latencyMs: Math.max(0, now() - g.startedAt),
    };
  }

  // ── Anonymer Audit-Copilot (mode: 'audit_anon') ───────────────────

  function rateLimited(scope: string, retryAfterMs: number): Response {
    const retryAfterSec = Math.max(1, Math.ceil(retryAfterMs / 1000));
    return new Response(
      JSON.stringify({
        ok: false,
        error: {
          code: 'RATE_LIMITED',
          message: `Rate limit exceeded (${scope}). Retry after ${retryAfterSec}s.`,
          scope,
          retry_after_ms: retryAfterMs,
        },
      }),
      { status: 429, headers: { ...corsHeaders, 'content-type': 'application/json', 'retry-after': String(retryAfterSec) } },
    );
  }

  function logUnavailable(requestId: string, stage: string, e: unknown): Response {
    log({ scope: 'ai-gateway-anon', event: 'log_unavailable', stage, request_id: requestId, error: String((e as Error)?.message ?? e).slice(0, 200) });
    return jsonError(503, 'LOG_UNAVAILABLE', 'Anfrage abgelehnt: Protokollierung nicht verfügbar.', corsHeaders);
  }

  async function handleAnonAudit(req: Request, body: Record<string, unknown>): Promise<Response> {
    const parsed = parseAnonAuditBody(body);
    if (isRejection(parsed)) return reject(parsed);

    // 0. Cloudflare Turnstile — fail-closed, VOR Rate-Limit-Zählung, DB-Write
    //    und Provider-Aufruf (400 TURNSTILE_MISSING / 403 TURNSTILE_FAILED /
    //    503 TURNSTILE_UNCONFIGURED). Token, Secret und IP werden nicht geloggt.
    const ts = await verifyTurnstile({
      body,
      remoteIp: req.headers.get('cf-connecting-ip'),
      env: deps.env,
      fetchImpl: deps.turnstileFetch,
    });
    if (!ts.ok) {
      log({ scope: 'ai-gateway-anon', event: 'turnstile_rejected', code: ts.code, reason: ts.reason });
      return jsonError(ts.status, ts.code, ts.message, corsHeaders);
    }

    // Gleiche Hash-Form wie governance-agent (anon_chat_runs.ip_hash =
    // sha256(ip)), damit Zeilen beider Pfade pro IP zusammenpassen. Die IP
    // selbst wird nirgends gespeichert oder geloggt.
    const ipHash = await sha256Hex(clientIp(req.headers));
    const ua = req.headers.get('user-agent') ?? '';

    // 1. Rate-Limit VOR jedem DB-Write (Flut abgelehnter Anfragen schreibt nichts).
    const rl = decideRateLimit({
      key: anonRateKey(ipHash),
      feature: ANON_FEATURE,
      now: now(),
      minuteWindows,
      hourWindows,
      limits: ANON_LIMITS,
    });
    if (!rl.ok) {
      log({ scope: 'ai-gateway-anon', event: 'rate_limited', scope_window: rl.scope });
      return rateLimited(rl.scope, rl.retryAfterMs);
    }

    // 2. Protokoll reservieren — fail-closed: ohne Zeile kein Provider-Aufruf.
    const requestId = newId();
    const startedAt = now();
    let auditLog: AnonAuditLog | null = null;
    try {
      auditLog = await deps.anonAuditLog();
    } catch (e) {
      return logUnavailable(requestId, 'client', e);
    }
    if (!auditLog) return logUnavailable(requestId, 'not_configured', 'anon audit log not configured');
    const al: AnonAuditLog = auditLog;
    try {
      await al.reserve({
        request_id: requestId,
        op: ANON_AUDIT_OP,
        ip_hash: ipHash,
        user_agent_hash: ua ? await sha256Hex(ua) : undefined,
        correlation_id: parsed.auditId ?? undefined,
        payload_keys: Object.keys(body).sort(),
      });
    } catch (e) {
      return logUnavailable(requestId, 'reserve', e);
    }

    // Abschluss wie im governance-agent (completeAnonAudit): Fehler werden
    // geloggt, blockieren aber nicht — die reservierte Zeile existiert, ein
    // Rest-'pending' ist selbst ein Incident-Signal. Fail-closed ist der
    // Reserve-Insert VOR dem Provider-Aufruf.
    const finish = async (patch: Parameters<AnonAuditLog['complete']>[1]): Promise<void> => {
      try {
        await al.complete(requestId, patch);
      } catch (e) {
        log({ scope: 'ai-gateway-anon', event: 'log_complete_failed', request_id: requestId, error: String((e as Error)?.message ?? e).slice(0, 200) });
      }
    };

    // 3. Nur EU-lokaler Provider (keine Cloud-Kette).
    const gateway = await deps.buildGateway();
    if (gateway instanceof Response) {
      await finish({ outcome: 'error', error_code: 'PROVIDER_UNAVAILABLE', duration_ms: now() - startedAt });
      return gateway;
    }

    const request = buildAnonAuditRequest(parsed, requestId);
    const anonTarget = providerTarget(request.model_profile);
    const anonPlanned = resolveResidencyAndRegion(anonTarget.provider, undefined, undefined, anonTarget.localRegion);
    const verdict = await deps.pdpCheck({
      tenantId: null,
      path: 'anon',
      userId: null,
      feature: request.feature,
      modelProfile: request.model_profile,
      provider: anonTarget.provider,
      providerRegion: anonPlanned.providerRegion,
      residency: anonPlanned.residency,
    });
    if (verdict instanceof Response) {
      await finish({ outcome: 'error', error_code: (await errorCodeOf(verdict)) ?? 'POLICY_BLOCKED', duration_ms: now() - startedAt });
      return verdict;
    }

    let resp: Record<string, unknown> & { output: unknown };
    try {
      resp = await gateway.generate(request);
    } catch (error) {
      const mapped = mapGatewayError(error);
      await finish({ outcome: 'error', error_code: mapped.code, duration_ms: now() - startedAt });
      return jsonError(mapped.status, mapped.code, mapped.message, corsHeaders);
    }

    // 4. Protokoll abschließen.
    const usage = (resp.usage ?? {}) as { input_tokens?: number; output_tokens?: number };
    await finish({
      outcome: 'success',
      model: typeof resp.model === 'string' ? resp.model : undefined,
      input_tokens: usage.input_tokens,
      output_tokens: usage.output_tokens,
      duration_ms: now() - startedAt,
    });

    log({ scope: 'ai-gateway-auth', route: '/', path: 'anon', feature: ANON_FEATURE, request_id: requestId, audit_id: parsed.auditId });
    return jsonResponse({ ok: true, ...resp }, 200, corsHeaders);
  }

  // ── Native op-API ──────────────────────────────────────────────────

  async function handleOpBased(req: Request): Promise<Response> {
    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return jsonError(400, 'BAD_REQUEST', 'invalid json', corsHeaders);
    }
    if (!body || typeof body !== 'object') return jsonError(400, 'BAD_REQUEST', 'invalid json', corsHeaders);

    // Öffentlicher Audit-Copilot: eigener, fest verdrahteter Pfad ohne Nutzer-JWT.
    if (isAnonAuditBody(body)) return await handleAnonAudit(req, body);

    const op = String(body.op ?? '');
    if (!ALLOWED_OPS.has(op)) return jsonError(400, 'BAD_REQUEST', `unknown op: ${op}`, corsHeaders);

    const feature = typeof body.feature === 'string' ? body.feature : '';
    // Auth VOR jeder weiteren Arbeit — auch vor 'health' (verrät Provider-Zustand).
    const principal = await resolvePrincipal(req, body.tenant_id, feature);
    if (principal instanceof Response) return principal;

    if (op === 'health') {
      const hg = await deps.buildGateway();
      if (hg instanceof Response) return hg;
      const health = await hg.health();
      return jsonResponse({ ...health, ok: health.ok }, 200, corsHeaders);
    }

    if (op === IMAGE_OP) return await handleImage(req, body, principal, feature);
    if (op === RESEARCH_OP) return await handleResearch(req, body, principal, feature);

    const raw = body as unknown as AiGatewayRequest;
    if (!raw.feature || !raw.task_type || !raw.model_profile || raw.input === undefined || raw.input === null || raw.input === '') {
      return jsonError(400, 'BAD_REQUEST', 'feature, task_type, model_profile and input are required', corsHeaders);
    }

    const request = applyPolicy(raw, principal);
    if (isRejection(request)) return reject(request);

    const limited = await enforceRateLimit(req, principal, request.feature);
    if (limited) return limited;

    logAccess(principal, '/', request);

    const g = await govern(principal, '/', op, request);
    if (g instanceof Response) return g;
    const extra = g.governance ? { governance: g.governance } : {};

    const gateway = await deps.buildGateway();
    if (gateway instanceof Response) {
      const code = (await errorCodeOf(gateway)) ?? 'PROVIDER_UNAVAILABLE';
      await releaseQuota(principal, g, code);
      await finalizeEvidence(principal, '/', op, request, g.target, failedOutcome(g, code));
      return gateway;
    }

    const call = op === 'generate' ? gateway.generate
      : op === 'extract_json' ? gateway.extractJson
      : op === 'embed' ? gateway.embed
      : null;
    if (call) {
      let result: Record<string, unknown> & { output: unknown };
      try {
        result = await call.call(gateway, request);
      } catch (error) {
        const code = mapGatewayError(error).code;
        await releaseQuota(principal, g, code);
        await finalizeEvidence(principal, '/', op, request, g.target, failedOutcome(g, code));
        throw error;
      }
      const usage = result.usage as AiGatewayUsage | undefined;
      await settleOrBook(principal, g, '/', request.feature, usage);
      const outcome = completedOutcome(g, result, request);
      const ok = await finalizeEvidence(principal, '/', op, request, g.target, outcome);
      return markIncomplete(jsonResponse({ ok: true, ...result, ...extra }, 200, corsHeaders), ok);
    }
    if (op === 'stream') {
      return streamNdjson(gateway, request, g.governance, async (usage, doneChunk) => {
        await settleOrBook(principal, g, '/', request.feature, usage);
        return await finalizeEvidence(principal, '/', 'stream', request, g.target, completedOutcome(g, { ...doneChunk, usage }, request));
      }, async (code) => {
        await releaseQuota(principal, g, code);
        await finalizeEvidence(principal, '/', 'stream', request, g.target, failedOutcome(g, code));
      });
    }
    await releaseQuota(principal, g, 'BAD_REQUEST');
    return jsonError(400, 'BAD_REQUEST', `unknown op: ${op}`, corsHeaders);
  }

  // ── Bildgenerierung (M6): op 'generate_image' ──────────────────────
  //
  // Gleiche Kette wie Text: Principal (inkl. Entitlement siteos.builder) →
  // Eingabe prüfen → Ratenlimit (Feature-Bucket siteos_image) → PDP →
  // Evidence-Reservierung (fail-closed) → Anbieter → XMP-Kennzeichnung →
  // Verbrauch → Evidence-Abschluss mit output_sha256.
  //
  // Abweichung zu Text, bewusst fail-closed: Scheitert der Evidence-
  // Abschluss, wird das Bild NICHT ausgeliefert (503 EVIDENCE_INCOMPLETE).
  // Ohne Abschluss mit Prüfsumme könnte siteos/edit das Bild ohnehin nicht
  // übernehmen — ein ausgeliefertes, nicht belegbares Bild wäre nur eine
  // Einladung, es am Prüfpfad vorbei zu verwenden.

  async function handleImage(req: Request, body: Record<string, unknown>, principal: Principal, feature: string): Promise<Response> {
    if (feature !== IMAGE_FEATURE) {
      return jsonError(400, 'BAD_REQUEST', `op ${IMAGE_OP} requires feature ${IMAGE_FEATURE}`, corsHeaders);
    }
    // Nur der Nutzerpfad: Bilder entstehen im Builder durch einen Menschen.
    if (principal.kind !== 'user') {
      return jsonError(403, 'FORBIDDEN', `op ${IMAGE_OP} is only available to signed-in users`, corsHeaders);
    }
    const parsed = parseImageRequest(body);
    if (isRejection(parsed)) return reject(parsed);

    const limited = await enforceRateLimit(req, principal, IMAGE_FEATURE);
    if (limited) return limited;

    // Pseudo-Anfrage für PDP und Prüfpfad. `input` wird nur gehasht.
    const request = {
      feature: IMAGE_FEATURE,
      task_type: IMAGE_TASK_TYPE,
      model_profile: IMAGE_MODEL_PROFILE,
      input: parsed.prompt,
    } as unknown as AiGatewayRequest;

    logAccess(principal, '/', request);

    const g = await govern(principal, '/', IMAGE_OP, request);
    if (g instanceof Response) return g;

    const provider = deps.buildImageProvider ? await deps.buildImageProvider() : null;
    if (!provider || provider instanceof Response) {
      const code = provider ? (await errorCodeOf(provider)) ?? 'IMAGE_PROVIDER_UNAVAILABLE' : 'IMAGE_PROVIDER_UNAVAILABLE';
      await releaseQuota(principal, g, code);
      await finalizeEvidence(principal, '/', IMAGE_OP, request, g.target, failedOutcome(g, code));
      return provider ?? jsonError(503, 'IMAGE_PROVIDER_UNAVAILABLE', 'Bildgenerierung ist nicht konfiguriert.', corsHeaders);
    }

    const createdAt = new Date(wallClock()).toISOString();
    let bytes: Uint8Array;
    let model = provider.model;
    let providerId = provider.id;
    try {
      const result = await provider.generateImage({
        prompt: parsed.prompt,
        width: parsed.width,
        height: parsed.height,
        requestId: g.requestId,
      });
      model = result.model;
      providerId = result.provider;
      bytes = embedXmpInJpeg(result.bytes, { provider: providerId, model, requestId: g.requestId, createdAt });
    } catch (error) {
      const code = error instanceof ImageProviderError ? error.code
        : error instanceof ImageFormatError ? 'IMAGE_FORMAT_INVALID'
        : mapGatewayError(error).code;
      const status = error instanceof ImageProviderError ? error.status : error instanceof ImageFormatError ? 502 : mapGatewayError(error).status;
      await releaseQuota(principal, g, code);
      await finalizeEvidence(principal, '/', IMAGE_OP, request, g.target, failedOutcome(g, code));
      return jsonError(status, code, error instanceof Error ? error.message : String(error), corsHeaders);
    }

    if (bytes.length > IMAGE_MAX_BYTES) {
      await releaseQuota(principal, g, 'IMAGE_TOO_LARGE');
      await finalizeEvidence(principal, '/', IMAGE_OP, request, g.target, failedOutcome(g, 'IMAGE_TOO_LARGE'));
      return jsonError(502, 'IMAGE_TOO_LARGE', `generated image exceeds ${IMAGE_MAX_BYTES} bytes`, corsHeaders);
    }

    const sha256 = await sha256HexBytes(bytes);
    // Mit D2-Reservierung: settle bucht den Aufruf (ohne Tokens), sonst klassisch buchen.
    await settleOrBook(principal, g, '/', IMAGE_FEATURE, null);
    const outcome = completedOutcome(g, { provider: providerId, model }, request);
    const ok = await finalizeEvidence(principal, '/', IMAGE_OP, request, g.target, {
      ...outcome,
      output: { kind: 'image', sha256, bytes: bytes.length },
    });
    if (!ok) {
      return jsonError(503, 'EVIDENCE_INCOMPLETE', 'Bild verworfen: Der Prüfpfad konnte nicht abgeschlossen werden.', corsHeaders);
    }

    return jsonResponse({
      ok: true,
      request_id: g.requestId,
      image: {
        mime: 'image/jpeg',
        data_uri: `data:image/jpeg;base64,${bytesToBase64(bytes)}`,
        sha256,
        bytes: bytes.length,
        width: parsed.width,
        height: parsed.height,
        ratio: parsed.ratio,
        alt: parsed.alt,
      },
      provenance: {
        digitalSourceType: 'trainedAlgorithmicMedia',
        provider: providerId,
        model,
        requestId: g.requestId,
        createdAt,
      },
      label: AI_IMAGE_DESCRIPTION,
      ...(g.governance ? { governance: g.governance } : {}),
    }, 200, corsHeaders);
  }

  // ── Recherche mit Quellen (AP-GS-05a): op 'research' ───────────────
  //
  // Schalter AUS per Default (AI_RESEARCH_ENABLED). Kette wie Bild:
  // Principal → Feature/Nutzerpfad → Eingabe → Ratenlimit → PDP, Kill
  // Switch, Kontingent, Evidence-Reservierung (govern) → Suche (EU,
  // selbst betrieben) → Zusammenfassung über den lokalen/EU-Gateway
  // (keine Cloud-Kette) → Verbrauch → Evidence-Abschluss.
  // Die Suchanfrage enthält nur die Frage des Nutzers, keinen Kontext.

  async function handleResearch(req: Request, body: Record<string, unknown>, principal: Principal, feature: string): Promise<Response> {
    if (deps.env('AI_RESEARCH_ENABLED') !== 'true') {
      return jsonError(503, 'RESEARCH_DISABLED', 'Recherche ist noch nicht freigeschaltet.', corsHeaders);
    }
    if (feature !== RESEARCH_FEATURE) {
      return jsonError(400, 'BAD_REQUEST', `op ${RESEARCH_OP} requires feature ${RESEARCH_FEATURE}`, corsHeaders);
    }
    if (principal.kind !== 'user') {
      return jsonError(403, 'FORBIDDEN', `op ${RESEARCH_OP} is only available to signed-in users`, corsHeaders);
    }
    const parsed = parseResearchRequest(body);
    if (isRejection(parsed)) return reject(parsed);

    const limited = await enforceRateLimit(req, principal, RESEARCH_FEATURE);
    if (limited) return limited;

    // Pseudo-Anfrage für PDP und Prüfpfad: nur die Frage, gehasht.
    const governed = {
      feature: RESEARCH_FEATURE,
      task_type: RESEARCH_TASK_TYPE,
      model_profile: RESEARCH_MODEL_PROFILE,
      input: parsed.query,
    } as unknown as AiGatewayRequest;

    logAccess(principal, '/', governed);

    const g = await govern(principal, '/', RESEARCH_OP, governed);
    if (g instanceof Response) return g;

    const fail = async (status: number, code: string, message: string): Promise<Response> => {
      await releaseQuota(principal, g, code);
      await finalizeEvidence(principal, '/', RESEARCH_OP, governed, g.target, failedOutcome(g, code));
      return jsonError(status, code, message, corsHeaders);
    };

    const search = deps.buildSearchProvider ? await deps.buildSearchProvider() : null;
    if (!search || search instanceof Response) {
      const code = search ? (await errorCodeOf(search)) ?? 'SEARCH_UNAVAILABLE' : 'SEARCH_UNAVAILABLE';
      return await fail(503, code, 'Suche ist nicht konfiguriert.');
    }

    let hits: SearchHit[];
    try {
      hits = await search.search(parsed.query, parsed.maxResults);
    } catch (error) {
      if (error instanceof SearchProviderError) return await fail(error.status, error.code, error.message);
      return await fail(502, 'SEARCH_UNAVAILABLE', 'Suche fehlgeschlagen.');
    }
    if (hits.length === 0) {
      await settleOrBook(principal, g, '/', RESEARCH_FEATURE, null);
      await finalizeEvidence(principal, '/', RESEARCH_OP, governed, g.target, completedOutcome(g, { provider: search.id }, governed));
      return jsonResponse({ ok: true, request_id: g.requestId, answer: null, sources: [], no_results: true }, 200, corsHeaders);
    }

    const gateway = await deps.buildGateway();
    if (gateway instanceof Response) {
      const code = (await errorCodeOf(gateway)) ?? 'PROVIDER_UNAVAILABLE';
      await releaseQuota(principal, g, code);
      await finalizeEvidence(principal, '/', RESEARCH_OP, governed, g.target, failedOutcome(g, code));
      return gateway;
    }

    // Alle Felder serverseitig gesetzt; nichts aus dem Body außer der Frage.
    const request = {
      ...governed,
      input: buildResearchInput(parsed.query, hits),
      system_prompt: RESEARCH_SYSTEM_PROMPT,
      max_tokens: RESEARCH_MAX_TOKENS,
      tenant_id: principal.tenantId,
      user_id: principal.userId,
    } as unknown as AiGatewayRequest;

    let result: Record<string, unknown> & { output: unknown };
    try {
      result = await gateway.generate(request);
    } catch (error) {
      const mapped = mapGatewayError(error);
      return await fail(mapped.status, mapped.code, mapped.message);
    }
    const usage = result.usage as AiGatewayUsage | undefined;
    await settleOrBook(principal, g, '/', RESEARCH_FEATURE, usage);
    const ok = await finalizeEvidence(principal, '/', RESEARCH_OP, governed, g.target, completedOutcome(g, result, governed));
    return markIncomplete(jsonResponse({
      ok: true,
      request_id: g.requestId,
      answer: typeof result.output === 'string' ? result.output : String(result.output ?? ''),
      sources: toSources(hits),
      search_provider: search.id,
      notice: 'Antwort aus öffentlichen Quellen, automatisch zusammengefasst. Bitte Quellen prüfen.',
      ...(g.governance ? { governance: g.governance } : {}),
    }, 200, corsHeaders), ok);
  }

  // ── OpenAI-kompatibel: POST /v1/chat/completions ───────────────────

  async function handleOpenAIChatCompletions(req: Request): Promise<Response> {
    let body: OpenAIChatRequest & { tenant_id?: unknown };
    try {
      body = (await req.json()) as OpenAIChatRequest & { tenant_id?: unknown };
    } catch {
      return jsonError(400, 'BAD_REQUEST', 'invalid json', corsHeaders);
    }
    if (!body || typeof body !== 'object') return jsonError(400, 'BAD_REQUEST', 'invalid json', corsHeaders);

    // tenant_id: Body-Feld (Pflicht im Nutzerpfad); Header x-tenant-id als
    // Alternative für OpenAI-SDKs, die keine Zusatzfelder senden.
    const tenantClaim = typeof body.tenant_id === 'string' ? body.tenant_id : req.headers.get('x-tenant-id');
    const principal = await resolvePrincipal(req, tenantClaim, 'openai_compat');
    if (principal instanceof Response) return principal;

    const parsed = parseChatRequest(body);
    if (!parsed.ok) return jsonError(parsed.status, parsed.code, parsed.message, corsHeaders);

    const request = applyPolicy(parsed.request, principal);
    if (isRejection(request)) return reject(request);

    const limited = await enforceRateLimit(req, principal, request.feature);
    if (limited) return limited;

    logAccess(principal, '/v1/chat/completions', request);

    const g = await govern(principal, '/v1/chat/completions', 'chat.completions', request);
    if (g instanceof Response) return g;

    const gateway = await deps.buildGateway();
    if (gateway instanceof Response) {
      const code = (await errorCodeOf(gateway)) ?? 'PROVIDER_UNAVAILABLE';
      await releaseQuota(principal, g, code);
      await finalizeEvidence(principal, '/v1/chat/completions', 'chat.completions', request, g.target, failedOutcome(g, code));
      return gateway;
    }

    if (body.stream === true) {
      return streamOpenAiCompat(gateway, request, async (usage, doneChunk) => {
        await settleOrBook(principal, g, '/v1/chat/completions', request.feature, usage);
        return await finalizeEvidence(principal, '/v1/chat/completions', 'chat.completions.stream', request, g.target, completedOutcome(g, { ...doneChunk, usage }, request));
      }, async (code) => {
        await releaseQuota(principal, g, code);
        await finalizeEvidence(principal, '/v1/chat/completions', 'chat.completions.stream', request, g.target, failedOutcome(g, code));
      });
    }
    let response: Record<string, unknown> & { output: unknown };
    try {
      response = parsed.wantsJson ? await gateway.extractJson(request) : await gateway.generate(request);
    } catch (error) {
      const mapped = mapGatewayError(error);
      await releaseQuota(principal, g, mapped.code);
      await finalizeEvidence(principal, '/v1/chat/completions', 'chat.completions', request, g.target, failedOutcome(g, mapped.code));
      return jsonError(mapped.status, mapped.code, mapped.message, corsHeaders);
    }
    const usage = response.usage as AiGatewayUsage | undefined;
    await settleOrBook(principal, g, '/v1/chat/completions', request.feature, usage);
    const ok = await finalizeEvidence(principal, '/v1/chat/completions', 'chat.completions', request, g.target, completedOutcome(g, response, request));
    // deno-lint-ignore no-explicit-any
    return markIncomplete(jsonResponse(formatChatResponse(response as any, request.model_profile), 200, corsHeaders), ok);
  }

  // ── Router ─────────────────────────────────────────────────────────

  return async (req: Request): Promise<Response> => {
    const preflight = handleOptions(req, corsHeaders);
    if (preflight) return preflight;

    const route = routeOf(req.url);
    try {
      if (route === '/v1/models' && req.method === 'GET') {
        return jsonResponse(modelsResponse(), 200, corsHeaders);
      }
      if (route === '/v1/chat/completions' && req.method === 'POST') {
        return await handleOpenAIChatCompletions(req);
      }
      if ((route === '/' || route === '') && req.method === 'POST') {
        return await handleOpBased(req);
      }
      return jsonError(404, 'NOT_FOUND', `unknown route: ${req.method} ${route}`, corsHeaders);
    } catch (error) {
      const mapped = mapGatewayError(error);
      return jsonError(mapped.status, mapped.code, mapped.message, corsHeaders);
    }
  };
}

// ── Streaming-Helfer (unverändert aus index.ts übernommen) ──────────

function streamNdjson(
  gateway: GatewayLike,
  request: AiGatewayRequest,
  governance: { decision: string; reasons: string[] } | undefined,
  onDone?: (usage: AiGatewayUsage | undefined, doneChunk?: AiStreamChunk) => Promise<boolean>,
  onFail?: (code: string) => Promise<void>,
): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (obj: unknown) => controller.enqueue(encoder.encode(`${JSON.stringify(obj)}\n`));
      let done = false;
      try {
        for await (const chunk of gateway.generateStream(request)) {
          if (chunk.event === 'done') {
            done = true;
            // Evidence-Abschluss VOR dem done-Chunk, damit ein Fehler markiert werden kann.
            const ok = onDone ? await onDone(chunk.usage, chunk) : true;
            send({ ok: true, ...chunk, ...(governance ? { governance } : {}), ...(ok ? {} : { evidence_status: 'incomplete' }) });
          } else {
            send({ ok: true, ...chunk });
          }
        }
        if (!done && onFail) await onFail('STREAM_INCOMPLETE');
      } catch (error) {
        const mapped = mapGatewayError(error);
        if (!done && onFail) await onFail(mapped.code);
        send({ ok: false, error: { code: mapped.code, message: mapped.message } });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { ...corsHeaders, 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function streamOpenAiCompat(
  gateway: GatewayLike,
  request: AiGatewayRequest,
  onDone?: (usage: AiGatewayUsage | undefined, doneChunk?: AiStreamChunk) => Promise<boolean>,
  onFail?: (code: string) => Promise<void>,
): Response {
  const encoder = new TextEncoder();
  const id = `chatcmpl-${request.trace_id ?? crypto.randomUUID()}`;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (obj: unknown) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
      let done = false;
      try {
        for await (const chunk of gateway.generateStream(request)) {
          if (chunk.event === 'delta' && chunk.text) {
            send({ id, object: 'chat.completion.chunk', choices: [{ index: 0, delta: { content: chunk.text }, finish_reason: null }] });
          }
          if (chunk.event === 'done') {
            done = true;
            const ok = onDone ? await onDone(chunk.usage, chunk) : true;
            send({ id, object: 'chat.completion.chunk', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], ...(ok ? {} : { evidence_status: 'incomplete' }) });
          }
        }
        if (!done && onFail) await onFail('STREAM_INCOMPLETE');
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      } catch (error) {
        const mapped = mapGatewayError(error);
        if (!done && onFail) await onFail(mapped.code);
        send({ error: { code: mapped.code, message: mapped.message } });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { ...corsHeaders, 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' },
  });
}
