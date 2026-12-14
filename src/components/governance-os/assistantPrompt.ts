import type { GovernanceAgentId } from './governanceAgents';

/**
 * Öffnet den Assistenten der App-Shell mit vorbefülltem Text.
 *
 * Auslöser (z. B. „Session starten“ in der Übersicht) senden
 * `new CustomEvent(ASSISTANT_PROMPT_EVENT, { detail: { prompt } })`;
 * GovernanceBrowserShell öffnet daraufhin GovernanceChatSidebar. Gesendet wird
 * erst durch den Nutzer — der Chat routet über die USA und zeigt vorher den
 * Hinweis.
 */
export const ASSISTANT_PROMPT_EVENT = 'realsync:assistant-prompt';

export interface AssistantPromptDetail {
  prompt?: string;
  /** Optional vorgewählter Agent (ID aus GOVERNANCE_AGENTS). */
  agent?: GovernanceAgentId;
}

/**
 * Öffnet einen Abschnitt des SYNC-Panels ohne Text (z. B. „Aktionen“ aus dem
 * Agent-Modus des Eingabefelds). Es wird nichts gesendet und nichts ausgeführt.
 */
export const SYNC_OPEN_SECTION_EVENT = 'realsync:sync-open-section';

export interface SyncOpenSectionDetail {
  section: 'assistant' | 'actions' | 'runtime';
}
