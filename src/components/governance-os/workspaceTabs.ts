// Aufgaben-Tabs im Arbeitsbereich (AP-WS1, Auftrag Dominik 07.12.2026).
//
// Ein Tab ist ein geöffnetes Programm aus dem Programmregister
// (src/core/workspace/programs.ts) mit seiner aktuellen Route. Öffnet der
// Nutzer ein Programm, das schon offen ist, wird dessen Tab aktiv; sonst
// entsteht ein neuer Tab. Navigation innerhalb eines Programms ändert nur die
// Route seines Tabs.
//
// Gespeichert wird nur die Tab-Liste (Programm, Pfad, Zeitpunkt) — keine
// Suchparameter, keine Formularinhalte, keine Kundendaten — und nur unter
// einem Schlüssel je Nutzer UND Mandant. Tabs eines anderen Mandanten werden
// nie geladen.
import { activeProgramFor, programById, type ProgramId } from '../../core/workspace/programs';

export const MAX_WORKSPACE_TABS = 8;
const STORAGE_PREFIX = 'realsync.workspaceTabs.v1';

export interface WorkspaceTab {
  id: string;
  programId: ProgramId;
  /** Nur der Pfad, ohne Suchparameter und Anker. */
  route: string;
  title: string;
  openedAt: number;
}

export interface WorkspaceTabsState {
  tabs: WorkspaceTab[];
  activeId: string | null;
  /** Schlüssel, für den die Liste geladen wurde; nur dorthin wird gespeichert. */
  storageKey: string | null;
  /** Titel des Tabs, der wegen der Obergrenze geschlossen wurde. */
  evictedTitle: string | null;
}

export const INITIAL_WORKSPACE_TABS: WorkspaceTabsState = {
  tabs: [],
  activeId: null,
  storageKey: null,
  evictedTitle: null,
};

export type WorkspaceTabsAction =
  | { type: 'visit'; pathname: string; now: number }
  | { type: 'close'; id: string }
  | { type: 'hydrate'; storageKey: string | null; tabs: WorkspaceTab[] }
  | { type: 'dismiss_notice' };

export function tabIdFor(programId: ProgramId): string {
  return `program-${programId}`;
}

/** Programm und Pfad zu einer Route; null, wenn die Route zu keinem Programm gehört. */
export function programTabFor(pathname: string): { programId: ProgramId; route: string; title: string } | null {
  const route = pathname.split(/[?#]/)[0] ?? '';
  if (!isSafeRoute(route)) return null;
  const programId = activeProgramFor(route);
  const program = programById(programId);
  if (!programId || !program) return null;
  return { programId, route, title: program.label };
}

function isSafeRoute(route: string): boolean {
  return route.startsWith('/') && !route.startsWith('//') && !route.includes('\\') && route.length <= 512;
}

export function workspaceTabsReducer(state: WorkspaceTabsState, action: WorkspaceTabsAction): WorkspaceTabsState {
  switch (action.type) {
    case 'visit': {
      const target = programTabFor(action.pathname);
      // Routen außerhalb der Programme (z. B. Einstellungen) lassen die Tabs
      // unverändert; kein Programm-Tab ist dann aktiv.
      if (!target) return state.activeId === null ? state : { ...state, activeId: null };
      const id = tabIdFor(target.programId);
      const existing = state.tabs.find((t) => t.id === id);
      if (existing) {
        if (existing.route === target.route && state.activeId === id) return state;
        return {
          ...state,
          activeId: id,
          tabs: state.tabs.map((t) => (t.id === id ? { ...t, route: target.route } : t)),
        };
      }
      let tabs = [...state.tabs, { id, ...target, openedAt: action.now }];
      let evictedTitle: string | null = null;
      if (tabs.length > MAX_WORKSPACE_TABS) {
        // Der älteste inaktive Tab schließt; der neue Tab ist der aktive.
        const oldest = tabs
          .filter((t) => t.id !== id)
          .reduce((a, b) => (b.openedAt < a.openedAt ? b : a));
        tabs = tabs.filter((t) => t.id !== oldest.id);
        evictedTitle = oldest.title;
      }
      return { ...state, tabs, activeId: id, evictedTitle };
    }
    case 'close': {
      if (!state.tabs.some((t) => t.id === action.id)) return state;
      const tabs = state.tabs.filter((t) => t.id !== action.id);
      return { ...state, tabs, activeId: state.activeId === action.id ? null : state.activeId };
    }
    case 'hydrate':
      return { tabs: action.tabs, activeId: null, storageKey: action.storageKey, evictedTitle: null };
    case 'dismiss_notice':
      return state.evictedTitle === null ? state : { ...state, evictedTitle: null };
    default:
      return state;
  }
}

/** Tab, der nach dem Schließen von `id` aktiv werden soll: rechter Nachbar, sonst linker. */
export function neighbourAfterClose(tabs: readonly WorkspaceTab[], id: string): WorkspaceTab | null {
  const index = tabs.findIndex((t) => t.id === id);
  if (index < 0) return null;
  return tabs[index + 1] ?? tabs[index - 1] ?? null;
}

export function storageKeyFor(userId: string | null | undefined, tenantId: string | null | undefined): string | null {
  if (!userId || !tenantId) return null;
  return `${STORAGE_PREFIX}:${userId}:${tenantId}`;
}

/**
 * Liest eine gespeicherte Tab-Liste. Kaputter oder fremder Inhalt ergibt eine
 * leere Liste; Titel kommen immer aus dem Programmregister, nie aus dem Speicher.
 */
export function parseStoredTabs(raw: string | null): WorkspaceTab[] {
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const result: WorkspaceTab[] = [];
  for (const item of data) {
    if (!item || typeof item !== 'object') continue;
    const { programId, route, openedAt } = item as Record<string, unknown>;
    if (typeof route !== 'string' || typeof openedAt !== 'number' || !Number.isFinite(openedAt)) continue;
    const target = programTabFor(route);
    if (!target || target.programId !== programId || target.route !== route) continue;
    const id = tabIdFor(target.programId);
    if (result.some((t) => t.id === id)) continue;
    result.push({ id, ...target, openedAt });
    if (result.length === MAX_WORKSPACE_TABS) break;
  }
  return result;
}

export function serializeTabs(tabs: readonly WorkspaceTab[]): string {
  return JSON.stringify(tabs.map(({ programId, route, openedAt }) => ({ programId, route, openedAt })));
}

export function loadTabs(storage: Pick<Storage, 'getItem'> | null, key: string | null): WorkspaceTab[] {
  if (!storage || !key) return [];
  try {
    return parseStoredTabs(storage.getItem(key));
  } catch {
    return [];
  }
}

export function saveTabs(storage: Pick<Storage, 'setItem'> | null, key: string | null, tabs: readonly WorkspaceTab[]): void {
  if (!storage || !key) return;
  try {
    storage.setItem(key, serializeTabs(tabs));
  } catch {
    // Speicher voll oder gesperrt: Tabs bleiben nur für diese Sitzung erhalten.
  }
}
