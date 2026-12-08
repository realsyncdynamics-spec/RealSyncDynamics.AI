/**
 * Mandanten-Hosts unter einer konfigurierbaren Basis.
 * Produktion bleibt sites.realsyncdynamicsai.de in der bestehenden Zone.
 * Eine eigene Subdomain-Zone wird nicht angenommen.
 */

export const PLATFORM_SITE_SUFFIX = 'sites.realsyncdynamicsai.de';
export const STAGING_SITE_SUFFIX = 'sites.staging.invalid';

export const RESERVED_LABELS: ReadonlySet<string> = new Set([
  'www', 'api', 'app', 'admin', 'mail', 'ftp', 'ns', 'ns1', 'ns2',
  'status', 'dashboard', 'auth', 'login', 'billing', 'static', 'cdn',
  'assets', 'governance', 'preview', 'staging', 'autoconfig', 'autodiscover',
  'localhost', 'sites', 'landingpages', 'realsync', 'wildcard',
]);

export const PLATFORM_HOSTS: ReadonlySet<string> = new Set([
  'realsyncdynamicsai.de',
  'www.realsyncdynamicsai.de',
  'api.realsyncdynamicsai.de',
  'app.realsyncdynamicsai.de',
  'landingpages.realsyncdynamicsai.de',
]);

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,40}[a-z0-9])?$/;
const BASE = /^[a-z0-9.-]+\.[a-z]{2,}$/;

export function platformHostname(projectSlug: string, baseDomain = PLATFORM_SITE_SUFFIX): string | null {
  const slug = projectSlug.trim().toLowerCase();
  const base = baseDomain.trim().toLowerCase().replace(/\.$/, '');
  if (!SLUG.test(slug) || RESERVED_LABELS.has(slug) || !BASE.test(base)) return null;
  const host = `${slug}.${base}`;
  if (PLATFORM_HOSTS.has(host) || PLATFORM_HOSTS.has(base)) return null;
  return host;
}

/** Leere oder fremde Tabelle liefert keinen Mandanten. Reservierte Namen auch nicht. */
export function tenantForHostname(
  host: string,
  routes: ReadonlyMap<string, string>,
  baseDomain = PLATFORM_SITE_SUFFIX,
): string | null {
  const key = host.trim().toLowerCase().replace(/\.$/, '');
  const base = baseDomain.trim().toLowerCase().replace(/\.$/, '');
  if (PLATFORM_HOSTS.has(key)) return null;
  if (!key.endsWith(`.${base}`)) return null;
  const label = key.slice(0, -(base.length + 1));
  if (!SLUG.test(label) || label.includes('.') || RESERVED_LABELS.has(label)) return null;
  return routes.get(key) ?? null;
}
