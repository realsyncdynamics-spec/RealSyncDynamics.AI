/**
 * Business OS — pure, preview-only industry presets (#2666).
 *
 * Configuration metadata, NOT a capability grant. The existing tenant, role,
 * entitlement and runtime guards remain authoritative. No real data, API calls,
 * generated code or executable workflow is represented here.
 */
export type BusinessIndustry = 'handwerk' | 'gastronomie' | 'arztpraxis' | 'kanzlei';
export type BusinessWidget =
  | 'bots' | 'workflows' | 'tasks' | 'calendar' | 'inquiries'
  | 'crm' | 'orders' | 'governance' | 'usage';
export type PreviewCapability = 'proposed' | 'requires-integration';
export interface BusinessWidgetPreset {
  readonly id: BusinessWidget;
  readonly title: string;
  readonly capability: PreviewCapability;
}
export interface BusinessIndustryPreset {
  readonly id: BusinessIndustry;
  readonly label: string;
  readonly description: string;
  readonly widgets: readonly BusinessWidgetPreset[];
  /** Display only. Never interpreted as executable instructions. */
  readonly suggestedWorkflowLabels: readonly string[];
  /** Indicates special data-protection review before real integration. */
  readonly sensitiveDomain: boolean;
}
const w = (id: BusinessWidget, title: string, capability: PreviewCapability = 'requires-integration'): BusinessWidgetPreset =>
  ({ id, title, capability });

export const BUSINESS_OS_PRESETS: readonly BusinessIndustryPreset[] = [
  {
    id: 'handwerk', label: 'Handwerksbetrieb',
    description: 'Anfragen, Einsätze, Termine und Angebote im Blick.',
    widgets: [w('inquiries','Neue Anfragen'),w('calendar','Einsatzkalender'),w('bots','Telefonassistent'),w('tasks','Aufgaben'),w('crm','Kundenübersicht'),w('workflows','Automationen'),w('governance','Prüfstatus'),w('usage','Verbrauch & Kosten')],
    suggestedWorkflowLabels: ['Anfrage prüfen und zuweisen','Terminwunsch zur Freigabe vorlegen','Angebotsentwurf vorbereiten'],
    sensitiveDomain: false,
  },
  {
    id: 'gastronomie', label: 'Gastronomie',
    description: 'Bestellanfragen, Küche und Service auf einer Oberfläche.',
    widgets: [w('orders','Bestellanfragen'),w('bots','Bestellassistent'),w('tasks','Küchenaufgaben'),w('calendar','Reservierungswünsche'),w('workflows','Serviceabläufe'),w('governance','Prüfstatus'),w('usage','Verbrauch & Kosten')],
    suggestedWorkflowLabels: ['Bestellung zur Annahme vorlegen','Küchenstatus aktualisieren','Reservierungsanfrage prüfen'],
    sensitiveDomain: false,
  },
  {
    id: 'arztpraxis', label: 'Arztpraxis',
    description: 'Organisatorische Abläufe ohne medizinische Entscheidungen.',
    widgets: [w('calendar','Terminwünsche'),w('inquiries','Administrative Anfragen'),w('tasks','Rückrufaufgaben'),w('bots','Empfangsassistent'),w('workflows','Praxisorganisation'),w('governance','Prüfstatus'),w('usage','Verbrauch & Kosten')],
    suggestedWorkflowLabels: ['Terminwunsch manuell prüfen','Rückruf zuweisen','Organisatorische Anfrage sortieren'],
    sensitiveDomain: true,
  },
  {
    id: 'kanzlei', label: 'Kanzlei',
    description: 'Administrative Mandatsorganisation ohne Rechtsberatung durch KI.',
    widgets: [w('inquiries','Neue Anfragen'),w('tasks','Wiedervorlagen'),w('calendar','Terminkalender'),w('bots','Empfangsassistent'),w('workflows','Freigabeaufgaben'),w('governance','Prüfstatus'),w('usage','Verbrauch & Kosten')],
    suggestedWorkflowLabels: ['Anfrage zur Prüfung vorlegen','Dokumentenfreigabe anfordern','Rückrufaufgabe anlegen'],
    sensitiveDomain: true,
  },
] as const;

export const businessPresetFor = (id: string): BusinessIndustryPreset | undefined =>
  BUSINESS_OS_PRESETS.find((preset) => preset.id === id);

/** Readonly snapshot: never mutate shared presets in a customer's session. */
export function createPreviewManifest(industry: BusinessIndustry) {
  const preset = businessPresetFor(industry);
  if (!preset) throw new Error('Unbekannte Branche');
  return {
    schemaVersion: 1 as const,
    industry: preset.id,
    mode: 'synthetic-preview' as const,
    widgets: preset.widgets.map((widget) => ({ ...widget })),
    workflowLabels: [...preset.suggestedWorkflowLabels],
  };
}

/**
 * Fail-closed validation of AI-proposed layout changes.
 * Reject extra keys to avoid smuggling runtime instructions/permissions.
 * This only permits reordering or hiding preset widget IDs.
 */
export function validatePreviewLayoutPatch(
  industry: BusinessIndustry, patch: unknown,
): { readonly widgetOrder: readonly BusinessWidget[] } | null {
  const preset = businessPresetFor(industry);
  if (!preset || !patch || typeof patch !== 'object' || Array.isArray(patch)) return null;
  const obj = patch as Record<string, unknown>;
  if (Object.keys(obj).length !== 1 || !Array.isArray(obj.widgetOrder)) return null;
  const order = obj.widgetOrder;
  if (order.length > preset.widgets.length || !order.every((v) => typeof v === 'string')) return null;
  const allowed = new Set(preset.widgets.map((widget) => widget.id));
  if (new Set(order).size !== order.length || !order.every((id) => allowed.has(id as BusinessWidget))) return null;
  return { widgetOrder: order as BusinessWidget[] };
}
