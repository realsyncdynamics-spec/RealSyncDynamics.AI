/**
 * Geplante Mandanten-Hosts. Noch keine DNS-Zone und kein Zertifikat.
 * Ein unbekannter Name liefert keinen Mandanten.
 */

export const PLATFORM_SITE_SUFFIX = 'sites.realsyncdynamicsai.de';

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,40}[a-z0-9])?$/;

export function platformHostname(projectSlug: string): string | null {
  const slug = projectSlug.trim().toLowerCase();
  if (!SLUG.test(slug)) return null;
  return `${slug}.${PLATFORM_SITE_SUFFIX}`;
}

/** Leere Tabelle, bis ein Provisioning-Auftrag einen Host wirklich anlegt. */
export function tenantForHostname(
  host: string,
  routes: ReadonlyMap<string, string>,
): string | null {
  const key = host.trim().toLowerCase().replace(/\.$/, '');
  if (!key.endsWith(`.${PLATFORM_SITE_SUFFIX}`) && key !== PLATFORM_SITE_SUFFIX) return null;
  return routes.get(key) ?? null;
}
