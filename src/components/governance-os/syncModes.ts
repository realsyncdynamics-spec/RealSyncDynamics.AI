// Modi des SYNC-Eingabefelds (AP-GS-01, 13.12.2026): Chat, Research, Agent,
// Build. Reine Logik ohne React, damit sie direkt testbar ist.
//
// Kein Modus öffnet einen neuen KI-Weg:
// - Chat  → vorhandener Assistent rechts (ASSISTANT_PROMPT_EVENT, Gateway-Pfad).
// - Agent → Abschnitt „Aktionen“ im SYNC-Panel (Freigabekarte). Freie Aufträge
//           an Agenten gibt es erst nach der Agent Control Plane; der Text
//           wird deshalb nicht weitergegeben.
// - Build → /build, Text nur als Navigationszustand (nie in der URL).
// - Research → gesperrt, bis eine Websuche mit Quellenpflicht angebunden ist.
//
// Verfügbarkeit kommt aus src/product/implementation-status.ts (AGENTS.md:
// keine erfundenen Statuswerte).
import { getImplementation, type ImplementationStatus } from '../../product/implementation-status';
import { syncBuildDraftState, type SyncBuildDraftState } from '../../features/build-studio/entry';
import type { AssistantPromptDetail } from './assistantPrompt';

export type SyncMode = 'chat' | 'research' | 'agent' | 'build';

export interface SyncModeDef {
  id: SyncMode;
  label: string;
  /** Ein Satz unter dem Feld: was passiert beim Senden. */
  hint: string;
  placeholder: string;
  /** Registry-Eintrag, aus dem der Status kommt; null = Teil der App-Shell. */
  statusId: string | null;
}

export const SYNC_MODES: readonly SyncModeDef[] = [
  {
    id: 'chat',
    label: 'Chat',
    hint: 'Frage, Text oder Entwurf. Der Assistent rechts antwortet und zeigt vorher seinen Datenhinweis.',
    placeholder: 'Was soll SYNC für dich tun? Zum Beispiel: Formuliere eine Antwort auf diese Kundenanfrage.',
    statusId: null,
  },
  {
    id: 'research',
    label: 'Research',
    hint: 'Recherche mit Quellenangaben ist in Vorbereitung.',
    placeholder: 'Recherche ist in Vorbereitung.',
    statusId: 'sync-research-mode',
  },
  {
    id: 'agent',
    label: 'Agent',
    hint: 'Agenten handeln nur über freigegebene Aktionen. Senden öffnet die Aktionen mit Freigabekarte; dein Text bleibt hier stehen.',
    placeholder: 'Welche Aufgabe soll ein Agent vorbereiten? Ausgeführt wird erst nach deiner Freigabe.',
    statusId: null,
  },
  {
    id: 'build',
    label: 'Build',
    hint: 'Öffnet das Build Studio mit deiner Beschreibung. Veröffentlicht wird nichts ohne deine Freigabe.',
    placeholder: 'Was willst du bauen? Zum Beispiel: Landingpage für meinen Handwerksbetrieb mit Kontaktformular.',
    statusId: 'web-builder',
  },
];

export const DEFAULT_SYNC_MODE: SyncMode = 'chat';

export function syncModeDef(mode: SyncMode): SyncModeDef {
  return SYNC_MODES.find((m) => m.id === mode) ?? SYNC_MODES[0]!;
}

/** Status aus der Registry; Modi ohne Eintrag gehören zur App-Shell. */
export function syncModeStatus(mode: SyncMode): ImplementationStatus {
  const def = syncModeDef(mode);
  if (!def.statusId) return getImplementation('app-shell')?.status ?? 'coming-soon';
  return getImplementation(def.statusId)?.status ?? 'coming-soon';
}

export function syncModeAvailable(mode: SyncMode): boolean {
  return syncModeStatus(mode) !== 'coming-soon';
}

export const SYNC_MODE_STATUS_LABEL: Record<ImplementationStatus, string | null> = {
  live: null,
  preview: 'Vorschau',
  'coming-soon': 'In Vorbereitung',
};

export type SyncIntent =
  | { type: 'assistant'; detail: AssistantPromptDetail }
  | { type: 'open-actions' }
  | { type: 'navigate'; to: string; state: SyncBuildDraftState }
  | { type: 'blocked'; reason: 'empty' | 'unavailable' | 'too-long' };

/**
 * Was beim Senden passiert. Leerer Text, gesperrter Modus und zu langer
 * Text ergeben `blocked` — dann wird nichts gesendet und nichts geöffnet.
 */
export function resolveSyncIntent(mode: SyncMode, raw: string, maxChars: number): SyncIntent {
  const text = raw.trim();
  if (!syncModeAvailable(mode)) return { type: 'blocked', reason: 'unavailable' };
  if (mode === 'agent') return { type: 'open-actions' };
  if (!text) return { type: 'blocked', reason: 'empty' };
  if (text.length > maxChars) return { type: 'blocked', reason: 'too-long' };
  if (mode === 'build') {
    const state = syncBuildDraftState(text);
    if (!state) return { type: 'blocked', reason: 'too-long' };
    return { type: 'navigate', to: '/build', state };
  }
  return { type: 'assistant', detail: { prompt: text } };
}

/** Text bleibt nach dem Senden stehen, wenn er nicht weitergegeben wurde. */
export function clearsInput(intent: SyncIntent): boolean {
  return intent.type === 'assistant' || intent.type === 'navigate';
}

/**
 * Spracheingabe nur mit `VITE_SYNC_VOICE_INPUT=true` (Standard aus): Die
 * Web Speech API von Chrome schickt das Audio zur Erkennung an Google.
 * Vor dem Einschalten Datenschutzhinweis und VIO-Prüfung.
 */
export function isSyncVoiceInputEnabled(): boolean {
  return import.meta.env?.VITE_SYNC_VOICE_INPUT === 'true';
}
