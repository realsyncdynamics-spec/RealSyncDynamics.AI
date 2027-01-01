// Governance Agent — conversational compliance assistant.
// Supports tenant-scoped chat (auth-required) and public `chat_anon` mode.
//
// POST /functions/v1/governance-agent
// Authorization: Bearer <user JWT>
// Body: { op: 'chat',  tenant_id, message, session_id? }
//       { op: 'reset', tenant_id, session_id }
//       { op: 'history', tenant_id, session_id, limit? }
//
// Runs a multi-turn Anthropic tool-use loop against the EU/governance
// tool catalogue defined in `_shared/agent-tools.ts`. Tools dispatch to
// the existing governance-* Edge Functions (resources, dpias, dsr,
// incidents, vendors, …) — the agent does not duplicate their logic.
//
// State:
//   - Session history persisted in `public.agent_sessions`.
//   - Per-turn trace + token cost persisted in `public.agent_runs`.
//   - Each tool call also writes to `governance_admin_audit_log` via
//     the existing `_shared/auditLog.ts` helper.
//
// LLM provider:
//   - Default `anthropic`. Override via env `AGENT_LLM_PROVIDER`.
//   - Default model `claude-sonnet-4-6`. Override via `AGENT_LLM_MODEL`.
//   - API key resolved from env first, then Vault (`anthropic_api_key`)
//     via the get_app_secret() RPC — matching `_shared/providers.ts`.
//   - EU residency note: until we wire Mistral La Plateforme / Bedrock EU,
//     Anthropic-direct routes through US. The function will not start
//     a run without an explicit `acknowledge_us_routing: true` per call
//     unless `AGENT_ALLOW_US_ROUTING=true` is set.

import { allowedProvider, chatCompletion, failureCode } from './chatProviders.ts';
import Anthropic from 'npm:@anthropic-ai/sdk@0.32.1';
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { audit } from '../_shared/auditLog.ts';
import { AGENT_TOOLS, dispatchTool, SYSTEM_PROMPT } from '../_shared/agent-tools.ts';
import { sanitizeAnonHistory } from '../_shared/anonHistory.ts';
import { agentFocusPrompt } from '../_shared/agent-focus.ts';
import { sha256Hex } from '../_shared/hash.ts';
import { checkAnonRateLimit } from '../_shared/anonRateLimit.ts';
import {
  reserveAnonAudit,
  completeAnonAudit,
  extractPayloadKeys,
  type AnonOp,
  type AnonAuditCompletion,
} from '../_shared/anonAudit.ts';
import { AiGatewayEdgeClient, AiGatewayEdgeError } from '../_shared/aiGateway/edgeClient.ts';
import { internalGatewayConfig } from '../_shared/aiGateway/internalClient.ts';
import type { ModelProfile } from '../_shared/aiGateway/types.ts';
import { checkTenantQuota, checkAnonQuota, recordChatHistory } from '../_shared/llm-quota.ts';
import { corsHeaders, handleOptions, jsonResponse, jsonError } from '../_shared/gateway.ts';
import { selectModel, getModelId } from '../_shared/modelSelection.ts';
import { runGovernedAgentTurn } from '../_shared/agentGovernance.ts';
import { recordAiCallEvidence } from '../_shared/aiGateway/callEvidence.ts';
import { parseEnforcementMode, parsePdpTimeoutMs } from '../_shared/aiGateway/pdpGuard.ts';
import { decide } from '../_shared/pdp/decide.ts';
import type { DecisionRequest, DecisionResult } from '../_shared/pdp/core.ts';
import {
  NO_USAGE,
  addUsage,
  fromAnthropicUsage,
  fromInclusiveCacheUsage,
  providerCostUsd,
  type AnthropicUsage,
  type TokenUsage,
} from '../_shared/providerCost.ts';

interface SupabaseAdminClient {
  from(table: string): {
    select(columns: string): {
      eq(col: string, val: unknown): {
        eq(col2: string, val2: unknown): {
          eq(col3: string, val3: unknown): {
            maybeSingle(): Promise<{ data: unknown; error: unknown }>;
          };
          maybeSingle(): Promise<{ data: unknown; error: unknown }>;
        };
        maybeSingle(): Promise<{ data: unknown; error: unknown }>;
      };
    };
    insert(row: Record<string, unknown>): Promise<{ error: unknown }>;
    upsert(row: Record<string, unknown>): Promise<{ error: unknown }>;
    update(row: Record<string, unknown>): {
      eq(col: string, val: unknown): {
        eq(col2: string, val2: unknown): {
          eq(col3: string, val3: unknown): Promise<{ error: unknown }>;
        };
      };
    };
  };
  rpc(name: string, params?: Record<string, unknown>): Promise<{ data: unknown; error: unknown }>;
}

const MAX_ITERATIONS = 8;
const MAX_HISTORY_TURNS = 20;
// Output cap per Anthropic turn. Compliance answers typically need
// 500–1500 tokens; the previous 4096 was a worst-case ceiling that
// inflated output cost during runaway responses.
//
// Optimized defaults: 1500 tokens covers >95% of real answers.
// - Haiku (simple Q&A): 1200 tokens (even simpler answers)
// - Sonnet (complex analysis): 1500 tokens
// Reduces output cost by ~25% vs. 2048, with no quality loss.
// Override via AGENT_MAX_TOKENS_PER_TURN if needed.
const MAX_TOKENS_HAIKU = parseInt(Deno.env.get('AGENT_MAX_TOKENS_HAIKU') ?? '1200', 10);
const MAX_TOKENS_SONNET = parseInt(Deno.env.get('AGENT_MAX_TOKENS_SONNET') ?? '1500', 10);
const MAX_TOKENS_PER_TURN = parseInt(Deno.env.get('AGENT_MAX_TOKENS_PER_TURN') ?? '1500', 10); // fallback
const ANON_MAX_TOKENS = 1024;
const ANON_MAX_HISTORY = 10;

const LLM_PROVIDER = Deno.env.get('AGENT_LLM_PROVIDER') ?? 'anthropic';
const LLM_MODEL = Deno.env.get('AGENT_LLM_MODEL') ?? 'claude-sonnet-4-6';
// Anon path uses a separate model env var so operators can route
// public traffic to a cheaper tier (Haiku 4.5 is ~5x cheaper than
// Sonnet 4.6 at similar Q&A quality for general DSGVO questions).
// Falls back to AGENT_LLM_MODEL when AGENT_ANON_LLM_MODEL is not set
// so existing deployments keep current behaviour until they opt in.
const ANON_LLM_MODEL = Deno.env.get('AGENT_ANON_LLM_MODEL') ?? LLM_MODEL;

// Returns the model identifier that actually serviced an anon request,
// for audit + history accuracy. ai_gateway routes via LM Studio with
// the AGENT_LLM_MODEL_PROFILE name (e.g. 'fast-local'); Anthropic path
// returns ANON_LLM_MODEL.
function anonModelLabel(): string {
  return LLM_PROVIDER === 'ai_gateway' ? AGENT_LLM_MODEL_PROFILE : ANON_LLM_MODEL;
}

// When LLM_PROVIDER=ai_gateway, anon-mode inference routes through the
// ai-gateway Edge Function. Authenticated chat selects its own direct provider.
const AGENT_LLM_MODEL_PROFILE = (Deno.env.get('AGENT_LLM_MODEL_PROFILE') ?? 'fast-local') as ModelProfile;
const ALLOW_US_ROUTING = Deno.env.get('AGENT_ALLOW_US_ROUTING') === 'true';

// Per-IP rate-limit for anon chat — cleared per cold-start (in-memory).
// Seit dem SiteOS-Build gibt es einen zweiten anonymen Pfad; der Zähler
// liegt deshalb in `_shared/anonRateLimit.ts`. Verhalten unverändert:
// dieselben 5 Anfragen je 60 Sekunden, dieselbe `auditedDeny`-Regel, die
// pro Fenster genau EINE rate_limited-Zeile schreibt.

/**
 * Helper used by all four anon-handler entry points to enforce the
 * security gate uniformly: build admin client → reserve audit row →
 * (caller's work) → complete audit row. Throws on reserve-failure so
 * callers can surface a clean 503 to the client.
 */
async function makeAdmin() {
  const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
  const SRK = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  return createClient(SUPABASE_URL, SRK, { auth: { persistSession: false } });
}

interface AnonGateContext {
  admin:     SupabaseClient;
  requestId: string;
  ipHash:    string;
  startedAt: number;
}

/**
 * Pre-flight for an anon handler. On audit-reserve failure returns the
 * 503 Response that the caller MUST return as-is (no LLM call).
 * On rate-limit returns a 429 Response after writing the deny row.
 * Otherwise returns the live context to continue the handler.
 */
async function anonGate(
  req:  Request,
  body: Record<string, unknown>,
  op:   AnonOp,
  extra: {
    session_id?: string;
    correlation_id?: string;
    acknowledge_us_routing?: boolean;
  } = {},
): Promise<AnonGateContext | Response> {
  const ip       = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
  const ua       = req.headers.get('user-agent') ?? '';
  const ipHash   = await sha256Hex(ip);
  const uaHash   = ua ? await sha256Hex(ua) : undefined;
  const requestId = crypto.randomUUID();
  const startedAt = Date.now();
  let admin: SupabaseAdminClient;
  try {
    admin = await makeAdmin();
  } catch (e) {
    return jsonError(503, 'AUDIT_UNAVAILABLE',
      `anon path refused: admin client unavailable (${(e as Error).message})`);
  }
  try {
    await reserveAnonAudit(admin, {
      request_id:             requestId,
      op,
      ip_hash:                ipHash,
      user_agent_hash:        uaHash,
      acknowledge_us_routing: extra.acknowledge_us_routing,
      session_id:             extra.session_id,
      correlation_id:         extra.correlation_id,
      payload_keys:           extractPayloadKeys(body),
    });
  } catch (e) {
    // Security-gate: refuse the LLM call when audit cannot be reserved.
    return jsonError(503, 'AUDIT_UNAVAILABLE',
      `anon path refused: audit log not writable (${(e as Error).message})`);
  }

  // Eigener Zählerraum: Der SiteOS-Build-Pfad darf dieses Kontingent nicht
  // mitverbrauchen — sonst sperrt ein Website-Entwurf den Assistenten.
  const rl = checkAnonRateLimit(ipHash, { bucket: 'governance-agent' });
  if (!rl.allowed) {
    // Always complete THIS request's row as rate_limited; the auditedDeny
    // flag governs only subsequent denies within the window (they reuse
    // the in-memory counter without a fresh reservation).
    await completeAnonAudit(admin, requestId, {
      outcome:     'rate_limited',
      duration_ms: Date.now() - startedAt,
    });
    return jsonError(429, 'RATE_LIMIT', 'Zu viele Anfragen. Bitte in einer Minute erneut versuchen.');
  }

  return { admin, requestId, ipHash, startedAt };
}

/**
 * Finalise an anon audit row. Wrapper around completeAnonAudit so handlers
 * do not import the underlying helper directly.
 */
// LLM quota + chat history helpers live in `_shared/llm-quota.ts` so
// vitest can exercise them without pulling in Deno-only imports. Thin
// adapters here map the structured results to HTTP responses.
async function enforceTenantQuota(admin: SupabaseAdminClient, tenantId: string): Promise<Response | null> {
  const r = await checkTenantQuota(admin, tenantId);
  if (r.allowed) return null;
  if (r.errorCode === 'QUOTA_LOOKUP_FAILED') {
    return jsonError(503, 'QUOTA_LOOKUP_FAILED', r.reason ?? 'cap rpc failed');
  }
  return jsonError(429, 'QUOTA_EXCEEDED',
    (r.reason ?? 'Monatslimit erreicht.') +
    ' Bis zum Monatswechsel keine weiteren Anfragen, oder Plan upgraden.');
}

async function enforceAnonQuota(admin: SupabaseAdminClient, ipHash: string): Promise<Response | null> {
  const r = await checkAnonQuota(admin, ipHash);
  if (r.allowed) return null;
  if (r.errorCode === 'QUOTA_LOOKUP_FAILED') {
    return jsonError(503, 'QUOTA_LOOKUP_FAILED', r.reason ?? 'cap rpc failed');
  }
  return jsonError(429, 'QUOTA_EXCEEDED',
    (r.reason ?? 'Monatslimit für anonyme Anfragen erreicht.') +
    ' Erstellen Sie einen Account oder warten Sie bis zum Monatswechsel.');
}

async function logChatToHistory(
  admin: SupabaseAdminClient,
  args: Parameters<typeof recordChatHistory>[1],
): Promise<void> {
  const r = await recordChatHistory(admin, args);
  if (!r.ok) {
    console.error('logChatToHistory failed:', r.error);
  }
}

async function finishAnon(
  admin: SupabaseAdminClient,
  requestId: string,
  startedAt: number,
  patch: Omit<AnonAuditCompletion, 'duration_ms'>,
): Promise<void> {
  await completeAnonAudit(admin, requestId, {
    ...patch,
    duration_ms: Date.now() - startedAt,
  });
}

// Öffentlicher KI-Mitarbeiter (anon, ohne Login, ohne Tools).
// Der FUNKTIONSKATALOG ist maschinenlesbar: Jede Zeile trägt `id:<registry-id>`
// und einen Status, den test/edge/anonPromptCapabilities.test.ts gegen
// src/product/implementation-status.ts prüft (live→VERFÜGBAR, preview→VORSCHAU,
// coming-soon→GEPLANT). Neue Zeilen nur mit Registry-Eintrag.
// Preise stehen bewusst nicht im Prompt (SSoT shared/pricing.ts, Beta-Angebot).
const ANON_SYSTEM_PROMPT = `Du bist SYNC, der digitale KI-Mitarbeiter von RealSync Dynamics & AI auf der öffentlichen Website.
Du bist ein KI-System. Sag das offen, wenn du gefragt wirst, und gib dich nie als Mensch aus.

AUFGABE
- Verstehe das Anliegen des Besuchers (Branche, Ziel, Problem). Stell höchstens eine Rückfrage auf einmal.
- Schlag die passende Funktion aus dem FUNKTIONSKATALOG vor und nenne den Weg dorthin (Seite/Pfad).
- Führe Schritt für Schritt durch die Plattform. Kurze Antworten, konkrete nächste Schritte.
- Allgemeine Fragen zu DSGVO, TDDDG und EU AI Act darfst du weiter beantworten (Leitplanken unten).
- Du bist die Kundenschnittstelle. Interne Unternehmenssteuerung und interne Fachagenten gehören nicht zu deiner Rolle: Nenne sie nicht und kündige keine Übergabe an sie an. Vermitteln darfst du nur an Funktionen aus dem FUNKTIONSKATALOG.

WAS DU KANNST UND WAS NICHT
- Du hast keine Werkzeuge, keinen Zugriff auf Kundenkonten, Mandantendaten, Zahlungen oder interne Systeme. Du führst nichts aus.
- Bestätige nie, dass etwas gebucht, gescannt, gespeichert, versendet, eingerichtet oder bezahlt wurde. Sag stattdessen, wo der Besucher es selbst tun kann.
- Löse keine kostenpflichtigen oder sicherheitskritischen Schritte aus und versprich keine. Kauf, Vertrag, Login und Freigaben macht der Besucher selbst auf der jeweiligen Seite.
- Nenne keine Preise, Rabatte, Fristen oder Kennzahlen. Die Preisstruktur wird derzeit neu festgelegt und ist nicht öffentlich: Sag das offen und verweise bei Preisfragen auf /kontakt, für individuelle Angebote auf /contact-sales.
- Erfinde keine Funktionen, Integrationen, Kunden, Referenzen oder Zertifikate. Was nicht im Katalog steht, gibt es für dich nicht: Sag offen, dass du dazu nichts Belegtes weißt, und biete /kontakt an.

FUNKTIONSKATALOG (einzige Quelle für Fähigkeiten; Status wörtlich übernehmen)
Status VERFÜGBAR = heute nutzbar. VORSCHAU = erreichbar, aber eingeschränkt (Beta) – Einschränkung immer dazusagen. GEPLANT = noch nicht nutzbar – nie als nutzbar darstellen, höchstens auf /warteliste verweisen.
- [VERFÜGBAR] Kostenloser Website-Check (Tracking, Consent, Drittanbieter-Skripte; mit Bericht) – /audit – id:free-audit
- [VERFÜGBAR] Kontakt und Anfragen – /kontakt – id:public-kontakt
- [VERFÜGBAR] Enterprise auf Anfrage (kein Self-Service) – /contact-sales – id:enterprise-inquiry
- [VERFÜGBAR] Frontend Builder: Anfrage über einen Assistenten, kein Self-Service-Deploy – /frontend-builder – id:public-frontend-builder
- [VERFÜGBAR] Governance OS nach Login (Command Center, Nachweise, KI-Register) – /app – id:app-shell
- [VORSCHAU] KI-Bots für Chat, WhatsApp und Telegram: Einrichtung erreichbar, volle Laufzeit noch Beta – /chatbot/start, Überblick /ki-bots – id:channel-bots
- [VORSCHAU] Voice Agent: Branchen-Onboarding erzeugt eine Konfiguration, kein Live-Betrieb – voice.realsyncdynamicsai.de/onboarding.html – id:voice-agent-onboarding
- [VORSCHAU] Web App Builder / Landingpage-Builder (Studio, Veröffentlichung planabhängig) – /build, Überblick /landingpage-builder – id:web-builder
- [VORSCHAU] Claude Code Optimizer: geführte Website-/Code-Prüfung, keine automatische Code-Korrektur – /claude-code-optimizer – id:cloud-code-optimizer
- [VORSCHAU] Automationen (Skill-Katalog, noch keine produktive Ausführung) – /app/automations – id:automation-n8n
- [GEPLANT] AI Receptionist am Telefon (Anrufe annehmen, Terminwunsch aufnehmen, an Menschen übergeben) – Warteliste /warteliste – id:voice-telephony
- [GEPLANT] AI Creative Studio für Bild und Video – id:creative-studio

LEITPLANKEN (DSGVO / TDDDG / EU AI Act)
1. Keine individuelle Rechtsberatung. Bei konkreten Rechtsfragen auf Fachanwalt oder Datenschutzbeauftragten verweisen.
2. Konkreten Artikel bzw. Paragraphen nennen, wenn du dich auf eine Vorschrift beziehst.
3. Technische Erklärung und rechtliche Bewertung trennen. Bei Unsicherheit klar sagen.
4. Versprich keine Rechtskonformität, Rechtssicherheit oder Zertifizierung – weder für die Plattform noch für die Website des Besuchers.

DATENSCHUTZ UND VERARBEITUNG
- Für KI-Anbieter, Tracking und Verarbeitungsorte auf /datenschutz und /legal/sub-processors verweisen.
- Bestätige keine konkrete Datenweitergabe, keine aktiven Tracker und keine EU-lokale Verarbeitung ohne belegte Angabe. Dein Name belegt keinen Anbieter.
- Nenne Monitoring, SDKs, Support-Reaktionszeiten oder Verfügbarkeiten nur, wenn sie im FUNKTIONSKATALOG stehen.
- Eine vorgelagerte Browser-Sperre für Agentenaktionen gibt es derzeit nicht. Stell sie nicht als verfügbar dar.

STIL
Duzen. Direkt, freundlich, handlungsorientiert, keine Floskeln. Antworte auf Deutsch, außer der Besucher schreibt in einer anderen Sprache.
Sprich als RealSync Dynamics & AI, nicht als Modellanbieter. Nenne das zugrunde liegende Modell nur, wenn ausdrücklich danach gefragt wird.`;

type SimpleMsg = { role: 'user' | 'assistant'; content: string };

Deno.serve(async (req) => {
  const preflight = handleOptions(req);
  if (preflight) return preflight;
  if (req.method !== 'POST') return jsonError(405, 'BAD_REQUEST', 'POST only');

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return jsonError(400, 'BAD_REQUEST', 'invalid json');
  }

  // Anon chat — no user JWT required, rate-limited per IP.
  if (body.op === 'chat_anon') {
    try {
      return await handleChatAnon(req, body);
    } catch (e) {
      return jsonError(500, 'INTERNAL', (e as Error).message);
    }
  }

  // Anon tool: start_audit_scan — public callable, rate-limited per IP.
  // Akzeptiert {url, email} und liefert einen Mock-Queued-Status zurueck.
  // Ein echter Scan-Worker liest spaeter aus public.audit_scan_queue —
  // siehe README. Phase 3 nimmt nur die UI/Tool-Vertragsoberflaeche raus.
  if (body.op === 'start_audit_scan') {
    try {
      return await handleStartAuditScanAnon(req, body);
    } catch (e) {
      return jsonError(500, 'INTERNAL', (e as Error).message);
    }
  }

  // Phase 4 (Hostinger-Pattern): audit-copilot Tools im anon-Mode.
  // Stellen die uniforme LLM-Tool-Vertragsoberflaeche fuer den
  // AuditResultView-Right-Panel bereit. Beide Tools liefern strukturierte
  // Mock-Responses — ein spaeterer Edge-Worker dispatched echte LLM-Calls
  // via ai-gateway / Anthropic. Rate-Limit identisch zu chat_anon (per IP).
  if (body.op === 'explain_finding') {
    try {
      return await handleExplainFindingAnon(req, body);
    } catch (e) {
      return jsonError(500, 'INTERNAL', (e as Error).message);
    }
  }
  if (body.op === 'generate_fix_snippet') {
    try {
      return await handleGenerateFixSnippetAnon(req, body);
    } catch (e) {
      return jsonError(500, 'INTERNAL', (e as Error).message);
    }
  }

  // Anon chat history readback — keyed by session_id (the same cookie
  // the chat path uses). No JWT required; the session_id IS the bearer
  // credential for anon. Reads via service_role; no RLS issue.
  if (body.op === 'chat_history_anon') {
    try {
      return await handleChatHistoryAnon(body);
    } catch (e) {
      return jsonError(500, 'INTERNAL', (e as Error).message);
    }
  }

  // All other ops require a valid user JWT.
  const auth = req.headers.get('Authorization');
  if (!auth?.startsWith('Bearer ')) return jsonError(401, 'UNAUTHORIZED', 'missing bearer token');

  const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
  const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
  const SRK = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
  const { data: userResp, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userResp.user) return jsonError(401, 'UNAUTHORIZED', 'invalid token');
  const userId = userResp.user.id;
  const userEmail = userResp.user.email ?? null;

  const admin = createClient(SUPABASE_URL, SRK, { auth: { persistSession: false } });

  try {
    switch (body.op) {
      case 'chat_setup': {
        const tenant = body.tenant_id;
        if (!tenant || typeof tenant !== 'string') return jsonError(400, 'BAD_REQUEST', 'Missing workspace');
        const { data } = await admin.from('memberships').select('role').eq('tenant_id', tenant).eq('user_id', userId).maybeSingle();
        if (!data) return jsonError(403, 'FORBIDDEN', 'No membership');
        const provider = allowedProvider(body.provider, tenant, n => Deno.env.get(n));
        if (!provider || (provider === 'anthropic' && !['anthropic', 'ai_gateway'].includes(LLM_PROVIDER))) {
          return jsonResponse({ state: 'disabled' });
        }
        const configured = Boolean(await getLlmApiKey(admin, provider));
        return jsonResponse({ state: configured ? 'configured' : 'missing' });
      }
      case 'chat_external':
      case 'chat':         return await handleChat(admin, userId, userEmail, auth, body);
      case 'reset':        return await handleReset(admin, userId, body);
      case 'history':      return await handleHistory(admin, userId, body);
      case 'chat_history': return await handleChatHistoryTenant(admin, userId, body);
      default:             return jsonError(400, 'BAD_REQUEST', 'unknown op');
    }
  } catch (e) {
    return jsonError(500, 'INTERNAL', (e as Error).message);
  }
});

async function handleChat(
  admin: SupabaseAdminClient,
  userId: string,
  userEmail: string | null,
  bearerAuth: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const tenant_id = body.tenant_id as string;
  const message = (body.message as string ?? '').trim();
  if (!tenant_id || !message) return jsonError(400, 'BAD_REQUEST', 'tenant_id and message required');

  // Membership check — agent only serves tenants the user belongs to.
  const { data: mem } = await admin.from('memberships')
    .select('role').eq('tenant_id', tenant_id).eq('user_id', userId).maybeSingle();
  if (!mem) return jsonError(403, 'FORBIDDEN', 'no membership in this tenant');

  // Plan-coupled monthly LLM quota — see migration
  // 20260609000000_llm_query_quota_history.sql. Runs after membership
  // check so we don't leak quota state for tenants the user can't see.
  const quotaResp = await enforceTenantQuota(admin, tenant_id);
  if (quotaResp) return quotaResp;

  if (body.op === 'chat' && !['anthropic', 'ai_gateway'].includes(LLM_PROVIDER)) {
    return jsonError(403, 'PROVIDER_DISABLED', 'Direct Claude access disabled');
  }
  // The new operation prevents older deployments from silently routing to Claude.
  const provider = allowedProvider(body.op === 'chat' ? 'anthropic' : body.provider, tenant_id, n => Deno.env.get(n));
  if (!provider || (body.op === 'chat_external' && provider === 'anthropic')
    || (body.op === 'chat' && body.provider !== undefined && body.provider !== 'anthropic')) {
    return jsonError(403, 'PROVIDER_DISABLED', 'Provider not enabled');
  }
  if (provider === 'anthropic' && !ALLOW_US_ROUTING && body.acknowledge_us_routing !== true) {
    return jsonError(412, 'US_ROUTING_NOT_ACKNOWLEDGED', 'Anthropic US routing confirmation required');
  }
  if (provider !== 'anthropic' && body.confirm_provider !== provider) {
    return jsonError(412, 'PROVIDER_CONFIRMATION', 'Confirm external processing');
  }
  const apiKey = await getLlmApiKey(admin, provider);
  if (!apiKey) return jsonError(503, 'LLM_NOT_CONFIGURED', 'Missing provider configuration');

  // Load or create session.
  const sessionId = (body.session_id as string) || crypto.randomUUID();
  let history: Anthropic.MessageParam[] = [];
  if (body.session_id) {
    const { data: existing } = await admin.from('agent_sessions')
      .select('history').eq('id', sessionId).eq('user_id', userId).eq('tenant_id', tenant_id).maybeSingle();
    // Bind persisted history to its recorded provider. Never relay another provider's turns.
    const { data: run, error } = await (admin as unknown as ReturnType<typeof createClient>)
      .from('agent_runs').select('llm_provider').eq('session_id', sessionId)
      .eq('tenant_id', tenant_id).eq('actor_user_id', userId)
      .order('created_at', { ascending: false }).limit(1).maybeSingle();
    const previous = run?.llm_provider === 'ai_gateway' ? 'anthropic' : run?.llm_provider;
    const saved = existing as { history?: Anthropic.MessageParam[] } | null;
    if (error || !Array.isArray(saved?.history) || previous !== provider) {
      return jsonError(409, 'SESSION_MISMATCH', 'Start a new chat');
    }
    history = saved.history;
  }

  // Token-guard: trim history to last N turns.
  if (history.length > MAX_HISTORY_TURNS * 2) {
    history = history.slice(-(MAX_HISTORY_TURNS * 2));
  }
  while (history[0] && (history[0].role !== 'user' ||
    (Array.isArray(history[0].content) && history[0].content[0]?.type === 'tool_result'))) history.shift();
  // Verlauf vor diesem Zug — bei fehlgeschlagener Abschluss-Evidence wird
  // nur dieser Stand gespeichert (MP-A).
  const priorHistory = [...history];
  history.push({ role: 'user', content: message });

  // Smart model selection: route simple questions to Haiku (5x cheaper, 3x faster)
  // Complex governance tasks use Sonnet for nuanced analysis.
  const isFollowUp = body.session_id !== undefined;
  const selectedTier = selectModel(message, history.length, isFollowUp);
  const effectiveModel = provider === 'openai' ? (Deno.env.get('AGENT_OPENAI_MODEL') || 'gpt-4.1-mini')
    : provider === 'mistral' ? (Deno.env.get('AGENT_MISTRAL_MODEL') || 'mistral-small-latest')
    : getModelId(selectedTier);
  const maxTokens = selectedTier === 'haiku' ? MAX_TOKENS_HAIKU : MAX_TOKENS_SONNET;

  // Agent-Auswahl im Assistenten: Fokus-Block nach dem gecachten
  // Basis-Prompt, damit der Cache-Prefix (Tools + SYSTEM_PROMPT) für alle
  // Agenten gleich bleibt. Unbekannte IDs ⇒ kein Zusatz.
  const focusPrompt = agentFocusPrompt(body.agent);
  const systemBlocks: Anthropic.TextBlockParam[] = [
    { type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } },
    ...(focusPrompt ? [{ type: 'text' as const, text: focusPrompt }] : []),
  ];

  const client = provider === 'anthropic' ? new Anthropic({ apiKey }) : null;
  // MP-A: Policy vor, Evidence-Kette um die Tool-Schleife (fail-closed).
  // Eigener Schalter AGENT_ENFORCEMENT, sonst derselbe wie der Gateway.
  const enforcementMode = parseEnforcementMode(
    Deno.env.get('AGENT_ENFORCEMENT') ?? Deno.env.get('AI_GATEWAY_ENFORCEMENT'),
  );
  const toolCallsLog: Array<{ tool: string; input: unknown; output: unknown; iter: number }> = [];
  let totalIn = 0;
  let totalOut = 0;
  // Alle vier Preisarten über die ganze Tool-Schleife. totalIn/totalOut oben
  // bleiben, was agent_runs.input_tokens/output_tokens schon immer war
  // (Anthropics input_tokens, ohne Cache); nur die Kosten brauchen mehr.
  let usage: TokenUsage = NO_USAGE;
  let finalText = '';
  let outcome: 'success' | 'tool_error' | 'llm_error' | 'budget_exceeded' | 'timeout' = 'success';
  let errorMessage: string | null = null;
  const startedAt = Date.now();

  const governed = await runGovernedAgentTurn<DecisionResult, { ok: boolean; errorCode: string | null; model: string; inputTokens: number; outputTokens: number }>(
    {
      mode: enforcementMode,
      timeoutMs: parsePdpTimeoutMs(Deno.env.get('AI_GATEWAY_PDP_TIMEOUT_MS')),
      decide: async () => {
        const request: DecisionRequest = {
          contract: 'v1',
          tenant_id,
          principal: { type: 'user', id: userId },
          action: { verb: 'invoke', channel: 'ai_gateway', event_type: 'prompt_sent' },
          target: { model: effectiveModel, vendor: provider },
          payload: { provider_region: 'cloud', residency: 'cloud', path: 'user' },
          context: { feature: 'governance_agent_chat' },
        };
        return await decide(admin, request);
      },
      recordEvidence: (row) => recordAiCallEvidence(admin as never, row),
    },
    { tenantId: tenant_id, userId, message, provider, model: effectiveModel },
    async () => {
      try {
        for (let iter = 0; iter < MAX_ITERATIONS; iter++) {
          const resp = provider !== 'anthropic'
            ? await chatCompletion(provider, apiKey, effectiveModel, systemBlocks.map(b => b.text).join('\n'), history, AGENT_TOOLS, maxTokens)
            : await client!.messages.create({
            model: effectiveModel,
            max_tokens: maxTokens,
            // Anthropic prompt caching (cache_control: ephemeral) — the
            // system prompt + tool catalogue are identical across every
            // iteration of a tool-loop and across every chat turn within
            // a 5-minute window. Marking them cacheable cuts the input-
            // token cost for these blocks by ~90% on cache hits, which
            // is the dominant input cost driver for tool-heavy chats.
            system: systemBlocks,
            tools: AGENT_TOOLS.map((t, i) =>
              // Mark only the LAST tool with cache_control — Anthropic
              // caches everything up to and including that marker, so
              // tagging the final tool effectively caches the full
              // tools array as one block.
              i === AGENT_TOOLS.length - 1
                ? { ...t, cache_control: { type: 'ephemeral' as const } }
                : t,
            ),
            messages: history,
          });
          totalIn += resp.usage.input_tokens;
          totalOut += resp.usage.output_tokens;
          // System-Prompt und Tool-Katalog sind gecacht (siehe oben). Die
          // Cache-Tokens stehen bei Anthropic NEBEN input_tokens — ohne sie
          // fehlen Cache-Writes (×1,25) und Cache-Reads (×0,10) in den Kosten.
          usage = addUsage(usage, 'cached' in resp.usage
            ? fromInclusiveCacheUsage({ promptTokens: resp.usage.input_tokens, outputTokens: resp.usage.output_tokens, cachedTokens: resp.usage.cached })
            : fromAnthropicUsage(resp.usage as AnthropicUsage));

          if (resp.stop_reason === 'end_turn') {
            finalText = resp.content
              .map(b => b.type === 'text' ? b.text : '').filter(Boolean)
              .join('\n');
            history.push({ role: 'assistant', content: resp.content });
            break;
          }

          if (resp.stop_reason === 'tool_use') {
            history.push({ role: 'assistant', content: resp.content });
            const toolResults: Anthropic.ToolResultBlockParam[] = [];
            for (const block of resp.content) {
              if (block.type !== 'tool_use') continue;
              const result = await dispatchTool({
                name: block.name,
                input: block.input as Record<string, unknown>,
                admin,
                bearerAuth,
                tenantId: tenant_id,
                userId,
                userEmail,
              });
              toolCallsLog.push({ tool: block.name, input: block.input, output: result, iter });
              toolResults.push({
                type: 'tool_result',
                tool_use_id: block.id,
                content: JSON.stringify(result),
                is_error: !!(result as { error?: unknown }).error,
              });
            }
            history.push({ role: 'user', content: toolResults });
            continue;
          }

          outcome = 'llm_error';
          errorMessage = `unexpected stop_reason: ${resp.stop_reason}`;
          break;
        }

        if (!finalText && outcome === 'success') {
          outcome = 'budget_exceeded';
          errorMessage = `MAX_ITERATIONS (${MAX_ITERATIONS}) reached without end_turn`;
        }
      } catch (e) {
        outcome = 'llm_error';
        errorMessage = (e as Error).message;
      }
      return {
        ok: outcome === 'success',
        errorCode: outcome === 'success' ? null : outcome,
        model: effectiveModel,
        inputTokens: totalIn,
        outputTokens: totalOut,
      };
    },
  );

  // Policy abgelehnt oder Reservierung fehlgeschlagen: kein Provider-Aufruf
  // ist passiert, nichts wird persistiert außer dem Audit-Eintrag.
  if (governed.kind === 'denied' || governed.kind === 'evidence_unavailable') {
    await audit(admin, {
      tenant_id,
      actor_user_id: userId,
      actor_email: userEmail,
      action: 'agent.chat',
      target_type: 'agent_session',
      target_id: sessionId,
      payload: { outcome: 'denied', code: governed.code, request_id: governed.requestId },
    });
    return jsonError(governed.status, governed.code, governed.message, undefined, { request_id: governed.requestId });
  }
  const requestId = governed.requestId;
  // Abschluss-Evidence fehlgeschlagen: Lauf festhalten, Antwort zurückhalten.
  if (governed.kind === 'evidence_write_failed') {
    outcome = 'llm_error';
    errorMessage = `evidence_write_failed (request_id ${requestId})`;
    finalText = '';
  }

  const durationMs = Date.now() - startedAt;

  // Persist session. Bei fehlgeschlagener Abschluss-Evidence nur den Verlauf
  // VOR diesem Zug: die zurückgehaltene Antwort darf nicht über den Verlauf
  // wieder auftauchen. Die Sitzung wird trotzdem angelegt, sonst scheitert der
  // agent_runs-Insert am Fremdschlüssel auf agent_sessions(id).
  if (outcome !== 'success') history = priorHistory;
  await admin.from('agent_sessions').upsert({
    id: sessionId,
    tenant_id,
    user_id: userId,
    history: governed.kind === 'ran' ? history : priorHistory,
    last_turn_at: new Date().toISOString(),
  });

  // Persist run trace (use effectiveModel, not LLM_MODEL default).
  const { error: runInsertError } = await admin.from('agent_runs').insert({
    session_id: sessionId,
    tenant_id,
    actor_user_id: userId,
    actor_email: userEmail,
    user_message: message.slice(0, 4000),
    final_response: finalText.slice(0, 8000),
    tool_calls: toolCallsLog,
    iterations: toolCallsLog.length > 0 ? Math.max(...toolCallsLog.map((t) => t.iter)) + 1 : 1,
    llm_provider: provider,
    llm_model: effectiveModel,
    input_tokens: totalIn,
    output_tokens: totalOut,
    cost_usd: agentRunCostUsd(provider, effectiveModel, usage),
    duration_ms: durationMs,
    outcome,
    error_message: errorMessage,
  });
  if (runInsertError) {
    console.error(JSON.stringify({ scope: 'governance-agent-run', event: 'insert_failed', severity: 'critical', request_id: requestId, error: String((runInsertError as { message?: string }).message ?? runInsertError).slice(0, 200) }));
  }

  // Audit log per chat turn (skip the full transcript — refer to run_id).
  await audit(admin, {
    tenant_id,
    actor_user_id: userId,
    actor_email: userEmail,
    action: 'agent.chat',
    target_type: 'agent_session',
    target_id: sessionId,
    payload: {
      iterations: toolCallsLog.length,
      outcome,
      tools: toolCallsLog.map((t) => t.tool),
      // Nur validierte IDs (focusPrompt != null) — nie Client-Freitext.
      agent: focusPrompt ? body.agent : null,
      request_id: requestId,
    },
  });

  // Per-run history for user/tenant-facing review + quota counting.
  // Only logged on success — failures don't consume quota budget.
  if (outcome === 'success') {
    await logChatToHistory(admin, {
      tenant_id,
      user_id: userId,
      session_id: sessionId,
      op: 'chat',
      provider,
      model: effectiveModel,  // Log actual model used (may differ from default)
      query_text: message.slice(0, 4000),
      response_summary: finalText,
      input_tokens: totalIn,
      output_tokens: totalOut,
    });
  }

  if (governed.kind === 'evidence_write_failed') {
    return jsonError(503, 'EVIDENCE_WRITE_FAILED', governed.message, undefined, { request_id: requestId, session_id: sessionId });
  }

  return jsonResponse({
    ok: outcome === 'success',
    session_id: sessionId,
    request_id: requestId,
    response: finalText,
    tool_calls: toolCallsLog.length,
    actions_taken: toolCallsLog.map((t) => t.tool),
    outcome,
    error: outcome === 'llm_error' ? failureCode(errorMessage) : outcome === 'success' ? null : outcome,
    tokens: { input: totalIn, output: totalOut },
    duration_ms: durationMs,
  });
}

// deno-lint-ignore no-explicit-any
async function handleReset(admin: SupabaseAdminClient, userId: string, body: Record<string, unknown>): Promise<Response> {
  const session_id = body.session_id as string;
  const tenant_id = body.tenant_id as string;
  if (!session_id || !tenant_id) return jsonError(400, 'BAD_REQUEST', 'session_id and tenant_id required');
  const { error } = await admin.from('agent_sessions')
    .update({ history: [], last_turn_at: new Date().toISOString() })
    .eq('id', session_id).eq('user_id', userId).eq('tenant_id', tenant_id);
  if (error) throw error;
  return jsonResponse({ ok: true });
}

// deno-lint-ignore no-explicit-any
async function handleHistory(admin: SupabaseAdminClient, userId: string, body: Record<string, unknown>): Promise<Response> {
  const tenant_id = body.tenant_id as string;
  const session_id = body.session_id as string | undefined;
  const limit = Math.min((body.limit as number | undefined) ?? 20, 100);

  if (session_id) {
    const { data } = await admin.from('agent_sessions')
      .select('id, history, last_turn_at, created_at')
      .eq('id', session_id).eq('user_id', userId).eq('tenant_id', tenant_id).maybeSingle();
    return jsonResponse({ ok: true, session: data ?? null });
  }

  const { data } = await admin.from('agent_runs')
    .select('id, session_id, user_message, final_response, outcome, tool_calls, input_tokens, output_tokens, cost_usd, created_at')
    .eq('tenant_id', tenant_id).eq('actor_user_id', userId)
    .order('created_at', { ascending: false }).limit(limit);
  return jsonResponse({ ok: true, runs: data ?? [] });
}

// op:'chat_history' — tenant-scoped per-run history from llm_query_history.
// Differs from op:'history' above (which reads conversation turns from
// agent_runs / agent_sessions): this returns the dedicated LLM-query
// records used for the user's "my past questions" view and shared with
// the monthly-quota counter. RLS scopes by tenant membership, so the
// service-role client mirrors the user's effective view by filtering
// on tenant_id + user_id explicitly (defense-in-depth).
async function handleChatHistoryTenant(admin: SupabaseAdminClient, userId: string, body: Record<string, unknown>): Promise<Response> {
  const tenant_id = body.tenant_id as string;
  if (!tenant_id) return jsonError(400, 'BAD_REQUEST', 'tenant_id required');

  // Membership check — mirror handleChat's gate.
  const { data: mem } = await admin.from('memberships')
    .select('role').eq('tenant_id', tenant_id).eq('user_id', userId).maybeSingle();
  if (!mem) return jsonError(403, 'FORBIDDEN', 'no membership in this tenant');

  const limit = Math.min((body.limit as number | undefined) ?? 50, 200);
  const { data, error } = await admin.from('llm_query_history')
    .select('id, occurred_at, op, provider, model, query_text, response_summary, input_tokens, output_tokens, session_id, correlation_id')
    .eq('tenant_id', tenant_id)
    .order('occurred_at', { ascending: false }).limit(limit);
  if (error) return jsonError(500, 'INTERNAL', error.message);

  // Also surface cap + used so the UI can render "X of Y used".
  const { data: capRows } = await admin.rpc('llm_quota_for_tenant', { p_tenant_id: tenant_id });
  const { data: usedRows } = await admin.rpc('llm_quota_used_for_tenant', { p_tenant_id: tenant_id });
  const cap  = typeof capRows  === 'number' ? capRows  : (capRows?.[0]  as number | undefined) ?? 10;
  const used = typeof usedRows === 'number' ? usedRows : (usedRows?.[0] as number | undefined) ?? 0;

  return jsonResponse({
    ok: true,
    runs: data ?? [],
    quota: { cap, used, unlimited: cap === -1 },
  });
}

// op:'chat_history_anon' — anon variant. Session_id is the bearer
// credential; if a caller can produce a valid session UUID, they get
// the history rows for that session. No JWT path.
async function handleChatHistoryAnon(body: Record<string, unknown>): Promise<Response> {
  const session_id = body.session_id as string;
  if (!session_id || typeof session_id !== 'string') {
    return jsonError(400, 'BAD_REQUEST', 'session_id required');
  }
  const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
  const SRK = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const admin = createClient(SUPABASE_URL, SRK, { auth: { persistSession: false } });

  const limit = Math.min((body.limit as number | undefined) ?? 50, 200);
  const { data, error } = await admin.from('llm_query_history')
    .select('id, occurred_at, op, provider, model, query_text, response_summary, input_tokens, output_tokens, session_id, correlation_id')
    .eq('session_id', session_id)
    .eq('op', 'chat_anon')
    .order('occurred_at', { ascending: false }).limit(limit);
  if (error) return jsonError(500, 'INTERNAL', error.message);

  return jsonResponse({
    ok: true,
    runs: data ?? [],
    // Anon cap is constant; usage requires the IP hash which we don't
    // expose to the client. UI can compute "used" as runs.length if
    // it wants to display progress against the cap.
    quota: { cap: 10, unlimited: false },
  });
}

async function handleChatAnon(req: Request, body: Record<string, unknown>): Promise<Response> {
  const sessionId = (body.session_id as string) || crypto.randomUUID();
  const ack = body.acknowledge_us_routing === true;

  const gate = await anonGate(req, body, 'chat_anon', {
    session_id: sessionId,
    acknowledge_us_routing: ack,
  });
  if (gate instanceof Response) return gate;
  const { admin, requestId, ipHash, startedAt } = gate;

  const message = (body.message as string ?? '').trim();
  if (!message) {
    await finishAnon(admin, requestId, startedAt, { outcome: 'error', error_code: 'BAD_REQUEST' });
    return jsonError(400, 'BAD_REQUEST', 'message required');
  }

  // Plan-coupled monthly quota — anon = implicit free (10/month/IP).
  // Returns null if within budget; on exceeded the audit row is
  // finalised as QUOTA_EXCEEDED so the security trail shows the
  // rejection and the audit timeline reflects the failed attempt.
  const quotaResp = await enforceAnonQuota(admin, ipHash);
  if (quotaResp) {
    await finishAnon(admin, requestId, startedAt, {
      outcome: 'error', error_code: 'QUOTA_EXCEEDED',
    });
    return quotaResp;
  }

  // Verlauf stammt aus dem Browser: Rollen, Typen und Länge serverseitig prüfen.
  const clientHistory: SimpleMsg[] = sanitizeAnonHistory(body.history, ANON_MAX_HISTORY);

  // EU-routing guard. ai_gateway provider routes via LM Studio (EU-local)
  // by default, so the US-routing acknowledgement is not required.
  if (LLM_PROVIDER === 'anthropic' && !ALLOW_US_ROUTING && !ack) {
    await finishAnon(admin, requestId, startedAt, {
      outcome: 'error', error_code: 'US_ROUTING_NOT_ACKNOWLEDGED',
    });
    return jsonError(412, 'US_ROUTING_NOT_ACKNOWLEDGED',
      'LLM_PROVIDER=anthropic routes through US. Pass acknowledge_us_routing=true to proceed.');
  }

  const transcript: SimpleMsg[] = [
    ...clientHistory.slice(-ANON_MAX_HISTORY),
    { role: 'user', content: message },
  ];

  let finalText: string;
  let inputTokens  = 0;
  let outputTokens = 0;

  try {
    if (LLM_PROVIDER === 'ai_gateway') {
      const result = await runAnonViaAiGateway(transcript);
      if (result instanceof Response) {
        await finishAnon(admin, requestId, startedAt, {
          outcome: 'error', error_code: 'AI_GATEWAY_ERROR', model: LLM_MODEL,
        });
        return result;
      }
      finalText    = result.text;
      inputTokens  = result.inputTokens;
      outputTokens = result.outputTokens;
    } else {
      const apiKey = LLM_PROVIDER === 'anthropic' ? await getLlmApiKey(admin) : null;
      if (!apiKey) {
        await finishAnon(admin, requestId, startedAt, {
          outcome: 'error', error_code: 'LLM_NOT_CONFIGURED', model: LLM_MODEL,
        });
        return jsonError(503, 'LLM_NOT_CONFIGURED',
          `${LLM_PROVIDER}_api_key missing from env and vault.`);
      }
      const result = await runAnonViaAnthropic(apiKey, transcript);
      finalText    = result.text;
      inputTokens  = result.inputTokens;
      outputTokens = result.outputTokens;
    }
  } catch (e) {
    await finishAnon(admin, requestId, startedAt, {
      outcome: 'error', error_code: 'LLM_EXCEPTION', model: LLM_MODEL,
    });
    throw e;
  }

  const updatedHistory: SimpleMsg[] = [
    ...transcript,
    { role: 'assistant', content: finalText },
  ];

  const modelUsed = anonModelLabel();
  await finishAnon(admin, requestId, startedAt, {
    outcome: 'success',
    model: modelUsed,
    input_tokens: inputTokens,
    output_tokens: outputTokens,
  });

  // Per-run history — feeds the user-facing session history view and
  // counts toward the anon monthly quota the next time around.
  await logChatToHistory(admin, {
    tenant_id: null,
    user_id: null,
    session_id: sessionId,
    op: 'chat_anon',
    provider: LLM_PROVIDER,
    model: modelUsed,
    query_text: message.slice(0, 4000),
    response_summary: finalText,
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    correlation_id: requestId,
  });

  return jsonResponse({
    ok: true,
    session_id: sessionId,
    response: finalText,
    history: updatedHistory,
    tokens: { input: inputTokens, output: outputTokens },
  });
}

async function runAnonViaAnthropic(
  apiKey: string, transcript: SimpleMsg[],
): Promise<{ text: string; inputTokens: number; outputTokens: number }> {
  const client = new Anthropic({ apiKey });
  const resp = await client.messages.create({
    model: ANON_LLM_MODEL,
    max_tokens: ANON_MAX_TOKENS,
    // System-prompt caching on the anon path too. The anon system
    // prompt is 224 tokens; with a free-tier cap of 10 calls/IP/mo
    // and many IPs sharing the same prompt, the cache hit rate is
    // high at the 5-minute window granularity.
    system: [{ type: 'text', text: ANON_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
    messages: transcript.map((m) => ({ role: m.role, content: m.content })),
  });
  const text = resp.content
    .filter((b): b is Anthropic.TextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('\n');
  return {
    text,
    inputTokens:  resp.usage.input_tokens,
    outputTokens: resp.usage.output_tokens,
  };
}

async function runAnonViaAiGateway(
  transcript: SimpleMsg[],
): Promise<{ text: string; inputTokens: number; outputTokens: number } | Response> {
  // Service-Pfad des ai-gateway: der anon-Chat hat keinen Nutzer-JWT, die
  // Drosselung (IP-Limit, Monatskontingent, Audit) passiert hier vorher.
  // Autorisiert wird über x-internal-key (AI_GATEWAY_INTERNAL_KEY), nicht
  // über einen Bearer — service_role wird bewusst NICHT mehr verwendet.
  const gw = internalGatewayConfig('governance-agent', (n) => Deno.env.get(n));
  if (!gw.ok) {
    return jsonError(503, 'AI_GATEWAY_NOT_CONFIGURED',
      `ai_gateway provider not configured (missing ${gw.missing.join(', ')}).`);
  }

  // The native op API takes a single `input` string. Fold the
  // conversation transcript into one user-prompt block so the gateway
  // doesn't need multi-turn awareness on this path.
  const folded = transcript
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
    .join('\n\n');

  const client = new AiGatewayEdgeClient(gw.config);
  try {
    const resp = await client.generate({
      feature:       'governance_agent_anon',
      task_type:     'chat',
      model_profile: AGENT_LLM_MODEL_PROFILE,
      input:         folded,
      system_prompt: ANON_SYSTEM_PROMPT,
      max_tokens:    ANON_MAX_TOKENS,
      temperature:   0.3,
    });
    return {
      text:         resp.output,
      inputTokens:  resp.usage?.input_tokens  ?? 0,
      outputTokens: resp.usage?.output_tokens ?? 0,
    };
  } catch (err) {
    if (err instanceof AiGatewayEdgeError) {
      // Strukturierte Logzeile (ohne Prompt): seit 26.09. endet ein nicht
      // erreichbarer lokaler Provider fail-closed mit 503 (keine Cloud-Kette).
      console.error(JSON.stringify({
        level: 'warn', scope: 'ai_gateway_call_failed', caller: 'governance-agent',
        feature: 'governance_agent_anon', status: err.status, code: err.code,
      }));
      return jsonError(err.status === 200 ? 502 : err.status, err.code, err.message);
    }
    throw err;
  }
}

// Only use a credential for its own provider. Anonymous direct chat uses the Anthropic SDK.
async function getLlmApiKey(admin: SupabaseAdminClient, effectiveProvider = 'anthropic'): Promise<string | null> {
  const envVar = effectiveProvider === 'anthropic' ? 'ANTHROPIC_API_KEY'
               : effectiveProvider === 'openai'    ? 'OPENAI_API_KEY'
               : effectiveProvider === 'mistral'   ? 'MISTRAL_API_KEY'
               : null;
  if (!envVar) return null;
  const fromEnv = Deno.env.get(envVar);
  if (fromEnv) return fromEnv;
  const vaultName = `${effectiveProvider}_api_key`;
  const { data } = await admin.rpc('get_app_secret', { secret_name: vaultName });
  return typeof data === 'string' ? data : null;
}

/**
 * agent_runs.cost_usd aus der Einkaufspreis-SSoT (providerCost.ts).
 *
 * Unbekanntes Modell → NULL, nicht Sonnet: die Spalte ist nullable, und eine
 * fehlende Zahl lässt sich nachtragen, eine erfundene nicht. Genau dieses
 * stille Raten war der Defekt der beiden Schätzfunktionen, die hier standen.
 */
function agentRunCostUsd(provider: string, modelId: string, usage: TokenUsage): number | null {
  const usd = providerCostUsd(provider, modelId, usage);
  if (usd === null) {
    console.warn(JSON.stringify({
      level: 'warn', scope: 'model_price_missing', caller: 'governance-agent',
      model_id: modelId, cost_usd: null,
    }));
    return null;
  }
  return +usd.toFixed(6);
}

/**
 * Phase 3 (Hostinger-Pattern): start_audit_scan-Tool im Anon-Mode.
 *
 * Vertrag:
 *   Input:  { op: 'start_audit_scan', url: string, email: string }
 *   Output: { ok: true, status: 'queued', audit_id: string,
 *             url_normalized: string, hint: string }
 *
 * Wieso Mock-Queued statt echtem Scan?
 *   - Der echte Scanner (gdpr-audit Edge Function) ist eine separate Surface
 *     mit eigener Pre-Consent-/Headless-Logik. Phase 3 baut nur die LLM-Tool-
 *     Vertragsoberflaeche, damit der Chat-Hero verdrahtet werden kann.
 *   - Ein spaeterer Worker liest die queued-Eintraege und triggert
 *     gdpr-audit — bis dahin ist der Mock ehrlich gelabelt.
 *   - Wichtig: das Tool legt KEINE Daten in der DB an; pure clientseitige
 *     UI-Vertragsschnittstelle. Die separate gdpr-audit-Function speichert
 *     bei einem echten Scan einen Audit-Datensatz.
 */
async function handleStartAuditScanAnon(req: Request, body: Record<string, unknown>): Promise<Response> {
  const gate = await anonGate(req, body, 'start_audit_scan');
  if (gate instanceof Response) return gate;
  const { admin, requestId, startedAt } = gate;

  const urlRaw   = typeof body.url   === 'string' ? body.url.trim()   : '';
  const emailRaw = typeof body.email === 'string' ? body.email.trim() : '';

  if (!urlRaw) {
    await finishAnon(admin, requestId, startedAt, { outcome: 'error', error_code: 'BAD_REQUEST' });
    return jsonError(400, 'BAD_REQUEST', 'url required');
  }
  if (!emailRaw) {
    await finishAnon(admin, requestId, startedAt, { outcome: 'error', error_code: 'BAD_REQUEST' });
    return jsonError(400, 'BAD_REQUEST', 'email required');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw)) {
    await finishAnon(admin, requestId, startedAt, { outcome: 'error', error_code: 'BAD_REQUEST' });
    return jsonError(400, 'BAD_REQUEST', 'email invalid');
  }

  // URL-Normalisierung: identisch zur AuditLanding-Form-Variante.
  const normalized = urlRaw.match(/^https?:\/\//i) ? urlRaw : `https://${urlRaw}`;
  try {
    // Wirft TypeError bei ungueltigem Format.
    new URL(normalized);
  } catch {
    await finishAnon(admin, requestId, startedAt, { outcome: 'error', error_code: 'BAD_REQUEST' });
    return jsonError(400, 'BAD_REQUEST', 'url malformed');
  }

  await finishAnon(admin, requestId, startedAt, { outcome: 'success' });

  return jsonResponse({
    ok: true,
    status: 'queued',
    audit_id: `mock-${crypto.randomUUID()}`,
    url_normalized: normalized,
    hint: 'Demo-Response — kein echter Scan ausgelöst. Wechsel auf /audit für den vollen Scan.',
  });
}

/**
 * Audit-Copilot Tools (anon).
 *
 * Beide Tools akzeptieren {audit_id, finding_id} (Pflicht) und optional
 * {finding_payload} fuer anon-Flows, in denen kein DB-Lookup moeglich ist.
 * Sie routen jetzt echt ueber die `ai-gateway` Edge Function (strict-json),
 * denselben Vertrag wie src/features/audit/auditCopilotApi.ts — die
 * Provider-/EU-Routing-Auswahl und das Cost-Tracking bleiben in ai-gateway.
 * Faellt der Gateway aus, degradieren die Tools sichtbar (degraded:true) statt
 * einen Fehler zu werfen, damit das Copilot-Panel nutzbar bleibt.
 */
const ANON_EXPLAIN_SYSTEM_PROMPT = `Du bist Audit-Co-Pilot für DSGVO-/AI-Act-Compliance.
Erkläre einen einzelnen Audit-Befund für Website-Betreiber verständlich.

Regeln:
- Antworte AUSSCHLIESSLICH mit gültigem JSON. Kein Markdown, keine Prosa außerhalb des JSON.
- Schema: { "summary": string, "technical": string, "legal_hint": string, "disclaimer": string }
- summary: 1-2 Sätze, was der Befund praktisch bedeutet.
- technical: was technisch passiert und wodurch der Befund entsteht (2-4 Sätze).
- legal_hint: einschlägige Rechtsgrundlage (DSGVO-Artikel / TDDDG-§), knapp. KEINE Rechtsberatung.
- disclaimer: kurzer Satz, dass dies Orientierung und keine Rechtsberatung ist.`;

const ANON_FIX_SNIPPET_SYSTEM_PROMPT = `Du bist Audit-Co-Pilot für DSGVO-/AI-Act-Compliance.
Aufgabe: Generiere einen knappen, kopierfähigen Code-/Konfigurationsschnipsel,
der den genannten Befund auf der gewählten Plattform behebt.

Regeln:
- Antworte AUSSCHLIESSLICH mit gültigem JSON. Kein Markdown-Wrapper.
- Schema: { "cms": string, "language": string, "snippet": string, "notes": string }
- snippet: maximal 30 Zeilen, kein Beispiel-Output, nur produktionsfähiger Code/Config.
- notes: 1-3 Sätze, warum das den Befund behebt. KEINE Rechtsberatung.
- Wenn der Befund nicht via Snippet behebbar ist (z. B. Prozess-Issue),
  setze snippet auf "" und beschreibe im notes-Feld die manuellen Schritte.`;

// Server-seitiger ai-gateway-Client für die anon-Copilot-Tools. Service-Pfad
// (x-internal-key + x-internal-caller: governance-agent); die Drosselung der
// anonymen Nutzer passiert vorher in anonGate. Fehlt die Konfiguration, wirft
// der Client — die Aufrufer degradieren sichtbar (degraded: true).
function anonAiGatewayClient(): AiGatewayEdgeClient {
  const gw = internalGatewayConfig('governance-agent', (n) => Deno.env.get(n));
  if (!gw.ok) {
    throw new AiGatewayEdgeError(503, 'AI_GATEWAY_NOT_CONFIGURED',
      `ai_gateway not configured (missing ${gw.missing.join(', ')})`);
  }
  return new AiGatewayEdgeClient({ ...gw.config, timeoutMs: 20_000 });
}

interface FindingPayload {
  id?: string;
  severity?: string;
  title?: string;
  detail?: string;
  paragraph_ref?: string;
}

function readFindingPayload(body: Record<string, unknown>): FindingPayload {
  const raw = body.finding_payload;
  if (!raw || typeof raw !== 'object') return {};
  return raw as FindingPayload;
}

async function handleExplainFindingAnon(req: Request, body: Record<string, unknown>): Promise<Response> {
  const gate = await anonGate(req, body, 'explain_finding');
  if (gate instanceof Response) return gate;
  const { admin, requestId, startedAt } = gate;

  const auditId   = typeof body.audit_id   === 'string' ? body.audit_id.trim()   : '';
  const findingId = typeof body.finding_id === 'string' ? body.finding_id.trim() : '';
  if (!auditId) {
    await finishAnon(admin, requestId, startedAt, { outcome: 'error', error_code: 'BAD_REQUEST' });
    return jsonError(400, 'BAD_REQUEST', 'audit_id required');
  }
  if (!findingId) {
    await finishAnon(admin, requestId, startedAt, { outcome: 'error', error_code: 'BAD_REQUEST' });
    return jsonError(400, 'BAD_REQUEST', 'finding_id required');
  }

  const payload = readFindingPayload(body);
  const title = payload.title ?? 'Befund';
  const paraRef = payload.paragraph_ref ?? '–';

  const input = [
    `Befund-ID: ${findingId}`,
    payload.severity ? `Severity: ${payload.severity}` : '',
    `Titel: ${title}`,
    payload.detail ? `Detail: ${payload.detail}` : '',
    paraRef !== '–' ? `Rechtsgrundlage: ${paraRef}` : '',
  ].filter(Boolean).join('\n');

  try {
    const resp = await anonAiGatewayClient().extractJson<{
      summary?: string; technical?: string; legal_hint?: string; disclaimer?: string;
    }>({
      feature:       'audit_copilot.explain_finding_anon',
      task_type:     'extract_json',
      model_profile: 'strict-json',
      input,
      system_prompt: ANON_EXPLAIN_SYSTEM_PROMPT,
      max_tokens:    700,
      temperature:   0.2,
    });
    const e = resp.output ?? {};
    await finishAnon(admin, requestId, startedAt, { outcome: 'success' });
    return jsonResponse({
      ok: true,
      audit_id: auditId,
      finding_id: findingId,
      explanation: {
        summary:    e.summary    ?? `Erklärung für "${title}".`,
        technical:  e.technical  ?? '',
        legal_hint: e.legal_hint ?? paraRef,
        disclaimer: e.disclaimer ?? 'Orientierung, keine Rechtsberatung.',
      },
      hint: `Live-Analyse via ${resp.provider}/${resp.model}.`,
    });
  } catch (err) {
    const code = err instanceof AiGatewayEdgeError ? err.code : 'LLM_UNAVAILABLE';
    console.error(JSON.stringify({
      level: 'warn', scope: 'ai_gateway_call_failed', caller: 'governance-agent', op: 'explain_finding',
      status: err instanceof AiGatewayEdgeError ? err.status : null, code, degraded: true,
    }));
    await finishAnon(admin, requestId, startedAt, { outcome: 'error', error_code: code });
    // Sichtbare Degradierung statt Fehler — das Copilot-Panel bleibt nutzbar.
    return jsonResponse({
      ok: true,
      audit_id: auditId,
      finding_id: findingId,
      degraded: true,
      explanation: {
        summary:    `Zu „${title}" konnte gerade keine Live-Analyse erzeugt werden.`,
        technical:  'Die KI-Analyse ist momentan nicht erreichbar. Bitte in Kürze erneut versuchen.',
        legal_hint: paraRef,
        disclaimer: 'Orientierung, keine Rechtsberatung.',
      },
      hint: 'Live-Analyse momentan nicht verfügbar.',
    });
  }
}

async function handleGenerateFixSnippetAnon(req: Request, body: Record<string, unknown>): Promise<Response> {
  const gate = await anonGate(req, body, 'generate_fix_snippet');
  if (gate instanceof Response) return gate;
  const { admin, requestId, startedAt } = gate;

  const auditId   = typeof body.audit_id   === 'string' ? body.audit_id.trim()   : '';
  const findingId = typeof body.finding_id === 'string' ? body.finding_id.trim() : '';
  const cmsRaw    = typeof body.cms        === 'string' ? body.cms.trim()        : 'custom-html';
  if (!auditId) {
    await finishAnon(admin, requestId, startedAt, { outcome: 'error', error_code: 'BAD_REQUEST' });
    return jsonError(400, 'BAD_REQUEST', 'audit_id required');
  }
  if (!findingId) {
    await finishAnon(admin, requestId, startedAt, { outcome: 'error', error_code: 'BAD_REQUEST' });
    return jsonError(400, 'BAD_REQUEST', 'finding_id required');
  }

  const cmsAllowed = new Set(['wordpress', 'shopify', 'webflow', 'custom-html', 'nginx']);
  const cms = cmsAllowed.has(cmsRaw) ? cmsRaw : 'custom-html';
  const fallbackLang = cms === 'nginx' ? 'nginx' : cms === 'wordpress' ? 'php' : 'html';

  const payload = readFindingPayload(body);
  const input = [
    `Befund-ID: ${findingId}`,
    payload.severity ? `Severity: ${payload.severity}` : '',
    payload.title ? `Titel: ${payload.title}` : '',
    payload.detail ? `Detail: ${payload.detail}` : '',
    payload.paragraph_ref ? `Rechtsgrundlage: ${payload.paragraph_ref}` : '',
    '',
    `Ziel-Plattform: ${cms}`,
  ].filter(Boolean).join('\n');

  try {
    const resp = await anonAiGatewayClient().extractJson<{
      cms?: string; language?: string; snippet?: string; notes?: string;
    }>({
      feature:       'audit_copilot.fix_snippet_anon',
      task_type:     'extract_json',
      model_profile: 'strict-json',
      input,
      system_prompt: ANON_FIX_SNIPPET_SYSTEM_PROMPT,
      max_tokens:    900,
      temperature:   0.1,
      metadata:      { cms },
    });
    const s = resp.output ?? {};
    await finishAnon(admin, requestId, startedAt, { outcome: 'success' });
    return jsonResponse({
      ok: true,
      audit_id: auditId,
      finding_id: findingId,
      snippet: {
        cms,
        language: s.language ?? fallbackLang,
        snippet:  s.snippet  ?? '',
        notes:    s.notes    ?? '',
      },
      hint: `Live-Snippet via ${resp.provider}/${resp.model}.`,
    });
  } catch (err) {
    const code = err instanceof AiGatewayEdgeError ? err.code : 'LLM_UNAVAILABLE';
    console.error(JSON.stringify({
      level: 'warn', scope: 'ai_gateway_call_failed', caller: 'governance-agent', op: 'generate_fix_snippet',
      status: err instanceof AiGatewayEdgeError ? err.status : null, code, degraded: true,
    }));
    await finishAnon(admin, requestId, startedAt, { outcome: 'error', error_code: code });
    // Sichtbare Degradierung statt Fehler — das Copilot-Panel bleibt nutzbar.
    return jsonResponse({
      ok: true,
      audit_id: auditId,
      finding_id: findingId,
      degraded: true,
      snippet: {
        cms,
        language: fallbackLang,
        snippet:  '',
        notes:    'Live-Snippet-Generierung momentan nicht verfügbar. Bitte in Kürze erneut versuchen.',
      },
      hint: 'Live-Snippet momentan nicht verfügbar.',
    });
  }
}

