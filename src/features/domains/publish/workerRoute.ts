import { PLATFORM_HOSTS, RESERVED_LABELS, tenantForHostname } from '../platformHost';
import type { SiteRecord } from './engine';
import { customerHeaders, objectKey } from './exchange';
import { visibleBody } from './serve';

export interface ObjectBucket {
  put(key: string, body: string): Promise<void>;
  get(key: string): Promise<string | null>;
}

export function memoryBucket(): ObjectBucket & { objects: Map<string, string> } {
  const objects = new Map<string, string>();
  return {
    objects,
    async put(key, body) {
      objects.set(key, body);
    },
    async get(key) {
      return objects.get(key) ?? null;
    },
  };
}

/**
 * Dieselbe Entscheidung, die ein Worker treffen muss.
 * Das Cookie der Plattform wird ignoriert und nicht zurückgeschrieben.
 */
export async function routeCustomer(input: {
  host: string;
  baseDomain: string;
  record: SiteRecord | null;
  bucket: ObjectBucket;
  cookieHeader: string | null;
}): Promise<{ status: number; body: string; headers: Record<string, string> }> {
  void input.cookieHeader;
  const host = input.host.trim().toLowerCase();
  const empty = { 'cache-control': 'private, no-store', vary: 'host' };
  if (PLATFORM_HOSTS.has(host)) {
    return { status: 404, body: 'not found', headers: empty };
  }
  const label = host.endsWith(`.${input.baseDomain}`)
    ? host.slice(0, -(input.baseDomain.length + 1))
    : '';
  if (!label || label.includes('.') || RESERVED_LABELS.has(label)) {
    return { status: 404, body: 'not found', headers: empty };
  }
  const owner = tenantForHostname(host, new Map(input.record ? [[host, input.record.tenantId]] : []), input.baseDomain);
  if (!owner || !input.record || input.record.tenantId !== owner || input.record.hostname !== host) {
    return { status: 404, body: 'not found', headers: empty };
  }
  const body = visibleBody(input.record);
  const version = input.record.phase === 'verifying'
    ? input.record.versions.find((item) => item.id === input.record?.pendingVersionId)
    : input.record.versions.find((item) => item.id === input.record?.liveVersionId);
  if (!body || !version) return { status: 404, body: 'not found', headers: empty };
  const key = objectKey(input.record.tenantId, input.record.projectId, version.id);
  const stored = key ? await input.bucket.get(key) : null;
  if (stored !== body) return { status: 404, body: 'not found', headers: empty };
  return { status: 200, body: stored, headers: customerHeaders(host, version.token) };
}
