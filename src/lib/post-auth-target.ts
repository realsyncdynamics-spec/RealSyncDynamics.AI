/**
 * Ziel nach erfolgreichem Login merken und nach der Rückkehr einlösen.
 *
 * Hintergrund: Akzeptiert Supabase das `redirectTo` eines OAuth- oder
 * Magic-Link-Logins nicht (Redirect-URL nicht in der Allowlist), fällt
 * GoTrue auf die Site-URL zurück. Die Person landet dann auf `/?code=…`
 * und bleibt auf der Startseite hängen. `AuthCallbackRecovery` löst den
 * Code dort ein und schickt sie mit diesem Helper weiter.
 *
 * Gespeichert wird nur ein interner Pfad (kein Code, kein Token), geprüft
 * mit `safeInternalPath` gegen Open-Redirects. localStorage statt
 * sessionStorage, weil der Magic Link meist in einem neuen Tab öffnet.
 */
import { safeInternalPath } from './safeInternalPath';

export const POST_AUTH_TARGET_KEY = 'rsd.postAuthTarget';
/** Gemerkte Ziele verfallen nach 30 Minuten. */
export const POST_AUTH_TARGET_TTL_MS = 30 * 60 * 1000;
/** Ziel, wenn nichts gemerkt wurde: dieselbe Fortsetzung wie nach /login. */
export const DEFAULT_POST_AUTH_TARGET = '/welcome';

type StoredTarget = { path: string; at: number };

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** Merkt den internen Pfad, auf dem es nach dem Login weitergehen soll. */
export function rememberPostAuthTarget(path: string | null | undefined, now = Date.now()): void {
  const safe = safeInternalPath(path);
  const store = storage();
  if (!safe || !store) return;
  try {
    store.setItem(POST_AUTH_TARGET_KEY, JSON.stringify({ path: safe, at: now } satisfies StoredTarget));
  } catch {
    /* Speicher voll oder gesperrt: Fallback-Ziel greift. */
  }
}

/** Liest das gemerkte Ziel einmalig aus (und löscht es). Abgelaufen oder ungültig → null. */
export function consumePostAuthTarget(now = Date.now()): string | null {
  const store = storage();
  if (!store) return null;
  let raw: string | null = null;
  try {
    raw = store.getItem(POST_AUTH_TARGET_KEY);
    store.removeItem(POST_AUTH_TARGET_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredTarget>;
    if (typeof parsed.at !== 'number' || now - parsed.at > POST_AUTH_TARGET_TTL_MS || parsed.at > now + 60_000) {
      return null;
    }
    return safeInternalPath(typeof parsed.path === 'string' ? parsed.path : null);
  } catch {
    return null;
  }
}

export type RootAuthCallback =
  | { kind: 'code' }
  | { kind: 'error'; error: string; description: string | null }
  | null;

/**
 * Erkennt einen Auth-Rücksprung auf der Startseite (Site-URL-Fallback).
 * Nur `/` zählt: andere Routen (z. B. Stripe-OAuth-Callback) behandeln
 * ihr `?code=` selbst.
 */
export function detectRootAuthCallback(
  loc: Pick<Location, 'pathname' | 'search' | 'hash'>,
): RootAuthCallback {
  if (loc.pathname !== '/' && loc.pathname !== '') return null;
  const query = new URLSearchParams(loc.search);
  const hash = new URLSearchParams(loc.hash.replace(/^#/, ''));
  const error = query.get('error') ?? hash.get('error');
  if (error) {
    return { kind: 'error', error, description: query.get('error_description') ?? hash.get('error_description') };
  }
  if (query.has('code')) return { kind: 'code' };
  return null;
}
