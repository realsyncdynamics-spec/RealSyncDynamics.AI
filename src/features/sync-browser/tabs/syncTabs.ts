// SYNC Browser — Tab-Zustand der Dashboard-Shell (AP-01).
//
// Das Dashboard ist der SYNC Browser: Produkt-Tabs (eigene Programme, eine
// Route der App) und externe Tabs (fremde Webseiten) liegen in derselben
// Oberfläche. Dieses Modul hält nur den Zustand im Client. Es entscheidet
// keine Berechtigung.
//
// Verbindliche Grundregel (Auftrag Rev. 2, Abschnitt 1.1): Externe Tabs sind
// für den Kunden manuell nutzbar, für SYNC aber weder lesbar noch steuerbar.
// `agentAccess` ist deshalb hier fest `none`. Eine Erweiterung darf nur aus
// einer serverseitig geprüften Freigabe kommen (AP-03, Governance Gateway) und
// nie aus dem Client, einem Toolaufruf oder Seiteninhalt.
//
// Jeder externe Tab ist eine eigene Browser-Sitzung („Browser 1/2/3“) mit
// eigenem Loginzustand. Eine Sitzung übernimmt keine Rechte einer anderen.

/** Zugriff von SYNC auf einen externen Tab. In AP-01 gibt es nur `none`. */
export type RemoteAgentAccess = { readonly kind: 'none' };

/**
 * Zustand der Browser-Sitzung hinter dem Tab. Bis ein Browserprovider
 * angebunden ist (AP-02), gibt es keine Remote-Sitzung; der Tab zeigt dann die
 * clientseitige Vorschau mit ehrlichem Hinweis.
 */
export type RemoteBrowserState = 'not_connected';

export interface RemoteTab {
  readonly id: string;
  readonly kind: 'remote';
  /** Laufende Nummer der Sitzung, sichtbar als „Browser N“. */
  readonly sessionNumber: number;
  readonly url: string;
  readonly host: string;
  readonly browserState: RemoteBrowserState;
  readonly agentAccess: RemoteAgentAccess;
}

export type ActiveTab = { readonly kind: 'product' } | { readonly kind: 'remote'; readonly id: string };

export interface SyncTabsState {
  readonly remoteTabs: readonly RemoteTab[];
  readonly active: ActiveTab;
  /** Nächste Sitzungsnummer; wird nie wiederverwendet. */
  readonly nextSessionNumber: number;
}

/**
 * Vorläufige Obergrenze gleichzeitiger externer Tabs. Die tatsächliche
 * Gleichzeitigkeit hängt später von Tarif und Budget ab und wird serverseitig
 * erzwungen; dieser Wert verhindert nur eine unbegrenzte Liste im Client.
 */
export const MAX_REMOTE_TABS = 3;

export const NO_AGENT_ACCESS: RemoteAgentAccess = Object.freeze({ kind: 'none' });

export const INITIAL_SYNC_TABS: SyncTabsState = {
  remoteTabs: [],
  active: { kind: 'product' },
  nextSessionNumber: 1,
};

export type SyncTabsAction =
  | { type: 'open_remote'; url: string }
  | { type: 'activate_remote'; id: string }
  | { type: 'activate_product' }
  | { type: 'close_remote'; id: string };

/** Nur http(s); alles andere (javascript:, data:, file:, …) wird verworfen. */
export function parseRemoteUrl(input: string): { url: string; host: string } | null {
  try {
    const parsed = new URL(input.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (!parsed.hostname) return null;
    return { url: parsed.href, host: parsed.hostname };
  } catch {
    return null;
  }
}

export function syncTabsReducer(state: SyncTabsState, action: SyncTabsAction): SyncTabsState {
  switch (action.type) {
    case 'open_remote': {
      const parsed = parseRemoteUrl(action.url);
      if (!parsed) return state;
      if (state.remoteTabs.length >= MAX_REMOTE_TABS) return state;
      const sessionNumber = state.nextSessionNumber;
      const tab: RemoteTab = {
        id: `remote-${sessionNumber}`,
        kind: 'remote',
        sessionNumber,
        url: parsed.url,
        host: parsed.host,
        browserState: 'not_connected',
        agentAccess: NO_AGENT_ACCESS,
      };
      return {
        remoteTabs: [...state.remoteTabs, tab],
        active: { kind: 'remote', id: tab.id },
        nextSessionNumber: sessionNumber + 1,
      };
    }
    case 'activate_remote': {
      if (!state.remoteTabs.some((t) => t.id === action.id)) return state;
      if (state.active.kind === 'remote' && state.active.id === action.id) return state;
      return { ...state, active: { kind: 'remote', id: action.id } };
    }
    case 'activate_product': {
      if (state.active.kind === 'product') return state;
      return { ...state, active: { kind: 'product' } };
    }
    case 'close_remote': {
      if (!state.remoteTabs.some((t) => t.id === action.id)) return state;
      const remoteTabs = state.remoteTabs.filter((t) => t.id !== action.id);
      const closedWasActive = state.active.kind === 'remote' && state.active.id === action.id;
      return {
        ...state,
        remoteTabs,
        active: closedWasActive ? { kind: 'product' } : state.active,
      };
    }
    default:
      return state;
  }
}

export function activeRemoteTab(state: SyncTabsState): RemoteTab | null {
  if (state.active.kind !== 'remote') return null;
  const { id } = state.active;
  return state.remoteTabs.find((t) => t.id === id) ?? null;
}

export function canOpenRemoteTab(state: SyncTabsState): boolean {
  return state.remoteTabs.length < MAX_REMOTE_TABS;
}
