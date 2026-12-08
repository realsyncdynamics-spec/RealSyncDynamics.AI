/**
 * hostReady kommt nur aus beobachtetem DNS, Worker, TLS und R2.
 * Eine eigene Subdomain-Zone gilt nicht als bereit: das ist Enterprise.
 */

import { PLATFORM_SITE_SUFFIX } from '../platformHost';

export interface HostingObservation {
  baseDomain: string;
  childZone: boolean;
  dnsWildcardName: string | null;
  dnsProxied: boolean;
  workerRoute: string | null;
  tlsNames: readonly string[];
  tlsIssued: boolean;
  r2Bucket: string | null;
}

export function expectedWorkerRoute(baseDomain: string): string {
  return `*.${baseDomain.trim().toLowerCase().replace(/\.$/, '')}/*`;
}

export function evaluateHostReady(observation: HostingObservation): { ready: boolean; reason: string } {
  const base = observation.baseDomain.trim().toLowerCase().replace(/\.$/, '');
  if (!base || observation.childZone) {
    return { ready: false, reason: 'Eine eigene Subdomain-Zone wird nicht verwendet.' };
  }
  const wildcard = base === PLATFORM_SITE_SUFFIX ? '*.sites' : `*.${base.split('.')[0]}`;
  if (observation.dnsWildcardName !== wildcard || !observation.dnsProxied) {
    return { ready: false, reason: 'Der proxied Wildcard in der bestehenden Zone fehlt.' };
  }
  if (observation.workerRoute !== expectedWorkerRoute(base)) {
    return { ready: false, reason: 'Die Worker-Route darf nur die Hosting-Basis treffen, nicht die Plattform.' };
  }
  const needed = `*.${base}`;
  if (!observation.tlsIssued || !observation.tlsNames.includes(needed)) {
    return { ready: false, reason: 'Das Zertifikat für die zweite Ebene ist nicht ausgestellt.' };
  }
  if (!observation.r2Bucket) {
    return { ready: false, reason: 'Der private R2-Bucket fehlt.' };
  }
  return { ready: true, reason: 'DNS, Worker, TLS und R2 sind beobachtet.' };
}

export const STAGING_OBSERVATION: HostingObservation = {
  baseDomain: 'sites.staging.invalid',
  childZone: false,
  dnsWildcardName: null,
  dnsProxied: false,
  workerRoute: null,
  tlsNames: [],
  tlsIssued: false,
  r2Bucket: null,
};
