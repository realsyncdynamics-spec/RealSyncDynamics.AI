// Client-Wrapper für RealSync SiteOS.
//
// Schreibpfade (Builder, Scan, Agenten) laufen über Edge Functions, weil dort
// Versionierung, Verkettung und Nachweis entstehen — RLS lässt clientseitige
// Inserts in die siteos_*-Tabellen bewusst nicht zu.
// Lesepfade gehen RLS-gesichert direkt an die Datenbank.

import { getSupabase } from '../../lib/supabase';
import type {
  EditChange,
  PageChange,
  PageEdit,
  PageOperation,
  ThemeChange,
  AgentKey,
  GeneratedHeroMedia,
  HeroMediaRatio,
  PublishGateEvaluation,
  RefinementChange,
  RuntimeFinding,
  ScoreBreakdown,
  SiteBlueprint,
} from '../../../packages/siteos-core/src/index';

export interface SiteOverviewRow {
  slug: string;
  name: string;
  industry: string;
  blueprint_id: string;
  version: number;
  status: 'draft' | 'approved' | 'deployed' | 'archived';
  content_sha256: string;
  created_at: string;
  health: number | null;
  risk: number | null;
  compliance: number | null;
  performance: number | null;
  ai_risk: number | null;
  severity_max: string | null;
  last_scan_at: string | null;
}

export interface AgentRunRow {
  id: string;
  agent: AgentKey;
  status: 'queued' | 'awaiting_approval' | 'running' | 'completed' | 'failed' | 'cancelled';
  finding_codes: string[];
  severity_max: string | null;
  requires_approval: boolean;
  blueprint_id: string | null;
  scan_id: string | null;
  queued_at: string;
  completed_at: string | null;
  error_message: string | null;
}

export interface ScanRow {
  id: string;
  url: string | null;
  scope: 'blueprint' | 'live' | 'combined';
  trigger: string;
  status: string;
  finding_count: number;
  severity_max: string | null;
  findings: RuntimeFinding[];
  observed_at: string;
}

export interface BuildEnrichment {
  name?: string;
  summary?: string;
  services?: string[];
  locality?: string | null;
}

export interface BuildResponse {
  ok: true;
  unchanged: boolean;
  blueprint_id?: string;
  slug: string;
  version: number;
  content_sha256: string;
  blueprint?: SiteBlueprint;
  findings: RuntimeFinding[];
  scores: ScoreBreakdown;
  provenance_linked?: boolean;
}

export interface ScanResponse {
  ok: true;
  scan_id: string;
  blueprint_id: string | null;
  url: string;
  findings: RuntimeFinding[];
  scores: ScoreBreakdown;
}

export type SiteOsError =
  /**
   * 403. `message` trägt — nur bei den Pfaden über `mapErrorDetailed` — die
   * Server-Meldung, damit z. B. „siteos.publish fehlt" (Upsell) von „fremder
   * Mandant" unterschieden werden kann. Angezeigt wird sie nicht.
   */
  | { kind: 'forbidden'; code?: string; message?: string }
  | { kind: 'payment_required'; message: string }
  | { kind: 'bad_request'; message: string }
  | { kind: 'unreachable'; message: string }
  /**
   * Der Router läuft, der angefragte Pfad ist dort aber nicht registriert —
   * der Deploy hinkt dem Repo hinterher. Eigener Fall, weil er etwas völlig
   * anderes bedeutet als „nicht gefunden": Nicht die Sache fehlt, sondern
   * die Funktion, die sie liefern würde. Als generischer Fehler angezeigt,
   * sucht der Nutzer den Fehler bei sich.
   */
  | { kind: 'not_deployed'; message: string }
  | { kind: 'not_found'; message: string }
  /**
   * Die Sache gab es, ihre Frist ist um. Für anonyme Entwürfe sind das die
   * sieben Tage aus `siteos_anonymous_builds.expires_at`; der Server
   * antwortet dann mit `410 GONE`.
   *
   * Eigener Fall, weil „abgelaufen" etwas anderes heißt als „Fehler": Der
   * Nutzer hat nichts falsch gemacht und kann auch nichts reparieren — er
   * muss neu beginnen. Ohne diesen Fall fiel ein 410 auf `error` durch und
   * erschien als „Edge Function returned a non-2xx status code".
   */
  | { kind: 'gone'; message: string }
  /**
   * Die Bearbeitung setzte auf einem Stand auf, der inzwischen überholt ist
   * (`siteos/edit`, 409). Nichts wurde gespeichert; der Nutzer lädt neu und
   * entscheidet selbst — statt dass eine ältere Fassung still gewinnt.
   */
  | { kind: 'conflict'; message: string }
  | { kind: 'error'; message: string };

export type SiteOsResult<T> = { kind: 'ok'; data: T } | SiteOsError;

function mapError(error: unknown): SiteOsError {
  const status = (error as { context?: { status?: number } }).context?.status;
  const message = (error as { message?: string }).message ?? 'Netzwerkfehler';
  if (status === 403) return { kind: 'forbidden' };
  if (status === 402) return { kind: 'payment_required', message };
  if (status === 400) return { kind: 'bad_request', message };
  if (status === 502) return { kind: 'unreachable', message };
  if (status === 410) return { kind: 'gone', message };
  if (status === 409) return { kind: 'conflict', message };
  return { kind: 'error', message };
}

export function errorMessage(e: SiteOsError): string {
  switch (e.kind) {
    case 'forbidden': return 'Kein Zugriff auf diesen Mandanten.';
    case 'payment_required': return 'SiteOS ist in diesem Tarif nicht enthalten.';
    case 'unreachable': return `Die Adresse war nicht erreichbar: ${e.message}`;
    case 'not_deployed': return 'Diese Funktion ist noch nicht ausgerollt.';
    case 'not_found': return e.message;
    case 'gone': return 'Dieser Entwurf ist abgelaufen. Bitte beginnen Sie neu.';
    case 'conflict': return 'Der Entwurf wurde inzwischen an anderer Stelle geändert. Bitte neu laden und die Änderung wiederholen.';
    default: return e.message;
  }
}

/**
 * Wie `mapError`, unterscheidet aber 404-Fälle anhand des Fehlercodes im
 * Body. Nur für neue Pfade verwendet — die bestehenden bleiben unverändert,
 * damit sich ihr Verhalten nicht nebenbei ändert.
 */
async function mapErrorDetailed(error: unknown): Promise<SiteOsError> {
  const context = (error as { context?: Response }).context;
  if (context?.status === 403) {
    // Code und Meldung aus dem Body mitnehmen — die Entscheidung bleibt beim
    // Server, der Builder unterscheidet damit nur Upsell von Zugriffsfehler.
    try {
      const body = await context.clone().json() as { error?: { code?: string; message?: string } };
      const code = typeof body?.error?.code === 'string' ? body.error.code : undefined;
      const message = typeof body?.error?.message === 'string' ? body.error.message : undefined;
      if (code || message) return { kind: 'forbidden', code, message };
    } catch {
      // Kein lesbarer Body — dann bleibt es beim unspezifischen 403.
    }
    return { kind: 'forbidden' };
  }
  if (context?.status !== 404) return mapError(error);

  let code: string | null = null;
  try {
    const body = await context.clone().json() as { error?: { code?: string; message?: string } };
    code = body?.error?.code ?? null;
  } catch {
    // Kein lesbarer Body — dann bleibt es beim unspezifischen Fall.
  }

  return code === 'UNKNOWN_ENDPOINT'
    ? { kind: 'not_deployed', message: 'Der Endpunkt ist im Router nicht registriert.' }
    : { kind: 'not_found', message: 'Der angefragte Gegenstand wurde nicht gefunden.' };
}

// ── Schreibpfade ────────────────────────────────────────────────────────

export async function buildSite(args: {
  tenant_id: string;
  prompt: string;
  project_id?: string;
  locale?: string;
  enrichment?: BuildEnrichment;
  /**
   * Anweisungsfolge aus der anonymen Vorschau. Wird serverseitig nachgespielt
   * (siehe `supabase/functions/siteos/handlers/builder.ts`) — der Blueprint
   * selbst wandert nie vom Browser in die Datenbank.
   */
  refinements?: string[];
}): Promise<SiteOsResult<BuildResponse>> {
  const sb = getSupabase();
  const { data, error } = await sb.functions.invoke('siteos/builder', { body: args });
  if (error) return mapError(error);
  return { kind: 'ok', data: data as BuildResponse };
}

export interface EditResponse {
  ok: true;
  unchanged: boolean;
  blueprint_id?: string;
  slug: string;
  version: number;
  content_sha256: string;
  prev_hash?: string | null;
  blueprint: SiteBlueprint;
  findings: RuntimeFinding[];
  scores: ScoreBreakdown;
  /** Blockänderungen und Seitenoperationen in Anwendungsreihenfolge. */
  changes: (EditChange | PageChange)[];
  theme_change: ThemeChange | null;
  rejected: string[];
  provenance_linked?: boolean;
}

/**
 * Redaktionelle Bearbeitung aus dem Block-Editor. Geschickt werden nur
 * Reihenfolge, Art und editierbare Felder je Block (`PageEdit`); Rechtsgrund-
 * lagen, Drittanbieter und KI-Kennzeichnung leitet der Server ab
 * (`siteos-core/blueprint/edit.ts`). `base_sha256` ist der Stand, auf dem
 * die Bearbeitung aufsetzt — weicht er vom gespeicherten ab, antwortet der
 * Server mit 409, statt eine ältere Fassung stillschweigend zu überschreiben.
 */
export async function editSite(args: {
  tenant_id: string;
  slug: string;
  base_sha256: string;
  edits?: PageEdit[];
  /** Strukturänderungen als Absicht; der Server leitet die neue Seite ab. */
  pages?: PageOperation[];
  /** Nur eine bekannte Template-ID; Theme-Werte setzt der Server aus dem Core. */
  design_template?: string;
}): Promise<SiteOsResult<EditResponse>> {
  const sb = getSupabase();
  const { data, error } = await sb.functions.invoke('siteos/edit', { body: args });
  if (error) return mapErrorDetailed(error);
  return { kind: 'ok', data: data as EditResponse };
}

/**
 * KI-Bild für den Hero erzeugen (M6). Läuft ausschließlich über `ai-gateway`
 * (`op: 'generate_image'`): Entitlement, Ratenlimit, Policy und Prüfpfad
 * prüft der Server. Das Ergebnis ist ein gekennzeichnetes Bild mit
 * Herkunftsangaben; übernommen wird es erst beim Speichern, wenn
 * `siteos/edit` den Prüfpfad dazu findet.
 */
export type HeroImageResult =
  | { kind: 'ok'; media: GeneratedHeroMedia }
  | { kind: 'error'; code: string; message: string };

const IMAGE_ERROR_TEXT: Readonly<Record<string, string>> = Object.freeze({
  IMAGE_GENERATION_DISABLED: 'Die Bildgenerierung ist für diese Umgebung noch nicht eingeschaltet.',
  NEBIUS_NOT_CONFIGURED: 'Die Bildgenerierung ist noch nicht eingerichtet.',
  RATE_LIMITED: 'Zu viele Bildanfragen in kurzer Zeit. Bitte kurz warten.',
  ENTITLEMENT: 'Die Bildgenerierung gehört zum Builder-Paket und ist in diesem Tarif nicht enthalten.',
  POLICY_BLOCKED: 'Eine Richtlinie Ihres Mandanten verhindert diese Bildanfrage.',
  EVIDENCE_UNAVAILABLE: 'Der Prüfpfad ist gerade nicht verfügbar. Es wurde kein Bild erzeugt.',
  EVIDENCE_INCOMPLETE: 'Der Prüfpfad konnte nicht abgeschlossen werden. Das Bild wurde verworfen.',
});

export async function generateHeroImage(args: {
  tenantId: string;
  prompt: string;
  ratio: HeroMediaRatio;
  alt: string;
}): Promise<HeroImageResult> {
  const sb = getSupabase();
  const { data, error } = await sb.functions.invoke('ai-gateway', {
    body: { op: 'generate_image', feature: 'siteos_image', tenant_id: args.tenantId, prompt: args.prompt, ratio: args.ratio, alt: args.alt },
  });
  if (error) {
    let code = 'ERROR';
    let message = (error as { message?: string }).message ?? 'Netzwerkfehler';
    const context = (error as { context?: Response }).context;
    try {
      const body = await context?.clone().json() as { error?: { code?: string; message?: string } } | undefined;
      code = body?.error?.code ?? code;
      message = body?.error?.message ?? message;
    } catch {
      // kein lesbarer Body
    }
    return { kind: 'error', code, message: IMAGE_ERROR_TEXT[code] ?? message };
  }
  const d = data as {
    image?: { data_uri?: string; sha256?: string; width?: number; height?: number; ratio?: HeroMediaRatio; alt?: string };
    provenance?: GeneratedHeroMedia['provenance'];
  };
  if (!d?.image?.data_uri || !d.image.sha256 || !d.provenance) {
    return { kind: 'error', code: 'BAD_RESPONSE', message: 'Unerwartete Antwort der Bildgenerierung.' };
  }
  return {
    kind: 'ok',
    media: {
      kind: 'generated',
      src: d.image.data_uri,
      sha256: d.image.sha256,
      width: d.image.width ?? 1024,
      height: d.image.height ?? 576,
      alt: d.image.alt || args.alt,
      ratio: d.image.ratio ?? args.ratio,
      provenance: d.provenance,
    },
  };
}

/**
 * KI-Formulierung der Preisrechner-Einleitung (MA-01). Läuft ausschließlich
 * über `ai-gateway` (`op: 'generate'`): Der Mandant wird dort aus dem
 * Nutzer-JWT bestätigt (`tenant_id` ist nur der Anspruch, ein fremder
 * Mandant → 403), Kontingent, Ratenlimit, Not-Aus und Prüfpfad prüft der
 * Server. Den Systemprompt setzt der Server (`siteos_price_copy`).
 */
export const PRICE_COPY_FEATURE = 'siteos_price_copy';

export type PriceCopyResult =
  | { kind: 'ok'; text: string }
  | { kind: 'error'; code: string; message: string };

const PRICE_COPY_ERROR_TEXT: Readonly<Record<string, string>> = Object.freeze({
  RATE_LIMITED: 'Zu viele KI-Anfragen in kurzer Zeit. Bitte kurz warten.',
  QUOTA_EXCEEDED: 'Das KI-Kontingent Ihres Mandanten ist ausgeschöpft.',
  AGENT_DISABLED: 'KI-Funktionen sind für Ihren Mandanten abgeschaltet.',
  POLICY_BLOCKED: 'Eine Richtlinie Ihres Mandanten verhindert diese Anfrage.',
  EVIDENCE_UNAVAILABLE: 'Der Prüfpfad ist gerade nicht verfügbar. Es wurde kein Text erzeugt.',
});

/** Eingabe an das Modell: nur Stichworte des Betriebs, keine Preise. */
export function buildPriceCopyInput(keywords: string): string {
  // eslint-disable-next-line no-control-regex
  const clean = keywords.replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, 300);
  return `Stichworte des Betriebs: ${clean}`;
}

/** Modellausgabe → Einleitungstext (ohne Steuerzeichen, höchstens 600 Zeichen). */
export function cleanPriceCopyOutput(output: unknown): string {
  if (typeof output !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return output.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, 600);
}

export async function draftPriceCalculatorIntro(args: { tenantId: string; keywords: string }): Promise<PriceCopyResult> {
  const sb = getSupabase();
  const { data, error } = await sb.functions.invoke('ai-gateway', {
    body: {
      op: 'generate',
      feature: PRICE_COPY_FEATURE,
      tenant_id: args.tenantId,
      task_type: 'draft',
      model_profile: 'fast-local',
      input: buildPriceCopyInput(args.keywords),
      max_tokens: 300,
    },
  });
  if (error) {
    let code = 'ERROR';
    let message = (error as { message?: string }).message ?? 'Netzwerkfehler';
    const context = (error as { context?: Response }).context;
    try {
      const body = await context?.clone().json() as { error?: { code?: string; message?: string } } | undefined;
      code = body?.error?.code ?? code;
      message = body?.error?.message ?? message;
    } catch {
      // kein lesbarer Body
    }
    return { kind: 'error', code, message: PRICE_COPY_ERROR_TEXT[code] ?? message };
  }
  const d = data as { output?: unknown; raw_text?: unknown } | null;
  const text = cleanPriceCopyOutput(d?.output) || cleanPriceCopyOutput(d?.raw_text);
  if (!text) return { kind: 'error', code: 'BAD_RESPONSE', message: 'Unerwartete Antwort der KI-Formulierung.' };
  return { kind: 'ok', text };
}

export async function runScan(args: {
  tenant_id: string;
  url: string;
  blueprint_id?: string;
  trigger?: 'deploy' | 'cron' | 'manual' | 'agent';
}): Promise<SiteOsResult<ScanResponse>> {
  const sb = getSupabase();
  const { data, error } = await sb.functions.invoke('siteos/runtime-scan', { body: args });
  if (error) return mapError(error);
  return { kind: 'ok', data: data as ScanResponse };
}

/**
 * Gibt einen wartenden Agentenlauf frei (owner/admin/dpo, nicht der
 * Auslöser). `reason` ist Pflicht, wenn der Auslöser als einziges
 * freigabeberechtigtes Mitglied selbst freigibt (≥ 30 Zeichen).
 */
export async function approveAgentRun(
  tenantId: string,
  runId: string,
  reason?: string,
): Promise<SiteOsResult<{ run_id: string; self_approval?: boolean }>> {
  const sb = getSupabase();
  const { data, error } = await sb.functions.invoke('siteos/agents', {
    body: { op: 'approve', tenant_id: tenantId, run_id: runId, ...(reason ? { reason } : {}) },
  });
  if (error) return mapError(error);
  return { kind: 'ok', data: data as { run_id: string; self_approval?: boolean } };
}

export async function runAgent(tenantId: string, runId?: string): Promise<SiteOsResult<{ ran: boolean; applied?: string[] }>> {
  const sb = getSupabase();
  const { data, error } = await sb.functions.invoke('siteos/agents', {
    body: { op: 'run', tenant_id: tenantId, ...(runId ? { run_id: runId } : {}) },
  });
  if (error) return mapError(error);
  return { kind: 'ok', data: data as { ran: boolean; applied?: string[] } };
}

// ── Lesepfade (RLS-gesichert) ───────────────────────────────────────────

/** Die jüngste gespeicherte Version einer Site — Grundlage des Workspace. */
export interface StoredBlueprintRow {
  id: string;
  project_id: string | null;
  version: number;
  blueprint: SiteBlueprint;
  content_sha256: string;
  prev_hash: string | null;
  status: 'draft' | 'approved' | 'deployed' | 'archived';
  origin_source: 'ai-builder' | 'manual' | 'import';
  origin_model: string | null;
  created_at: string;
}

/**
 * Lädt die jüngste Version einer Site des Mandanten. `null` heißt: Es gibt
 * unter diesem Slug **im eigenen Mandanten** keine Zeile — RLS lässt fremde
 * gar nicht erst zu, der Aufrufer sieht also denselben Ausgang wie bei
 * einem nie angelegten Projekt. Das ist gewollt: Ob ein Slug bei einem
 * anderen Mandanten existiert, ist keine Information für diesen Nutzer.
 */
export async function loadLatestBlueprint(tenantId: string, slug: string): Promise<StoredBlueprintRow | null> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from('siteos_blueprints')
    .select('id, project_id, version, blueprint, content_sha256, prev_hash, status, origin_source, origin_model, created_at')
    .eq('tenant_id', tenantId).eq('slug', slug)
    .order('version', { ascending: false }).limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as StoredBlueprintRow | null) ?? null;
}

/** Eine Bewertung des Publish Gates, wie die Datenbank sie führt. */
export interface EvaluationRow {
  id: string;
  blueprint_id: string | null;
  artifact_sha256: string;
  blueprint_sha256: string;
  status: 'passed' | 'blocked' | 'pending';
  publishable: boolean;
  human_approval_required: boolean;
  blockers: string[];
  warnings: string[];
  approved_by: string | null;
  approved_at: string | null;
  evaluated_at: string;
}

/** Bewertungen zu den Versionen einer Site, jüngste zuerst. */
export async function listEvaluations(tenantId: string, blueprintIds: string[]): Promise<EvaluationRow[]> {
  if (blueprintIds.length === 0) return [];
  const sb = getSupabase();
  const { data, error } = await sb
    .from('siteos_publish_evaluations')
    .select('id, blueprint_id, artifact_sha256, blueprint_sha256, status, publishable, human_approval_required, blockers, warnings, approved_by, approved_at, evaluated_at')
    .eq('tenant_id', tenantId)
    .in('blueprint_id', blueprintIds)
    .order('evaluated_at', { ascending: false })
    .limit(20);
  if (error) throw new Error(error.message);
  return (data ?? []) as EvaluationRow[];
}

/** Ein Ereignis der Herkunftskette (Custody) einer Site. */
export interface CustodyEventRow {
  seq: number;
  action: 'registered' | 'updated' | 'licensed' | 'audited';
  actor: string;
  content_sha256: string;
  event_ts: string;
  event_hash: string;
  signature: string | null;
}

/**
 * Herkunftskette einer Site: erst das Manifest zum `asset_ref`, dann dessen
 * Ereignisse. Der `asset_ref` ist derselbe, den `persist.ts` schreibt
 * (`siteos:blueprint:<tenant>:<slug>`); er wird hier nicht erraten, sondern
 * vom Aufrufer aus denselben Teilen gebildet.
 */
export async function listCustodyEvents(tenantId: string, assetRef: string): Promise<CustodyEventRow[]> {
  const sb = getSupabase();
  const { data: manifest, error: mErr } = await sb
    .from('provenance_manifests').select('id')
    .eq('tenant_id', tenantId).eq('asset_ref', assetRef)
    .limit(1).maybeSingle();
  if (mErr) throw new Error(mErr.message);
  if (!manifest) return [];
  const { data, error } = await sb
    .from('provenance_custody_events')
    .select('seq, action, actor, content_sha256, event_ts, event_hash, signature')
    .eq('tenant_id', tenantId).eq('manifest_id', (manifest as { id: string }).id)
    .order('seq', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as CustodyEventRow[];
}

export async function listSites(tenantId: string): Promise<SiteOverviewRow[]> {
  const sb = getSupabase();
  const { data, error } = await sb.rpc('siteos_site_overview', { p_tenant_id: tenantId });
  if (error) throw new Error(error.message);
  return (data ?? []) as SiteOverviewRow[];
}

export async function listAgentRuns(tenantId: string): Promise<AgentRunRow[]> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from('siteos_agent_runs')
    .select('id, agent, status, finding_codes, severity_max, requires_approval, blueprint_id, scan_id, queued_at, completed_at, error_message')
    .eq('tenant_id', tenantId)
    .order('queued_at', { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  return (data ?? []) as AgentRunRow[];
}

export async function listScans(tenantId: string, limit = 20): Promise<ScanRow[]> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from('siteos_runtime_scans')
    .select('id, url, scope, trigger, status, finding_count, severity_max, findings, observed_at')
    .eq('tenant_id', tenantId)
    .order('observed_at', { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return (data ?? []) as ScanRow[];
}

/** Nachweiskette einer Site: alle Versionen mit Hash und Vorgänger-Hash. */
export async function listBlueprintChain(tenantId: string, slug: string): Promise<{
  id: string; version: number; content_sha256: string; prev_hash: string | null;
  status: string; origin_model: string | null; created_at: string;
}[]> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from('siteos_blueprints')
    .select('id, version, content_sha256, prev_hash, status, origin_model, created_at')
    .eq('tenant_id', tenantId).eq('slug', slug)
    .order('version', { ascending: true });
  if (error) throw new Error(error.message);
  return data ?? [];
}

export interface SiteProjectBindingResponse {
  ok: true;
  created: boolean;
  project: {
    id: string;
    name: string;
    status: string;
  };
  blueprint_id: string;
  version: number;
  audit_recorded?: boolean;
}

/**
 * Einmalige Brücke zwischen SiteOS-Blueprint und Website Operations.
 * Serverseitig tenant-/rollen-/entitlement-geprüft und idempotent.
 */
export async function bindSiteProject(args: {
  tenant_id: string;
  blueprint_id: string;
}): Promise<SiteOsResult<SiteProjectBindingResponse>> {
  const sb = getSupabase();
  const { data, error } = await sb.functions.invoke('siteos/project-bind', { body: args });
  if (error) return await mapErrorDetailed(error);
  return { kind: 'ok', data: data as SiteProjectBindingResponse };
}

// ── Publish Gate (Zielarchitektur §7) ───────────────────────────────────
//
// G2: Diese Wrapper reichen das Ergebnis unverändert durch. Es wird nichts
// nachgerechnet — `publishable` kommt vom Server oder gar nicht.

/**
 * Die Backend-Lage ist **keine** Client-Eingabe mehr.
 *
 * Frueher stand hier ein Eingabetyp dafuer, den der Aufrufer mitschickte.
 * Damit behauptete das Frontend eine der Bedingungen, aus denen die
 * Datenbank `publishable` erzeugt — und ein handgebauter Request konnte
 * dieselbe Behauptung aufstellen, ohne dass irgendetwas sie prueft.
 *
 * Der Server leitet die Lage jetzt aus `siteos_blueprints.origin_source` ab.
 * Diese Datei schickt dazu nichts mehr; das ist die Client-Seite von G1.
 */

export async function evaluatePublish(args: {
  tenant_id: string;
  blueprint_id: string;
  base_url?: string;
}): Promise<SiteOsResult<{ ok: true; evaluation: PublishGateEvaluation }>> {
  const sb = getSupabase();
  const { data, error } = await sb.functions.invoke('siteos/publish-gate', { body: args });
  if (error) return await mapErrorDetailed(error);
  return { kind: 'ok', data: data as { ok: true; evaluation: PublishGateEvaluation } };
}

export async function approvePublish(args: {
  tenant_id: string;
  evaluation_id: string;
  reason: string;
  base_url?: string;
}): Promise<SiteOsResult<{ ok: true; approved_evaluation_id: string; evaluation: PublishGateEvaluation }>> {
  const sb = getSupabase();
  const { data, error } = await sb.functions.invoke('siteos/publish-approve', { body: args });
  if (error) return await mapErrorDetailed(error);
  return { kind: 'ok', data: data as { ok: true; approved_evaluation_id: string; evaluation: PublishGateEvaluation } };
}

export interface PublishExportFile {
  path: string;
  content: string;
  sha256: string;
  bytes: number;
}

export interface PublishExportResponse {
  ok: true;
  manifest: {
    format: 'realsync-siteos-export/1';
    slug: string;
    version: number;
    blueprint_sha256: string;
    artifact_sha256: string;
    evaluation_id: string;
    go_by: string;
    go_at: string;
    base_url: string | null;
    files: Array<Omit<PublishExportFile, 'content'>>;
  };
  files: PublishExportFile[];
}

/**
 * Ausdrückliches Veröffentlichungs-GO. Der Server bewertet frisch und liefert
 * ausschließlich das hashgebundene Release-Bündel zurück; dieser Wrapper
 * führt selbst keinen Upload aus.
 */
export async function exportPublish(args: {
  tenant_id: string;
  blueprint_id: string;
  confirm_go: true;
  confirm_preview: true;
  base_url?: string;
}): Promise<SiteOsResult<PublishExportResponse>> {
  const sb = getSupabase();
  const { data, error } = await sb.functions.invoke('siteos/publish-export', { body: args });
  if (error) return await mapErrorDetailed(error);
  return { kind: 'ok', data: data as PublishExportResponse };
}

export interface PublishPreviewResponse {
  ok: true;
  preview: {
    url: string;
    deployment_id: string;
    project_name: string;
    branch: string;
    environment: string | null;
    artifact_sha256: string;
    evaluation_id: string;
    production: false;
  };
}

/**
 * Deployt ausschließlich eine Cloudflare-Pages-Vorschau nach frischer
 * Gate-Bewertung. Das ist noch kein Veröffentlichungs-GO: Erst die reale
 * Vorschau kann anschließend bestätigt und über publish-export freigegeben
 * werden. Der Browser sendet weder Dateien noch Artefakt-Hash.
 */
export async function deployPublishPreview(args: {
  tenant_id: string;
  blueprint_id: string;
  confirm_preview_deploy: true;
  base_url?: string;
}): Promise<SiteOsResult<PublishPreviewResponse>> {
  const sb = getSupabase();
  const { data, error } = await sb.functions.invoke('siteos/publish-preview', { body: args });
  if (error) return await mapErrorDetailed(error);
  return { kind: 'ok', data: data as PublishPreviewResponse };
}

// ── Production-Versionen und Rückkehr (P1-04) ──────────────────────────
//
// Die Liste und die Rückkehr laufen ausschließlich serverseitig
// (`siteos/publish-history`, `siteos/publish-rollback`). Der Browser nennt
// nur die Ziel-Deployment-ID aus der vom Server gelieferten Liste; der
// Server prüft Rolle, Projektzugehörigkeit und Freigabe der Zielversion.

export interface ProductionVersion {
  deployment_id: string;
  artifact_sha256: string;
  blueprint_version: number | null;
  deployed_at: string;
  activated_at: string;
  trigger: 'publish' | 'rollback';
  current: boolean;
}

export interface ProductionHistoryResponse {
  ok: true;
  project_id: string;
  current_deployment_id: string | null;
  can_rollback: boolean;
  versions: ProductionVersion[];
}

export interface ProductionRollbackResponse {
  ok: true;
  already_current: boolean;
  production: {
    deployment_id: string;
    previous_deployment_id: string | null;
    artifact_sha256: string;
    blueprint_version: number | null;
    url: string | null;
    activated_at: string;
    recording_complete: boolean;
    recording_warnings: string[];
  };
}

export type ServerCallResult<T> =
  | { kind: 'ok'; data: T }
  | { kind: 'error'; status: number | null; code: string | null; message: string };

/** Liest Code und Meldung aus der Fehlerhülle `{ ok:false, error:{ code, message } }`. */
async function serverError(error: unknown): Promise<ServerCallResult<never>> {
  const context = (error as { context?: Response }).context;
  const status = typeof context?.status === 'number' ? context.status : null;
  let code: string | null = null;
  let message = (error as { message?: string }).message ?? 'Netzwerkfehler';
  try {
    const body = await context?.clone().json() as { error?: { code?: string; message?: string } } | undefined;
    code = body?.error?.code ?? null;
    if (body?.error?.message) message = body.error.message;
  } catch {
    // Kein lesbarer Body — die allgemeine Meldung bleibt.
  }
  return { kind: 'error', status, code, message };
}

export async function listProductionVersions(args: {
  tenant_id: string;
  blueprint_id: string;
}): Promise<ServerCallResult<ProductionHistoryResponse>> {
  const sb = getSupabase();
  const { data, error } = await sb.functions.invoke('siteos/publish-history', { body: args });
  if (error) return await serverError(error);
  return { kind: 'ok', data: data as ProductionHistoryResponse };
}

export async function rollbackProductionVersion(args: {
  tenant_id: string;
  blueprint_id: string;
  target_deployment_id: string;
  confirm_rollback: true;
}): Promise<ServerCallResult<ProductionRollbackResponse>> {
  const sb = getSupabase();
  const { data, error } = await sb.functions.invoke('siteos/publish-rollback', { body: args });
  if (error) return await serverError(error);
  return { kind: 'ok', data: data as ProductionRollbackResponse };
}

export interface PublishProductionResponse {
  ok: true;
  production: {
    url: string;
    deployment_id: string;
    project_name: string;
    branch: string;
    environment: 'production';
    artifact_sha256: string;
    evaluation_id: string;
    preview_deployment_id: string;
    deployed_at: string;
    production: true;
    recording_complete: boolean;
    recording_warnings: string[];
  };
}

/**
 * Finaler Cutover nach realer Vorschau. Der Server akzeptiert keine Dateien,
 * keine Ziel-ID und keinen Artefakt-Hash aus dem Browser.
 */
export async function deployPublishProduction(args: {
  tenant_id: string;
  blueprint_id: string;
  confirm_preview: true;
  confirm_go: true;
  base_url?: string;
}): Promise<SiteOsResult<PublishProductionResponse>> {
  const sb = getSupabase();
  const { data, error } = await sb.functions.invoke('siteos/publish-production', { body: args });
  if (error) return await mapErrorDetailed(error);
  return { kind: 'ok', data: data as PublishProductionResponse };
}

// ── Anonymer Build (Zielarchitektur: Idee → Vorschau → Konto → Claim) ───
//
// Bauen und Verfeinern laufen serverseitig, ohne Konto. Der Blueprint liegt
// damit von Anfang an beim Server — Voraussetzung dafür, dass der Claim ihn
// **verschieben** kann, statt ihn nachzubauen.

export interface AnonBuildResponse {
  ok: true;
  session_id: string;
  expires_at: string;
  version: number;
  slug: string;
  content_sha256: string;
  blueprint: SiteBlueprint;
  findings: RuntimeFinding[];
  scores: ScoreBreakdown;
  preview?: PreviewState;
}

/**
 * Zustand der geteilten Vorschau.
 *
 * `not_configured` und `failed` sind getrennt, weil sie Verschiedenes
 * bedeuten: Das eine heisst „diese Umgebung hat keinen Vorschau-Worker"
 * (bekannter, dokumentierter Zustand — siehe
 * `docs/product/siteos-anonymous-build.md`), das andere „es gibt einen, und
 * er hat abgelehnt". Die Oberfläche darf daraus nicht denselben Satz machen.
 */
export interface PreviewState {
  status: 'stored' | 'none' | 'not_configured' | 'failed';
  url?: string;
  expires_in?: number;
  reason?: string;
}

export interface AnonRefineResponse {
  ok: true;
  unchanged: boolean;
  session_id: string;
  version: number;
  content_sha256?: string;
  blueprint: SiteBlueprint;
  findings: RuntimeFinding[];
  scores: ScoreBreakdown;
  changes: RefinementChange[];
  refusals: string[];
  understood: boolean;
  preview?: PreviewState;
}

export interface ClaimResponse {
  ok: true;
  already_claimed: boolean;
  blueprint_id: string | null;
  slug: string;
  version: number;
  content_sha256: string;
  provenance_linked?: boolean;
  preview_revoked?: boolean;
}

export async function buildAnon(args: {
  prompt: string;
  locale?: string;
  enrichment?: BuildEnrichment;
}): Promise<SiteOsResult<AnonBuildResponse>> {
  const sb = getSupabase();
  const { data, error } = await sb.functions.invoke('siteos/build-anon', { body: args });
  if (error) return await mapErrorDetailed(error);
  return { kind: 'ok', data: data as AnonBuildResponse };
}

export async function refineAnon(args: {
  session_id: string;
  instruction: string;
}): Promise<SiteOsResult<AnonRefineResponse>> {
  const sb = getSupabase();
  const { data, error } = await sb.functions.invoke('siteos/refine-anon', { body: args });
  if (error) return await mapErrorDetailed(error);
  return { kind: 'ok', data: data as AnonRefineResponse };
}

/**
 * Übernimmt die Sitzung in einen Mandanten.
 *
 * Idempotent: Ein zweiter Aufruf liefert dieselbe `blueprint_id`, erkennbar
 * an `already_claimed`. Der Aufrufer muss das nicht abfangen — er darf es
 * aber anzeigen.
 */
export async function claimAnonBuild(args: {
  tenant_id: string;
  session_id: string;
}): Promise<SiteOsResult<ClaimResponse>> {
  const sb = getSupabase();
  const { data, error } = await sb.functions.invoke('siteos/claim', { body: args });
  if (error) return await mapErrorDetailed(error);
  return { kind: 'ok', data: data as ClaimResponse };
}

export interface AnonSessionResponse {
  ok: true;
  session_id: string;
  version: number;
  slug: string;
  content_sha256: string;
  blueprint: SiteBlueprint;
  findings: RuntimeFinding[];
  scores: ScoreBreakdown;
  expires_at: string;
  claimed: boolean;
  claimed_blueprint_id: string | null;
  preview?: PreviewState;
}

/**
 * Liest den aktuellen Stand einer anonymen Sitzung.
 *
 * Der Neuladen-Fall geht über diesen Weg und nicht über einen lokalen
 * Zwischenspeicher: Was die Vorschau zeigt, muss dasselbe sein, was der
 * Claim überträgt.
 */
export async function getAnonSession(args: { session_id: string }): Promise<SiteOsResult<AnonSessionResponse>> {
  const sb = getSupabase();
  const { data, error } = await sb.functions.invoke('siteos/session', { body: args });
  if (error) return await mapErrorDetailed(error);
  return { kind: 'ok', data: data as AnonSessionResponse };
}
