// Auth-Gate für Seiten, die ohne Anmeldung nach `/welcome` umleiten.
//
// `SupabaseAuthProvider` startet mit `isLoading: true` und `user: null`, bis
// `getSession()` zurück ist. Wer in diesem Fenster nur `isAuthenticated`
// prüft, schickt angemeldete Nutzer bei Deep-Link oder Reload zum Login.
// Deshalb: erst warten (`pending`), dann entscheiden.

export type AuthGateState = 'pending' | 'anonymous' | 'authenticated';

export function resolveAuthGate(auth: { isLoading: boolean; isAuthenticated: boolean }): AuthGateState {
  if (auth.isLoading) return 'pending';
  return auth.isAuthenticated ? 'authenticated' : 'anonymous';
}

/** Ziel der Login-Umleitung; `next` führt nach der Anmeldung zurück. */
export function welcomeRedirectPath(pathname: string, search = ''): string {
  return `/welcome?next=${encodeURIComponent(pathname + search)}`;
}
