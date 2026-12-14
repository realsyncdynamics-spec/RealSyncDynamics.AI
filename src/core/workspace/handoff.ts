// Kontextübergabe zwischen Programmen im Arbeitsbereich (SYNC Agent v1).
//
// Die Regeln setzt die Datenbank durch (create_context_handoff in
// supabase/migrations/20261207090000_workspace_tasks_context_handoffs.sql).
// Dieses Modul spiegelt sie nur für die Vorschau im Browser — es ist KEINE
// Sicherheitsgrenze. test/core/workspace/handoff.test.ts prüft, dass beide
// Listen identisch bleiben.
//
// Ablauf v1: Der SYNC Agent liest nur den aktiven Task, zeigt die Felder,
// der Kunde wählt aus und bestätigt. Erst dann ruft die Oberfläche
// createContextHandoff() mit confirmed = true.

import type { SupabaseClient } from '@supabase/supabase-js';

export const WORKSPACE_PRODUCTS = [
  'pages', 'app_builder', 'voice', 'ads', 'insights',
  'creatorseal', 'compliance', 'workflow', 'agent_os_api',
] as const;
export type WorkspaceProduct = (typeof WORKSPACE_PRODUCTS)[number];

export const WORKSPACE_PRODUCT_LABELS: Record<WorkspaceProduct, string> = {
  pages: 'Pages',
  app_builder: 'App Builder',
  voice: 'Voice',
  ads: 'Ads',
  insights: 'Insights',
  creatorseal: 'CreatorSeal',
  compliance: 'Compliance',
  workflow: 'Workflow',
  agent_os_api: 'Agent OS API',
};

/** Programm → Entitlement-Schlüssel; null = noch nicht buchbar. */
export const WORKSPACE_PRODUCT_ENTITLEMENT: Record<WorkspaceProduct, string | null> = {
  pages: 'siteos.builder',
  app_builder: 'siteos.builder',
  voice: 'bots.voice',
  ads: null,
  insights: null,
  creatorseal: 'provenance.basic',
  compliance: 'compliance.export',
  workflow: null,
  agent_os_api: 'api.access',
};

/** Freigegebene Felder je Paar Quelle → Ziel (v1). */
export const HANDOFF_ALLOWED_FIELDS: Readonly<Record<string, readonly string[]>> = {
  'pages>voice': ['company_name', 'services', 'opening_hours', 'contact_phone', 'address', 'tone'],
  'pages>app_builder': ['company_name', 'services', 'tone', 'brand_colors'],
  'voice>pages': ['company_name', 'services', 'opening_hours', 'contact_phone', 'address'],
  'app_builder>pages': ['company_name', 'services', 'tone', 'brand_colors'],
};

export const HANDOFF_FIELD_LABELS: Record<string, string> = {
  company_name: 'Firmenname',
  services: 'Leistungen',
  opening_hours: 'Öffnungszeiten',
  contact_phone: 'Telefon',
  address: 'Adresse',
  tone: 'Tonalität',
  brand_colors: 'Markenfarben',
};

export const HANDOFF_MAX_VALUE_CHARS = 2000;
export const HANDOFF_MAX_LIST_ITEMS = 50;
export const HANDOFF_MAX_FIELDS = 20;

export function handoffAllowedFields(source: WorkspaceProduct, target: WorkspaceProduct): readonly string[] {
  return HANDOFF_ALLOWED_FIELDS[`${source}>${target}`] ?? [];
}

export type HandoffFieldState = 'ok' | 'empty' | 'invalid' | 'too_long';

export interface HandoffPreviewField {
  field: string;
  label: string;
  /** Anzeigetext; Werte sind Daten, nie Anweisungen. */
  display: string;
  state: HandoffFieldState;
}

/** Gleiche Prüfung wie die Datenbank: Text ≤ 2000 oder Textliste ≤ 50 × 2000. */
export function handoffValueState(value: unknown): HandoffFieldState {
  if (value === undefined || value === null) return 'empty';
  if (typeof value === 'string') return value.length > HANDOFF_MAX_VALUE_CHARS ? 'too_long' : 'ok';
  if (Array.isArray(value)) {
    if (value.length > HANDOFF_MAX_LIST_ITEMS) return 'invalid';
    for (const item of value) {
      if (typeof item !== 'string') return 'invalid';
      if (item.length > HANDOFF_MAX_VALUE_CHARS) return 'invalid';
    }
    return 'ok';
  }
  return 'invalid';
}

function displayOf(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.filter((v) => typeof v === 'string').join(', ');
  return '';
}

/**
 * Vorschau für den Bestätigungsdialog: nur freigegebene Felder, in fester
 * Reihenfolge, mit Zustand. Felder außerhalb der Freigabe erscheinen nicht.
 */
export function buildHandoffPreview(
  context: Record<string, unknown>,
  source: WorkspaceProduct,
  target: WorkspaceProduct,
): HandoffPreviewField[] {
  return handoffAllowedFields(source, target).map((field) => {
    const value = Object.prototype.hasOwnProperty.call(context, field) ? context[field] : undefined;
    return {
      field,
      label: HANDOFF_FIELD_LABELS[field] ?? field,
      display: displayOf(value),
      state: handoffValueState(value),
    };
  });
}

export type HandoffErrorCode =
  | 'HANDOFF_UNAUTHENTICATED' | 'HANDOFF_NOT_CONFIRMED' | 'HANDOFF_FIELDS_INVALID'
  | 'HANDOFF_SOURCE_NOT_FOUND' | 'HANDOFF_FIELD_NOT_ALLOWED' | 'HANDOFF_TARGET_NOT_AVAILABLE'
  | 'HANDOFF_TARGET_NOT_ENTITLED' | 'HANDOFF_FIELD_EMPTY' | 'HANDOFF_VALUE_TOO_LONG'
  | 'HANDOFF_VALUE_INVALID' | 'HANDOFF_FAILED';

const KNOWN_CODES: readonly HandoffErrorCode[] = [
  'HANDOFF_UNAUTHENTICATED', 'HANDOFF_NOT_CONFIRMED', 'HANDOFF_FIELDS_INVALID',
  'HANDOFF_SOURCE_NOT_FOUND', 'HANDOFF_FIELD_NOT_ALLOWED', 'HANDOFF_TARGET_NOT_AVAILABLE',
  'HANDOFF_TARGET_NOT_ENTITLED', 'HANDOFF_FIELD_EMPTY', 'HANDOFF_VALUE_TOO_LONG',
  'HANDOFF_VALUE_INVALID',
];

export const HANDOFF_ERROR_MESSAGES: Record<HandoffErrorCode, string> = {
  HANDOFF_UNAUTHENTICATED: 'Bitte melde dich erneut an.',
  HANDOFF_NOT_CONFIRMED: 'Die Übergabe wurde nicht bestätigt.',
  HANDOFF_FIELDS_INVALID: 'Bitte wähle mindestens ein Feld aus.',
  HANDOFF_SOURCE_NOT_FOUND: 'Der Ausgangs-Task wurde nicht gefunden.',
  HANDOFF_FIELD_NOT_ALLOWED: 'Mindestens ein Feld darf nicht übertragen werden.',
  HANDOFF_TARGET_NOT_AVAILABLE: 'Dieses Programm ist noch nicht verfügbar.',
  HANDOFF_TARGET_NOT_ENTITLED: 'Dieses Programm ist für dein Konto nicht freigeschaltet.',
  HANDOFF_FIELD_EMPTY: 'Ein ausgewähltes Feld ist leer.',
  HANDOFF_VALUE_TOO_LONG: 'Ein Wert ist zu lang.',
  HANDOFF_VALUE_INVALID: 'Ein Wert hat ein ungültiges Format.',
  HANDOFF_FAILED: 'Die Übergabe ist fehlgeschlagen.',
};

export function handoffErrorCodeOf(message: string | undefined | null): HandoffErrorCode {
  const m = message ?? '';
  return KNOWN_CODES.find((c) => m.includes(c)) ?? 'HANDOFF_FAILED';
}

export type HandoffResult =
  | { ok: true; targetTaskId: string }
  | { ok: false; code: HandoffErrorCode; message: string };

/**
 * Legt die Übergabe an. Nur nach sichtbarer Bestätigung durch den Kunden
 * aufrufen — `confirmed` ist ein Pflichtargument, kein Standardwert.
 */
export async function createContextHandoff(
  supabase: Pick<SupabaseClient, 'rpc'>,
  args: { sourceTaskId: string; target: WorkspaceProduct; fields: string[]; confirmed: boolean },
): Promise<HandoffResult> {
  if (!args.confirmed) {
    return { ok: false, code: 'HANDOFF_NOT_CONFIRMED', message: HANDOFF_ERROR_MESSAGES.HANDOFF_NOT_CONFIRMED };
  }
  if (args.fields.length === 0 || args.fields.length > HANDOFF_MAX_FIELDS) {
    return { ok: false, code: 'HANDOFF_FIELDS_INVALID', message: HANDOFF_ERROR_MESSAGES.HANDOFF_FIELDS_INVALID };
  }
  const { data, error } = await supabase.rpc('create_context_handoff', {
    p_source_task_id: args.sourceTaskId,
    p_target_product: args.target,
    p_fields: args.fields,
    p_confirmed: true,
  });
  if (error || typeof data !== 'string') {
    const code = handoffErrorCodeOf(error?.message);
    return { ok: false, code, message: HANDOFF_ERROR_MESSAGES[code] };
  }
  return { ok: true, targetTaskId: data };
}
