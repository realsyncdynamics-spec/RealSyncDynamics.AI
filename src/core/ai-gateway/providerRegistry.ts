// Provider-Registry — Vertrag, keine Laufzeit-Anbindung.
//
// Hält je KI-Anbieter fest, WAS er darf: Kategorie, Verarbeitungsort,
// Herkunft des Einkaufspreises, Lizenzlage der Ausgaben und die Fundstellen im
// Code als Herkunftsnachweis. Dazu zwei reine Entscheidungsfunktionen:
//
//   evaluateProvider()    — darf Anbieter X diese Anfrage bedienen? (mit Gründen)
//   filterFallbackChain() — welche Ausweichanbieter bleiben übrig, ohne dass ein
//                           automatischer Wechsel Datenschutz-, Freigabe- oder
//                           Kostenregeln bricht?
//
// ## Grenzen dieses Moduls
//
// - Es kommen KEINE neuen Anbieter hinzu. Gelistet ist nur, was der Code heute
//   schon anspricht; jede Zeile nennt die Dateien, die das belegen.
// - Es werden KEINE Zahlen erfunden. Einkaufspreise stehen ausschließlich in
//   `shared/model-prices.ts` und werden je (Anbieter, Modell) nachgeschlagen.
// - Verarbeitungsort ist `unverified`, solange kein Vertrag/AVV im Repo belegt
//   ist. Ein per Env überschreibbarer Default-Endpunkt ist KEIN Beleg.
// - Selbst gehostete Anbieter (LM Studio, Ollama) gelten nur dann als lokal,
//   wenn der Betreiber das serverseitig bestätigt (`localRegionVerified`, wie
//   `AI_GATEWAY_LOCAL_REGION=eu` in `_shared/aiGateway/callEvidence.ts`) —
//   der Endpunkt ist frei konfigurierbar, also kein EU-Default
//   (`ai-gateway/index.ts`, `callEvidence.ts`).
// - Noch nicht verdrahtet: Gateway, `_shared/providers.ts` und die direkten
//   Edge-Aufrufe lesen die Registry nicht. Das ist ADR 0013 e) / PR-3 und
//   braucht die Owner-Entscheidung E4. Bis dahin gilt die strengere Variante.
//
// ## Request vs. Policy
//
// `ProviderRequest` beschreibt die Anfrage (Kategorie, Datenklasse, Modell).
// `ProviderPolicy` enthält alles, was Rechte gewährt (Freigaben, Einwilligung,
// Residenz, E4-Regel) und entsteht nur über `createProviderPolicy` — mit einer
// Symbol-Marke, die aus JSON (Request-Body) nicht herstellbar ist. Eine Policy
// ohne Marke wird abgelehnt (fail-closed). Mandant, Rechte und Einwilligung
// kommen damit nie aus dem Request-Body.
//
// Importiert nur Typen und die importfreie Preisdatei — läuft in Browser,
// Node und Deno.

import { priceFor } from '../../../shared/model-prices';
import type { ProviderId as GatewayProviderId } from './types';

// ─── Datenklassen ───────────────────────────────────────────────────────────

/**
 * Vokabular wie `AiDataClass` in `_shared/policy-engine.ts` und
 * `DataClassification` in `_shared/pdp/classify.ts`.
 */
export type AiDataClass =
  | 'public'
  | 'internal'
  | 'confidential'
  | 'personal_data'
  | 'special_category'
  | 'unknown';

export const DATA_CLASSES: readonly AiDataClass[] = [
  'public',
  'internal',
  'confidential',
  'personal_data',
  'special_category',
  'unknown',
];

export function isAiDataClass(value: unknown): value is AiDataClass {
  return typeof value === 'string' && (DATA_CLASSES as readonly string[]).includes(value);
}

/**
 * Schutzbedarf für die ANBIETERWAHL, aufsteigend.
 *
 * Bewusste Abweichung von `pdp/classify.ts`: Dort liegt `unknown` UNTER
 * `public` und wird über `uncertain` abgeschwächt — richtig für Regeltreffer.
 * Für die Frage „darf diese Anfrage das Haus verlassen?“ ist Nichtwissen kein
 * Freibrief: `unknown` zählt hier wie `special_category` (nur verifiziert
 * lokal). Das sperrt Cloud für unklassifizierte Anfragen; ob ein explizit
 * gewähltes Cloud-Profil das übersteuern darf, ist Teil von E4.
 */
const ROUTING_SENSITIVITY: Record<AiDataClass, number> = {
  public: 0,
  internal: 1,
  confidential: 2,
  personal_data: 3,
  special_category: 4,
  unknown: 4,
};

export function isPersonalOrStricter(dataClass: AiDataClass): boolean {
  return ROUTING_SENSITIVITY[dataClass] >= ROUTING_SENSITIVITY.personal_data;
}

// ─── Kategorien ─────────────────────────────────────────────────────────────

export type ProviderCategory =
  | 'text'
  | 'embedding'
  | 'speech_to_text'
  | 'text_to_speech'
  | 'realtime_voice'
  | 'voice_clone'
  | 'avatar'
  | 'image'
  | 'video'
  | 'music';

/** Kategorien, die eine reale Person nachbilden — nur mit Einwilligung. */
export const CONSENT_CATEGORIES: readonly ProviderCategory[] = ['voice_clone', 'avatar'];

/**
 * Kategorien, die Stimme oder Abbild natürlicher Personen verarbeiten. Ihre
 * Datenklasse ist mindestens `personal_data`, egal was die Anfrage angibt.
 */
export const PERSONAL_FLOOR_CATEGORIES: readonly ProviderCategory[] = [
  'speech_to_text',
  'realtime_voice',
  'voice_clone',
  'avatar',
];

// ─── Registry ───────────────────────────────────────────────────────────────

/**
 * Verarbeitungsort laut Registry.
 * - `self_hosted`: eigener Endpunkt; lokal nur mit `localRegionVerified`.
 * - `eu`: vertraglich EU-residiert, im Repo belegt (heute: kein Anbieter).
 * - `non_eu`: belegt außerhalb der EU.
 * - `unverified`: nicht belegt — wird wie `non_eu` behandelt.
 */
export type ProcessingRegion = 'self_hosted' | 'eu' | 'non_eu' | 'unverified';

/** Ort nach Auswertung der Policy. */
export type EffectiveRegion = 'local' | 'eu' | 'non_eu' | 'unverified';

const REGION_RANK: Record<EffectiveRegion, number> = { local: 0, eu: 1, non_eu: 2, unverified: 2 };

/** Wäre der Wechsel von `from` nach `to` eine Verschlechterung des Verarbeitungsorts? */
export function isRegionDowngrade(from: EffectiveRegion, to: EffectiveRegion): boolean {
  return REGION_RANK[to] > REGION_RANK[from];
}

/**
 * Herkunft des Einkaufspreises.
 * - `model_prices`: je Modell in `shared/model-prices.ts` (Schlüssel `provider`).
 * - `self_hosted`: keine Tokenkosten beim Anbieter.
 * - `not_documented`: kein belegter Preis — Kosten unkontrollierbar.
 */
export type PricingSource =
  | { kind: 'model_prices'; provider: string }
  | { kind: 'self_hosted' }
  | { kind: 'not_documented' };

/** Lizenzlage der Ausgaben für kommerzielle Nutzung durch Mandanten. */
export type OutputLicense = 'model_dependent' | 'unverified';

/**
 * Wie der Code den Anbieter heute erreicht.
 * - `gateway`: Adapter im AI Gateway.
 * - `ai_tools`: `_shared/providers.ts` (runAiTool-Pfad).
 * - `direct_edge`: Edge Function ruft die Anbieter-API direkt (umgeht beide).
 * - `external_runtime`: eigene Laufzeit außerhalb des Gateways (Voice).
 * - `test_only`: nur für Tests, nie produktiv auswählbar.
 */
export type IntegrationPath = 'gateway' | 'ai_tools' | 'direct_edge' | 'external_runtime' | 'test_only';

export interface ProviderEntry {
  id: string;
  label: string;
  categories: readonly ProviderCategory[];
  region: ProcessingRegion;
  pricing: PricingSource;
  outputLicense: OutputLicense;
  integration: readonly IntegrationPath[];
  /** Herkunftsnachweis: Dateien, die den Anbieter heute ansprechen. */
  evidence: readonly string[];
  note?: string;
}

export const PROVIDER_REGISTRY: readonly ProviderEntry[] = [
  {
    id: 'lm_studio',
    label: 'LM Studio (selbst gehostet)',
    categories: ['text', 'embedding'],
    region: 'self_hosted',
    pricing: { kind: 'self_hosted' },
    outputLicense: 'model_dependent',
    integration: ['gateway'],
    evidence: [
      'src/core/ai-gateway/providers/lmStudioAdapter.ts',
      'supabase/functions/_shared/aiGateway/lmStudioAdapter.ts',
    ],
    note: 'Endpunkt per LM_STUDIO_BASE_URL frei konfigurierbar.',
  },
  {
    id: 'ollama',
    label: 'Ollama (selbst gehostet)',
    categories: ['text', 'embedding'],
    region: 'self_hosted',
    pricing: { kind: 'self_hosted' },
    outputLicense: 'model_dependent',
    integration: ['gateway', 'ai_tools'],
    evidence: [
      'src/core/ai-gateway/providers/ollamaAdapter.ts',
      'supabase/functions/_shared/aiGateway/ollamaAdapter.ts',
      'supabase/functions/_shared/providers.ts',
    ],
    note: 'Endpunkt per OLLAMA_URL frei konfigurierbar.',
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    categories: ['text'],
    region: 'unverified',
    pricing: { kind: 'model_prices', provider: 'anthropic' },
    outputLicense: 'unverified',
    integration: ['gateway', 'ai_tools', 'direct_edge'],
    evidence: [
      'src/core/ai-gateway/providers/anthropicAdapter.ts',
      'supabase/functions/_shared/aiGateway/anthropicAdapter.ts',
      'supabase/functions/_shared/providers.ts',
      'supabase/functions/ai-act-classify/index.ts',
      'supabase/functions/website-maintenance-agent/index.ts',
      'supabase/functions/website-operations-agent/index.ts',
    ],
  },
  {
    id: 'openai',
    label: 'OpenAI',
    categories: ['text', 'embedding'],
    region: 'unverified',
    pricing: { kind: 'not_documented' },
    outputLicense: 'unverified',
    integration: ['gateway', 'ai_tools', 'direct_edge'],
    evidence: [
      'src/core/ai-gateway/providers/openaiAdapter.ts',
      'supabase/functions/_shared/aiGateway/openaiAdapter.ts',
      'supabase/functions/_shared/providers.ts',
      'supabase/functions/ai-act-classify/index.ts',
      'supabase/functions/legal-embed/index.ts',
      'supabase/functions/legal-retrieve/index.ts',
    ],
  },
  {
    id: 'google',
    label: 'Google Gemini',
    categories: ['text'],
    region: 'unverified',
    pricing: { kind: 'not_documented' },
    outputLicense: 'unverified',
    integration: ['ai_tools'],
    evidence: ['supabase/functions/_shared/providers.ts'],
    note: 'Im Browser stillgelegt (src/lib/gemini.ts wirft); nur serverseitig über runAiTool.',
  },
  {
    id: 'xai',
    label: 'xAI Grok Realtime',
    categories: ['realtime_voice'],
    region: 'unverified',
    pricing: { kind: 'not_documented' },
    outputLicense: 'unverified',
    integration: ['external_runtime'],
    evidence: [
      'apps/agent-runtime/src/providers/grok-provider.ts',
      'src/lib/company-voice/grok-relay.ts',
    ],
    note:
      'Voice-Runtime und Landing-Demo, Audiopfad außerhalb des Gateways (ADR 0013 c). ' +
      'ADR-Risiko: ohne ZDR und AVV kein Livegang.',
  },
  {
    id: 'elevenlabs',
    label: 'ElevenLabs Conversational AI',
    categories: ['realtime_voice'],
    region: 'unverified',
    pricing: { kind: 'not_documented' },
    outputLicense: 'unverified',
    integration: ['external_runtime'],
    evidence: ['supabase/functions/provision-voice-agent/elevenlabs.ts'],
    note:
      'Bereitstellungs-API nutzt einen EU-Residenz-Endpunkt als Default (ELEVENLABS_EU_BASE), ' +
      'per ELEVENLABS_API_BASE überschreibbar; für den Gesprächs-Audiopfad und einen AVV liegt ' +
      'kein Beleg im Repo vor. Weiterbetrieb offen (ADR 0013, E3).',
  },
  {
    id: 'mock',
    label: 'Mock (Tests)',
    categories: ['text', 'embedding'],
    region: 'self_hosted',
    pricing: { kind: 'self_hosted' },
    outputLicense: 'model_dependent',
    integration: ['test_only'],
    evidence: ['src/core/ai-gateway/types.ts'],
  },
];

/** Gateway-Anbieter, die die Registry kennen MUSS (Test erzwingt Vollständigkeit). */
export const GATEWAY_PROVIDER_IDS: readonly GatewayProviderId[] = [
  'lm_studio',
  'ollama',
  'openai',
  'anthropic',
  'mock',
];

export function getProvider(id: string): ProviderEntry | null {
  return PROVIDER_REGISTRY.find((p) => p.id === id) ?? null;
}

// ─── Policy ─────────────────────────────────────────────────────────────────

/**
 * Regel für personenbezogene Daten — Owner-Entscheidung E4 (ADR 0013) ist
 * offen, deshalb Parameter:
 * - `local_or_eu_and_approved` (Standard, strenger): verifiziert lokal oder
 *   belegt EU, UND vom Mandanten freigegeben.
 * - `approved_only`: jeder freigegebene Anbieter, auch mit unbelegter Region —
 *   setzt voraus, dass die Freigabe Einwilligung/AVV abbildet.
 * `special_category` und `unknown` bleiben in beiden Varianten verifiziert
 * lokal.
 */
export type PersonalDataRule = 'local_or_eu_and_approved' | 'approved_only';

export const DEFAULT_PERSONAL_DATA_RULE: PersonalDataRule = 'local_or_eu_and_approved';

/** Residenz-Einstellung des Mandanten wie im governance-router (`resolveResidency`). */
export type TenantResidency = 'eu_local' | 'cloud';

const POLICY_BRAND: unique symbol = Symbol('ProviderPolicy');

export interface ProviderPolicy {
  readonly [POLICY_BRAND]: true;
  /** Freigegebene Anbieter (serverseitig aus der Mandantenkonfiguration). */
  readonly tenantApprovedProviders: ReadonlySet<string>;
  /** Anbieter, auf die automatisch ausgewichen werden darf (MP-0, Default leer). */
  readonly allowedFallbackIds: ReadonlySet<string>;
  readonly likenessConsent: 'verified' | 'missing';
  readonly personalDataRule: PersonalDataRule;
  readonly tenantResidency: TenantResidency;
  /** Betreiber hat bestätigt, dass selbst gehostete Endpunkte lokal/EU laufen. */
  readonly localRegionVerified: boolean;
  readonly allowTestProviders: boolean;
}

export interface ProviderPolicyInput {
  tenantApprovedProviders?: Iterable<string>;
  allowedFallbackIds?: Iterable<string>;
  likenessConsent?: 'verified' | 'missing';
  personalDataRule?: PersonalDataRule;
  tenantResidency?: TenantResidency;
  localRegionVerified?: boolean;
  allowTestProviders?: boolean;
}

/** Set, das nach dem Bau keine Änderung mehr annimmt (add/delete/clear werfen). */
class FrozenIdSet extends Set<string> {
  private sealed = false;
  constructor(ids: readonly string[]) {
    super(ids);
    this.sealed = true;
    Object.freeze(this);
  }
  override add(value: string): this {
    if (this.sealed) throw new TypeError('ProviderPolicy ist unveränderlich');
    return super.add(value);
  }
  override delete(): boolean {
    throw new TypeError('ProviderPolicy ist unveränderlich');
  }
  override clear(): void {
    throw new TypeError('ProviderPolicy ist unveränderlich');
  }
}

function toIdSet(value: unknown): ReadonlySet<string> {
  const ids: string[] = [];
  if (value !== undefined && value !== null && typeof value !== 'string'
    && typeof (value as Iterable<unknown>)[Symbol.iterator] === 'function') {
    for (const v of value as Iterable<unknown>) if (typeof v === 'string') ids.push(v);
  }
  return new FrozenIdSet(ids);
}

/**
 * Ausgegebene Policies. Geprüft wird die Identität, nicht nur die Marke: ein
 * `{ ...policy, ...body }` ist ein neues Objekt und wird abgelehnt.
 */
const ISSUED_POLICIES = new WeakSet<object>();

/**
 * Baut die Policy — nur serverseitig aufrufen, mit Werten aus Mandanten-
 * konfiguration, Einwilligungsnachweis und Betreiber-Env. Jeder fehlende oder
 * unerwartete Wert fällt auf die strengste Einstellung.
 */
export function createProviderPolicy(input: ProviderPolicyInput = {}): ProviderPolicy {
  const policy = {
    tenantApprovedProviders: toIdSet(input.tenantApprovedProviders),
    allowedFallbackIds: toIdSet(input.allowedFallbackIds),
    likenessConsent: input.likenessConsent === 'verified' ? 'verified' : 'missing',
    personalDataRule:
      input.personalDataRule === 'approved_only' ? 'approved_only' : DEFAULT_PERSONAL_DATA_RULE,
    tenantResidency: input.tenantResidency === 'cloud' ? 'cloud' : 'eu_local',
    localRegionVerified: input.localRegionVerified === true,
    allowTestProviders: input.allowTestProviders === true,
  };
  // Marke nicht aufzählbar: ein Spread kopiert sie nicht.
  Object.defineProperty(policy, POLICY_BRAND, { value: true, enumerable: false });
  const frozen = Object.freeze(policy) as ProviderPolicy;
  ISSUED_POLICIES.add(frozen);
  return frozen;
}

function isServerPolicy(policy: unknown): policy is ProviderPolicy {
  return typeof policy === 'object' && policy !== null && ISSUED_POLICIES.has(policy)
    && (policy as ProviderPolicy)[POLICY_BRAND] === true;
}

export function effectiveRegion(entry: ProviderEntry, policy: ProviderPolicy): EffectiveRegion {
  if (entry.region === 'self_hosted') return policy.localRegionVerified ? 'local' : 'unverified';
  return entry.region;
}

// ─── Entscheidung ───────────────────────────────────────────────────────────

export interface ProviderRequest {
  category: ProviderCategory;
  /** Aus der serverseitigen Klassifikation (`resolveClassification`), nie roh aus dem Body. */
  dataClass: AiDataClass;
  /** Konkretes Modell; Pflicht für Anbieter mit Preisen je Modell. */
  modelId?: string | null;
}

export type RejectionReason =
  | 'invalid_policy'
  | 'invalid_data_class'
  | 'unknown_provider'
  | 'test_provider'
  | 'category_not_supported'
  | 'consent_missing'
  | 'tenant_residency_eu_local'
  | 'not_approved_by_tenant'
  | 'region_not_allowed_for_data_class'
  | 'special_category_requires_local'
  | 'unclassified_requires_local';

export interface ProviderDecision {
  providerId: string;
  allowed: boolean;
  /** Datenklasse nach Untergrenze der Kategorie — die, nach der entschieden wurde. */
  effectiveDataClass: AiDataClass | null;
  reasons: readonly RejectionReason[];
}

function effectiveDataClass(request: ProviderRequest): AiDataClass {
  const dc = request.dataClass;
  if (
    PERSONAL_FLOOR_CATEGORIES.includes(request.category) &&
    ROUTING_SENSITIVITY[dc] < ROUTING_SENSITIVITY.personal_data
  ) {
    return 'personal_data';
  }
  return dc;
}

/**
 * Darf `providerId` die Anfrage bedienen? Sammelt ALLE Gründe statt beim ersten
 * abzubrechen, damit der Prüfpfad vollständig ist.
 */
export function evaluateProvider(
  providerId: string,
  request: ProviderRequest,
  policy: ProviderPolicy,
): ProviderDecision {
  if (!isServerPolicy(policy)) {
    return { providerId, allowed: false, effectiveDataClass: null, reasons: ['invalid_policy'] };
  }
  if (!isAiDataClass(request?.dataClass)) {
    return { providerId, allowed: false, effectiveDataClass: null, reasons: ['invalid_data_class'] };
  }
  const dataClass = effectiveDataClass(request);
  const entry = getProvider(providerId);
  if (!entry) return { providerId, allowed: false, effectiveDataClass: dataClass, reasons: ['unknown_provider'] };

  const reasons: RejectionReason[] = [];
  const region = effectiveRegion(entry, policy);
  const isLocal = region === 'local';
  const sensitivity = ROUTING_SENSITIVITY[dataClass];

  if (entry.integration.includes('test_only') && !policy.allowTestProviders) reasons.push('test_provider');
  if (!entry.categories.includes(request.category)) reasons.push('category_not_supported');
  if (CONSENT_CATEGORIES.includes(request.category) && policy.likenessConsent !== 'verified') {
    reasons.push('consent_missing');
  }

  // Mandant hat „nur EU-lokal“ gewählt (governance-router): nichts verlässt das Haus.
  if (policy.tenantResidency === 'eu_local' && !isLocal) {
    reasons.push('tenant_residency_eu_local');
  }

  // Ab `confidential`: jeder Anbieter braucht die Freigabe des Mandanten —
  // auch lokale (ADR 0013 e; Ausnahme für lokal wäre Teil von E4).
  if (sensitivity >= ROUTING_SENSITIVITY.confidential && !policy.tenantApprovedProviders.has(entry.id)) {
    reasons.push('not_approved_by_tenant');
  }

  if (dataClass === 'unknown') {
    if (!isLocal) reasons.push('unclassified_requires_local');
  } else if (dataClass === 'special_category') {
    if (!isLocal) reasons.push('special_category_requires_local');
  } else if (dataClass === 'personal_data') {
    const regionOk = isLocal || region === 'eu' || policy.personalDataRule === 'approved_only';
    if (!regionOk) reasons.push('region_not_allowed_for_data_class');
  }

  return { providerId, allowed: reasons.length === 0, effectiveDataClass: dataClass, reasons };
}

// ─── Fallback ───────────────────────────────────────────────────────────────

export interface FallbackCandidate {
  providerId: string;
  modelId?: string | null;
}

export type FallbackExclusion =
  | RejectionReason
  | 'primary_not_allowed'
  | 'is_primary'
  | 'duplicate'
  | 'fallback_not_approved'
  | 'pricing_not_documented'
  | 'no_silent_region_downgrade';

export interface FallbackResult {
  /** Entscheidung über den Primäranbieter selbst. */
  primary: ProviderDecision;
  /** Reihenfolge wie angefragt, nur zulässige Anbieter. */
  chain: readonly FallbackCandidate[];
  excluded: readonly { providerId: string; reasons: readonly FallbackExclusion[] }[];
}

function pricingDocumented(entry: ProviderEntry, modelId: string | null | undefined): boolean {
  switch (entry.pricing.kind) {
    case 'self_hosted':
      return true;
    case 'not_documented':
      return false;
    case 'model_prices':
      return typeof modelId === 'string' && priceFor(entry.pricing.provider, modelId) !== null;
  }
}

/**
 * Filtert eine Ausweichkette hinter `primary`.
 *
 * Ein Fallback passiert ohne menschliche Zustimmung. Deshalb gilt zusätzlich zu
 * `evaluateProvider`:
 * - MP-0: nur Anbieter aus `policy.allowedFallbackIds` (Default leer = kein
 *   Fallback), wie `allowedFallbackIds` in `src/core/ai-gateway/router.ts`;
 * - kein Ausweichanbieter ohne belegten Preis für genau dieses Modell;
 * - ab `personal_data`: der Verarbeitungsort darf nicht schlechter werden als
 *   beim Primäranbieter (`local` < `eu` < `non_eu`/`unverified`) — „kein
 *   stiller Fallback“ (ADR 0013 e). Ein selbst gehosteter Primäranbieter gilt
 *   dabei immer als `local`.
 *
 * Ein Fallback ersetzt nur einen ZULÄSSIGEN Primäranbieter, der technisch
 * ausfällt. Ist der Primäranbieter selbst nicht zulässig, gibt es keine Kette
 * (`primary_not_allowed`) — sonst würde der Fallback still zum Ersatz-Primär.
 */
export function filterFallbackChain(
  primary: FallbackCandidate,
  candidates: readonly FallbackCandidate[],
  request: Omit<ProviderRequest, 'modelId'>,
  policy: ProviderPolicy,
): FallbackResult {
  const primaryDecision = evaluateProvider(primary.providerId, { ...request, modelId: primary.modelId }, policy);
  const chain: FallbackCandidate[] = [];
  const excluded: { providerId: string; reasons: FallbackExclusion[] }[] = [];

  if (!primaryDecision.allowed) {
    const invalid = primaryDecision.reasons.filter(
      (r): r is 'invalid_policy' | 'invalid_data_class' => r === 'invalid_policy' || r === 'invalid_data_class',
    );
    const reasons: FallbackExclusion[] = invalid.length > 0 ? invalid : ['primary_not_allowed'];
    for (const c of candidates) excluded.push({ providerId: c.providerId, reasons: [...reasons] });
    return { primary: primaryDecision, chain, excluded };
  }

  const primaryEntry = getProvider(primary.providerId);
  // Bezug für die Herabstufung: ein selbst gehosteter Primäranbieter zählt
  // IMMER als lokal — weniger Nachweis darf nicht weniger Schutz bedeuten.
  const primaryRegion: EffectiveRegion =
    !primaryEntry || primaryEntry.region === 'self_hosted' ? 'local' : effectiveRegion(primaryEntry, policy);
  const strict = primaryDecision.effectiveDataClass !== null && isPersonalOrStricter(primaryDecision.effectiveDataClass);
  const seen = new Set<string>();

  for (const c of candidates) {
    if (c.providerId === primary.providerId) {
      excluded.push({ providerId: c.providerId, reasons: ['is_primary'] });
      continue;
    }
    if (seen.has(c.providerId)) {
      excluded.push({ providerId: c.providerId, reasons: ['duplicate'] });
      continue;
    }
    seen.add(c.providerId);

    const reasons: FallbackExclusion[] = [...evaluateProvider(c.providerId, { ...request, modelId: c.modelId }, policy).reasons];
    const entry = getProvider(c.providerId);
    if (entry) {
      if (!policy.allowedFallbackIds.has(entry.id)) reasons.push('fallback_not_approved');
      if (!pricingDocumented(entry, c.modelId)) reasons.push('pricing_not_documented');
      if (strict && isRegionDowngrade(primaryRegion, effectiveRegion(entry, policy))) {
        reasons.push('no_silent_region_downgrade');
      }
    }

    if (reasons.length === 0) chain.push(c);
    else excluded.push({ providerId: c.providerId, reasons });
  }

  return { primary: primaryDecision, chain, excluded };
}
