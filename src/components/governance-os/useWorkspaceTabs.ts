// Zustand der Aufgaben-Tabs (AP-WS1). Folgt der Route: Jede Navigation in ein
// Programm aktiviert oder öffnet dessen Tab. Die Liste wird je Nutzer und
// Mandant im Browser gespeichert (siehe workspaceTabs.ts).
import { useCallback, useEffect, useReducer } from 'react';
import { useLocation } from 'react-router-dom';
import { useOptionalTenant } from '../../core/access/TenantProvider';
import { useAuth } from '../../lib/useAuth';
import {
  INITIAL_WORKSPACE_TABS,
  loadTabs,
  saveTabs,
  storageKeyFor,
  workspaceTabsReducer,
} from './workspaceTabs';

function browserStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function useWorkspaceTabs() {
  const { pathname } = useLocation();
  const { user } = useAuth();
  const tenant = useOptionalTenant();
  const storageKey = storageKeyFor(user?.id, tenant?.activeTenantId);
  const [state, dispatch] = useReducer(workspaceTabsReducer, INITIAL_WORKSPACE_TABS);

  // Nutzer oder Mandant gewechselt: nur die Tabs dieses Schlüssels laden.
  // Die aktuelle Route wird danach wieder als Tab eingetragen.
  useEffect(() => {
    dispatch({ type: 'hydrate', storageKey, tabs: loadTabs(browserStorage(), storageKey) });
    dispatch({ type: 'visit', pathname, now: Date.now() });
    // Bewusst nur storageKey als Abhängigkeit; Routenwechsel übernimmt der nächste Effekt.
  }, [storageKey]);

  useEffect(() => {
    dispatch({ type: 'visit', pathname, now: Date.now() });
  }, [pathname]);

  // Nur unter dem Schlüssel speichern, für den die Liste geladen wurde.
  useEffect(() => {
    if (state.storageKey && state.storageKey === storageKey) {
      saveTabs(browserStorage(), state.storageKey, state.tabs);
    }
  }, [state.tabs, state.storageKey, storageKey]);

  const closeTab = useCallback((id: string) => dispatch({ type: 'close', id }), []);
  const dismissNotice = useCallback(() => dispatch({ type: 'dismiss_notice' }), []);

  return { state, closeTab, dismissNotice };
}
