/**
 * Ziel nach dem Login — wann zählt `?next=` als echter Rücksprung?
 *
 * Kundenerlebnis-Check 07.12.2026: Der Beta-Button der Startseite schickt
 * `next=/app/dashboard?beta=1&plan=growth`. Weil `next` in `Welcome.tsx`
 * immer gewann, landeten neue Mandanten ohne Einrichtung im Dashboard und
 * sahen `/app/activation` nie.
 *
 * Regel: Ein `next` auf `/app/dashboard` ist kein unterbrochener Ablauf
 * (Checkout, Deep Link), sondern nur das Standardziel mit Zusatzparametern.
 * Dafür gilt die normale Onboarding-Prüfung; die Parameter (z. B. `beta=1`)
 * gehen an `/app/activation` mit, damit die Beta-Anmeldung in der App greift.
 * Jedes andere sichere `next` gewinnt wie bisher sofort.
 */
const DASHBOARD_PATH = '/app/dashboard';
const ACTIVATION_PATH = '/app/activation';

function splitPath(path: string): { pathname: string; search: string } {
  const hashless = path.split('#')[0];
  const q = hashless.indexOf('?');
  return q === -1
    ? { pathname: hashless, search: '' }
    : { pathname: hashless.slice(0, q), search: hashless.slice(q) };
}

/** `true`, wenn `next` nur das Standard-Dashboard (ggf. mit Parametern) meint. */
export function isDefaultDashboardNext(next: string | null): boolean {
  if (!next) return false;
  const { pathname } = splitPath(next);
  return pathname === DASHBOARD_PATH || pathname === `${DASHBOARD_PATH}/`;
}

/**
 * Ziel nach aufgelöstem Mandanten.
 * @param next     bereits mit `safeInternalPath` geprüfter Wert oder `null`
 * @param onboarded `false` = Mandant ohne `onboarded_at`, `null` = unbekannt
 */
export function resolvePostLoginDestination(next: string | null, onboarded: boolean | null): string {
  if (next && !isDefaultDashboardNext(next)) return next;
  const search = next ? splitPath(next).search : '';
  if (onboarded === false) return `${ACTIVATION_PATH}${search}`;
  return next ?? DASHBOARD_PATH;
}
