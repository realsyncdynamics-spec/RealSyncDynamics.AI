/**
 * Dashboard preview sign-in: the Auth callback is an exact /welcome URL.
 * Store only the internal dashboard destination, never credentials or tokens.
 * Other hosts, checkout, and non-dashboard return paths remain unchanged.
 */
const KEY = 'rs:dashboard-preview-return';
const TTL_MS = 30 * 60 * 1000;

type DashboardPath = '/app/dashboard' | '/app/workspace';
type ResumeStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function browserStorage(): ResumeStorage | null {
  try { return typeof window === 'undefined' ? null : window.localStorage; }
  catch { return null; }
}

export function isDashboardPreviewOrigin(origin: string): boolean {
  return /^https:\/\/(?:feature-sync-ai-workspace|[0-9a-f]{8})\.realsyncdynamics-ai\.pages\.dev$/.test(origin);
}

function isDashboardPath(path: unknown): path is DashboardPath {
  return path === '/app/dashboard' || path === '/app/workspace';
}

export function prepareDashboardPreviewCallback(
  path: string,
  origin = typeof window === 'undefined' ? '' : window.location.origin,
  storage = browserStorage(),
  now = Date.now(),
): string {
  if (!isDashboardPreviewOrigin(origin) || !path.startsWith('/welcome?')) return path;
  const query = new URLSearchParams(path.slice('/welcome?'.length));
  const next = query.get('next');
  if (query.size !== 1 || !isDashboardPath(next)) return path;
  try {
    storage?.setItem(KEY, JSON.stringify({ path: next, exp: now + TTL_MS }));
  } catch {
    // An unavailable browser store must not prevent authentication.
  }
  return '/welcome';
}

export function consumeDashboardPreviewTarget(
  origin = typeof window === 'undefined' ? '' : window.location.origin,
  storage = browserStorage(),
  now = Date.now(),
): DashboardPath | null {
  if (!isDashboardPreviewOrigin(origin) || !storage) return null;
  try {
    const raw = storage.getItem(KEY);
    storage.removeItem(KEY);
    if (!raw) return null;
    const value = JSON.parse(raw);
    if (!value || typeof value.exp !== 'number' || !Number.isFinite(value.exp) ||
      value.exp <= now || value.exp > now + TTL_MS || !isDashboardPath(value.path)) return null;
    return value.path;
  } catch { return null; }
}
