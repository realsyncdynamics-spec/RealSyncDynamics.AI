/**
 * Veröffentlichung auf einer Plattform-Subdomain.
 * Live wird nur gesetzt, wenn die Probe die neue Version wirklich ausliefert.
 * Kein Cloudflare-Aufruf und keine DNS-Änderung.
 */

import { platformHostname } from '../platformHost';
import { objectKey } from './exchange';
import type { ObjectBucket } from './workerRoute';

export const MAX_SITE_BYTES = 1_000_000;

export type PublishPhase =
  | 'draft'
  | 'validating'
  | 'approval_required'
  | 'action_required'
  | 'verifying'
  | 'live'
  | 'failed'
  | 'disabled';

export interface SiteVersion {
  id: string;
  body: string;
  marker: string;
  token: string;
}

export interface SiteRecord {
  tenantId: string;
  projectId: string;
  hostname: string;
  phase: PublishPhase;
  reason: string;
  versions: SiteVersion[];
  liveVersionId: string | null;
  /** Version, die während der Probe ausgeliefert wird. Sonst null. */
  pendingVersionId: string | null;
}

export interface SiteStore {
  get(hostname: string): Promise<SiteRecord | null>;
  save(record: SiteRecord): Promise<void>;
}

export interface ProbeResult {
  status: number;
  body: string;
  headers: Record<string, string>;
}

export interface Probe {
  (hostname: string, marker: string): Promise<ProbeResult>;
}

export interface PublishAttempt {
  actorTenantId: string;
  projectId: string;
  slug: string;
  html: string;
  entitled: boolean;
  approved: boolean;
  /** False, solange die Zone nicht eingerichtet und freigegeben ist. */
  hostReady: boolean;
}

const ACTIVE_MARKUP = /<script\b|javascript:|onerror\s*=|onload\s*=/i;

function markerFor(token: string): string {
  return `<!--${token}-->`;
}

function versionToken(id: string, html: string): string | null {
  let hash = 2166136261;
  for (const char of html) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  const token = `sv.${id}.${(hash >>> 0).toString(16)}`;
  if (html.includes(token)) return null;
  return token;
}

function headerValue(headers: Record<string, string>, name: string): string {
  const found = Object.entries(headers).find(([key]) => key.toLowerCase() === name);
  return found?.[1] ?? '';
}

function failed(
  partial: Pick<SiteRecord, 'tenantId' | 'projectId' | 'hostname'>,
  reason: string,
  previous: SiteRecord | null,
): SiteRecord {
  return {
    tenantId: partial.tenantId,
    projectId: partial.projectId,
    hostname: partial.hostname,
    phase: 'failed',
    reason,
    versions: previous?.versions ?? [],
    liveVersionId: previous?.liveVersionId ?? null,
    pendingVersionId: null,
  };
}

async function readProbe(probe: Probe, hostname: string, marker: string): Promise<ProbeResult> {
  try {
    return await probe(hostname, marker);
  } catch {
    return { status: 0, body: '', headers: {} };
  }
}

export async function publishSite(
  store: SiteStore,
  bucket: ObjectBucket,
  probe: Probe,
  attempt: PublishAttempt,
): Promise<SiteRecord> {
  const hostname = platformHostname(attempt.slug);
  const previous = hostname ? await store.get(hostname) : null;
  const base = {
    tenantId: attempt.actorTenantId,
    projectId: attempt.projectId,
    hostname: hostname ?? '',
  };

  if (!attempt.actorTenantId.trim()) {
    return failed(base, 'Anmeldung fehlt. Es wird nichts veröffentlicht.', previous);
  }
  if (!hostname) {
    return failed(base, 'Der Projektname ist als Adresse nicht zulässig.', previous);
  }
  if (previous && previous.tenantId !== attempt.actorTenantId) {
    return failed(
      { ...base, tenantId: previous.tenantId, projectId: previous.projectId },
      'Diese Adresse gehört einem anderen Mandanten und wird nicht übernommen.',
      previous,
    );
  }
  if (!attempt.entitled) {
    const blocked = failed(base, 'siteos.publish fehlt. Der Tarif wird nicht geändert.', previous);
    if (previous) await store.save(blocked);
    return blocked;
  }
  if (!attempt.approved) {
    const waiting: SiteRecord = {
      ...(previous ?? { ...base, versions: [], liveVersionId: null, pendingVersionId: null }),
      phase: 'approval_required',
      reason: 'Die Veröffentlichung braucht eine ausdrückliche Freigabe.',
      pendingVersionId: null,
    };
    await store.save(waiting);
    return waiting;
  }
  const bytes = new TextEncoder().encode(attempt.html).length;
  if (!attempt.html.trim() || ACTIVE_MARKUP.test(attempt.html) || bytes > MAX_SITE_BYTES) {
    const blocked = failed(
      base,
      'Der Inhalt ist leer, zu groß oder enthält ausführbares Markup. Die bisherige Version bleibt.',
      previous,
    );
    if (previous) await store.save(blocked);
    return blocked;
  }
  if (!attempt.hostReady) {
    const waiting: SiteRecord = {
      ...(previous ?? { ...base, versions: [], liveVersionId: null, pendingVersionId: null }),
      phase: 'action_required',
      reason: 'Die bestehende Zone hat noch kein Wildcard, kein Zertifikat für die zweite Ebene und keinen R2-Bucket. Es gibt keine öffentliche Adresse.',
      pendingVersionId: null,
    };
    await store.save(waiting);
    return waiting;
  }

  const id = `v${(previous?.versions.length ?? 0) + 1}`;
  const token = versionToken(id, attempt.html);
  if (!token) {
    const blocked = failed(base, 'Die Versionsmarke lässt sich nicht sicher setzen.', previous);
    if (previous) await store.save(blocked);
    return blocked;
  }
  const marker = markerFor(token);
  const body = `${attempt.html}\n${marker}`;
  const key = objectKey(attempt.actorTenantId, attempt.projectId, id);
  if (!key) {
    return failed(base, 'Der Objektschlüssel ist nicht zulässig.', previous);
  }
  const candidate: SiteRecord = {
    tenantId: attempt.actorTenantId,
    projectId: attempt.projectId,
    hostname,
    phase: 'verifying',
    reason: 'Erreichbarkeit wird geprüft.',
    versions: [...(previous?.versions ?? []), { id, body, marker, token }],
    liveVersionId: previous?.liveVersionId ?? null,
    pendingVersionId: id,
  };
  await bucket.put(key, body);
  await store.save(candidate);

  const seen = await readProbe(probe, hostname, marker);
  const delivered = seen.status === 200
    && headerValue(seen.headers, 'x-site-version') === token
    && headerValue(seen.headers, 'x-site-host') === hostname
    && headerValue(seen.headers, 'set-cookie') === ''
    && seen.body.endsWith(`\n${marker}`)
    && seen.body.split(marker).length === 2;
  if (!delivered) {
    const kept: SiteRecord = {
      ...candidate,
      phase: 'failed',
      reason: 'Die neue Version war nicht erreichbar. Sie wird nicht als live angezeigt.',
      liveVersionId: previous?.liveVersionId ?? null,
      pendingVersionId: null,
    };
    await store.save(kept);
    return kept;
  }

  const live: SiteRecord = {
    ...candidate,
    phase: 'live',
    reason: 'Die Adresse hat die neue Version ausgeliefert.',
    liveVersionId: id,
    pendingVersionId: null,
  };
  await store.save(live);
  return live;
}

export async function disableSite(
  store: SiteStore,
  probe: Probe,
  hostname: string,
  actorTenantId: string,
): Promise<SiteRecord | null> {
  const current = await store.get(hostname);
  if (!current) return null;
  if (current.tenantId !== actorTenantId) {
    return { ...current, phase: 'failed', reason: 'Ein fremder Mandant kann diese Seite nicht abschalten.' };
  }
  const hidden: SiteRecord = {
    ...current,
    phase: 'disabled',
    pendingVersionId: null,
    reason: 'Abschaltung wird geprüft.',
  };
  await store.save(hidden);
  const seen = await readProbe(probe, hostname, '');
  if (seen.status !== 404) {
    const back: SiteRecord = {
      ...current,
      phase: 'failed',
      pendingVersionId: null,
      reason: 'Die Adresse antwortet nach der Abschaltung noch. Sie gilt nicht als deaktiviert.',
    };
    await store.save(back);
    return back;
  }
  const done: SiteRecord = { ...hidden, reason: 'Die Adresse antwortet nicht mehr.' };
  await store.save(done);
  return done;
}

export async function rollbackSite(
  store: SiteStore,
  probe: Probe,
  hostname: string,
  actorTenantId: string,
): Promise<SiteRecord | null> {
  const current = await store.get(hostname);
  if (!current || current.tenantId !== actorTenantId) return current;
  const liveIndex = current.versions.findIndex((version) => version.id === current.liveVersionId);
  const target = liveIndex > 0 ? current.versions[liveIndex - 1] : null;
  if (!target) {
    const stuck: SiteRecord = {
      ...current,
      phase: 'failed',
      pendingVersionId: null,
      reason: 'Es gibt keine frühere live gegangene Version.',
    };
    await store.save(stuck);
    return stuck;
  }
  const checking: SiteRecord = {
    ...current,
    phase: 'verifying',
    pendingVersionId: target.id,
    reason: 'Die frühere Version wird geprüft.',
  };
  await store.save(checking);
  const seen = await readProbe(probe, hostname, target.marker);
  const delivered = seen.status === 200
    && headerValue(seen.headers, 'x-site-version') === target.token
    && headerValue(seen.headers, 'x-site-host') === hostname
    && headerValue(seen.headers, 'set-cookie') === ''
    && seen.body.endsWith(`\n${target.marker}`)
    && seen.body.split(target.marker).length === 2;
  if (!delivered) {
    const back: SiteRecord = {
      ...current,
      phase: 'failed',
      pendingVersionId: null,
      reason: 'Die frühere Version war nicht erreichbar und ist nicht live.',
    };
    await store.save(back);
    return back;
  }
  const restored: SiteRecord = {
    ...checking,
    phase: 'live',
    liveVersionId: target.id,
    pendingVersionId: null,
    reason: 'Die frühere Version ist wieder erreichbar.',
  };
  await store.save(restored);
  return restored;
}
