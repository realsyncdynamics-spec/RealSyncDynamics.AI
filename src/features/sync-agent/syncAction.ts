// SYNC Agent im Arbeitsbereich (AP-WS2): fester Auftragsrahmen und
// Freigabekarte. Übertragen aus dem Browser-OS-Prototyp (eingefrorener Grant,
// Freigabe gilt genau einmal und nur für den gezeigten Inhalt).
//
// - Der Rahmen (Ziel-Programm, ausgewählte Quellen, erlaubte Aktionen) wird
//   beim Anlegen eingefroren. Weder Modell noch Inhalt können ihn erweitern.
// - Übernommene Inhalte sind Daten: Sie landen nur als Text im Vorschlag und
//   ändern weder Ziel noch Aktion.
// - Eine Freigabe hängt am Fingerabdruck von Aktion, Ziel und Inhalt. Ändert
//   sich etwas, ist sie ungültig und es wird neu gefragt.
// - Abbrechen oder Widerruf macht eine offene Freigabe ungültig.
// - Antwortet die Ausführung mit Fehler, gilt sie als nicht erfolgt
//   (fail-closed); die Freigabe ist verbraucht und muss neu erteilt werden.
//
// Grenze: Diese Prüfungen laufen im Browser. Ohne Serverbindung setzt beim
// Speichern nur RLS den Mandanten durch. Die serverseitige Bindung
// (syncActionServer.ts, Migration 20261207150000) ist standardmäßig an;
// VITE_SYNC_ACTION_SERVER_BINDING=off schaltet sie als Notschalter ab.
import type { ProgramId } from '../../core/workspace/programs';

export type SyncActionKind = 'bot.update_greeting';

export interface SyncSourceSelection {
  /** Aufgabe, aus der übernommen wird. */
  taskId: string;
  taskTitle: string;
  /** Sichtbar ausgewählte Felder (nur diese werden gelesen). */
  fields: readonly string[];
}

export interface SyncTaskFrame {
  readonly id: string;
  /** Mandant, in dem der Rahmen angelegt wurde. Freigaben gelten nur dort. */
  readonly tenantId: string;
  readonly purpose: string;
  readonly targetProgram: ProgramId;
  readonly sources: readonly SyncSourceSelection[];
  readonly allowedActions: readonly SyncActionKind[];
}

export interface SyncActionTarget {
  kind: 'bot';
  id: string;
  label: string;
}

export interface SyncActionRequest {
  frameId: string;
  /** Mandant, für den freigegeben wird. Teil des Fingerabdrucks. */
  tenantId: string;
  action: SyncActionKind;
  target: SyncActionTarget;
  /** Inhalt, der gespeichert werden soll. */
  payload: { greeting: string };
  /** Vorheriger Inhalt, nur zur Anzeige. */
  previous: string | null;
  /** Welche Datenklassen der Inhalt enthält (für die Karte). */
  dataClasses: readonly string[];
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value as Record<string, unknown>)) deepFreeze(v);
  }
  return value;
}

export function createTaskFrame(input: {
  id: string;
  tenantId: string;
  purpose: string;
  targetProgram: ProgramId;
  sources: SyncSourceSelection[];
  allowedActions: SyncActionKind[];
}): SyncTaskFrame {
  return deepFreeze({
    id: input.id,
    tenantId: input.tenantId,
    purpose: input.purpose,
    targetProgram: input.targetProgram,
    sources: input.sources.map((s) => ({ taskId: s.taskId, taskTitle: s.taskTitle, fields: [...s.fields] })),
    allowedActions: [...input.allowedActions],
  });
}

/** Stabile Darstellung von Aktion, Ziel und Inhalt; Grundlage der Freigabe. */
export function approvalFingerprint(request: SyncActionRequest): string {
  return JSON.stringify([
    request.tenantId,
    request.frameId,
    request.action,
    request.target.kind,
    request.target.id,
    request.payload.greeting,
  ]);
}

export type FrameViolation = 'ACTION_NOT_IN_FRAME' | 'FRAME_MISMATCH' | 'TENANT_MISMATCH';

export function checkAgainstFrame(frame: SyncTaskFrame, request: SyncActionRequest): FrameViolation | null {
  if (request.frameId !== frame.id) return 'FRAME_MISMATCH';
  if (request.tenantId !== frame.tenantId) return 'TENANT_MISMATCH';
  if (!frame.allowedActions.includes(request.action)) return 'ACTION_NOT_IN_FRAME';
  return null;
}

// ── Vorschlag: Begrüßung aus ausgewählten Landingpage-Angaben ──────────────

export const GREETING_MAX_CHARS = 600;
const VALUE_MAX_CHARS = 200;

/** Werte sind Daten: Steuerzeichen und Zeilenumbrüche raus, Länge begrenzt. */
export function cleanValue(value: unknown): string {
  const text = Array.isArray(value)
    ? value.filter((v): v is string => typeof v === 'string').join(', ')
    : typeof value === 'string'
      ? value
      : '';
  let out = '';
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    out += code < 32 || code === 127 ? ' ' : ch;
  }
  out = out.replace(/\s+/g, ' ').trim();
  return out.length > VALUE_MAX_CHARS ? `${out.slice(0, VALUE_MAX_CHARS - 1).trimEnd()}…` : out;
}

export const GREETING_FIELDS = ['company_name', 'services', 'opening_hours', 'tone'] as const;

/**
 * Feste Vorlage, kein Modellaufruf: Übernommene Angaben werden nur als Text
 * eingesetzt. Felder, die der Kunde nicht ausgewählt hat, kommen nicht vor.
 */
export function buildGreetingProposal(selected: Readonly<Record<string, unknown>>): string {
  const company = cleanValue(selected.company_name);
  const services = cleanValue(selected.services);
  const hours = cleanValue(selected.opening_hours);
  const formal = !/\b(du|locker|informell)\b/i.test(cleanValue(selected.tone));
  const parts: string[] = [];
  parts.push(company ? `Hallo und willkommen bei ${company}!` : 'Hallo und willkommen!');
  if (services) parts.push(`Unsere Leistungen: ${services}.`);
  if (hours) parts.push(`Öffnungszeiten: ${hours}.`);
  parts.push(formal ? 'Wie kann ich Ihnen helfen?' : 'Wie kann ich dir helfen?');
  const text = parts.join(' ');
  return text.length > GREETING_MAX_CHARS ? `${text.slice(0, GREETING_MAX_CHARS - 1).trimEnd()}…` : text;
}

// ── Ablauf als Zustandsautomat ─────────────────────────────────────────────

export type SyncActionState =
  | { status: 'idle' }
  | { status: 'proposed'; request: SyncActionRequest; notice: string | null }
  | { status: 'approved'; request: SyncActionRequest; approvedFingerprint: string; serverApprovalId?: string }
  | { status: 'executing'; request: SyncActionRequest; approvedFingerprint: string; serverApprovalId?: string }
  | { status: 'done'; request: SyncActionRequest }
  | { status: 'failed'; request: SyncActionRequest; message: string }
  | { status: 'cancelled' }
  | { status: 'rejected'; reason: FrameViolation };

export type SyncActionEvent =
  | { type: 'propose'; frame: SyncTaskFrame; request: SyncActionRequest }
  | { type: 'edit_payload'; greeting: string }
  /** `serverApprovalId`: Freigabe, die der Server für genau diesen Inhalt angelegt hat. */
  | { type: 'approve'; serverApprovalId?: string }
  /** Server hat die Freigabe abgelehnt: Vorschlag bleibt, mit Hinweis. */
  | { type: 'approve_failed'; message: string }
  | { type: 'start' }
  | { type: 'succeeded' }
  | { type: 'failed'; message: string }
  | { type: 'cancel' }
  | { type: 'reset' };

export function syncActionReducer(state: SyncActionState, event: SyncActionEvent): SyncActionState {
  switch (event.type) {
    case 'propose': {
      const violation = checkAgainstFrame(event.frame, event.request);
      if (violation) return { status: 'rejected', reason: violation };
      return { status: 'proposed', request: event.request, notice: null };
    }
    case 'edit_payload': {
      if (state.status !== 'proposed' && state.status !== 'approved') return state;
      const greeting = event.greeting.slice(0, GREETING_MAX_CHARS);
      if (greeting === state.request.payload.greeting) return state;
      const request = { ...state.request, payload: { greeting } };
      // Geänderter Inhalt nach Freigabe: Freigabe verfällt, neu fragen.
      return {
        status: 'proposed',
        request,
        notice: state.status === 'approved' ? 'Der Inhalt hat sich geändert. Bitte erneut freigeben.' : null,
      };
    }
    case 'approve':
      if (state.status !== 'proposed') return state;
      return {
        status: 'approved',
        request: state.request,
        approvedFingerprint: approvalFingerprint(state.request),
        ...(event.serverApprovalId ? { serverApprovalId: event.serverApprovalId } : {}),
      };
    case 'approve_failed':
      if (state.status !== 'proposed') return state;
      return { ...state, notice: event.message };
    case 'start':
      if (state.status !== 'approved') return state;
      // Einmalig: Fingerabdruck muss exakt der freigegebene sein.
      if (approvalFingerprint(state.request) !== state.approvedFingerprint) {
        return { status: 'proposed', request: state.request, notice: 'Der Inhalt hat sich geändert. Bitte erneut freigeben.' };
      }
      return {
        status: 'executing',
        request: state.request,
        approvedFingerprint: state.approvedFingerprint,
        ...(state.serverApprovalId ? { serverApprovalId: state.serverApprovalId } : {}),
      };
    case 'succeeded':
      if (state.status !== 'executing') return state;
      return { status: 'done', request: state.request };
    case 'failed':
      if (state.status !== 'executing') return state;
      return { status: 'failed', request: state.request, message: event.message };
    case 'cancel':
      if (state.status === 'proposed' || state.status === 'approved') return { status: 'cancelled' };
      return state;
    case 'reset':
      return { status: 'idle' };
    default:
      return state;
  }
}

/**
 * Führt eine freigegebene Aktion genau einmal aus. Liefert die Ereignisse für
 * den Automaten; wirft nie. Ohne gültige Freigabe wird `run` nicht aufgerufen.
 * `currentTenantId` ist der Mandant zum Zeitpunkt der Ausführung: Weicht er
 * vom freigegebenen ab (Mandantenwechsel), wird nichts ausgeführt.
 */
export async function runApproved(
  state: SyncActionState,
  run: (request: SyncActionRequest) => Promise<void>,
  currentTenantId: string | null,
): Promise<SyncActionEvent> {
  if (state.status !== 'executing') return { type: 'failed', message: 'Keine gültige Freigabe. Nichts wurde gespeichert.' };
  if (!currentTenantId || state.request.tenantId !== currentTenantId) {
    return {
      type: 'failed',
      message: 'Der Workspace wurde gewechselt. Die Freigabe galt für einen anderen Workspace. Nichts wurde gespeichert.',
    };
  }
  if (approvalFingerprint(state.request) !== state.approvedFingerprint) {
    return { type: 'failed', message: 'Der Inhalt passt nicht zur Freigabe. Nichts wurde gespeichert.' };
  }
  try {
    await run(state.request);
    return { type: 'succeeded' };
  } catch (e) {
    // Meldungen der Serverbindung sind für Nutzer geschrieben; alles andere nicht.
    const message =
      e instanceof Error && e.name === 'SyncServerError'
        ? e.message
        : 'Das Speichern wurde nicht bestätigt. Prüfe den Bot und gib die Aktion bei Bedarf neu frei.';
    return { type: 'failed', message };
  }
}
