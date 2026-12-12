/**
 * P1-03: Anzeige-Status im DomainManager — nie „verifiziert“ ohne
 * serverseitigen Nachweis (cloudflare_status=active UND dns_validated_at).
 */
import { describe, expect, it } from 'vitest';
import { domainStatusLabel } from '../../../src/features/website-operations/domainStatus';

describe('domainStatusLabel', () => {
  it('verifiziert nur mit active UND dns_validated_at', () => {
    expect(domainStatusLabel({ cloudflare_status: 'active', ssl_status: 'active', dns_validated_at: '2026-12-07T12:00:00Z' }))
      .toEqual({ label: 'Verifiziert · SSL aktiv', tone: 'active' });
    expect(domainStatusLabel({ cloudflare_status: 'active', ssl_status: 'pending_validation', dns_validated_at: '2026-12-07T12:00:00Z' }).label)
      .toBe('Verifiziert · SSL ausstehend');
    expect(domainStatusLabel({ cloudflare_status: 'active', ssl_status: 'active', dns_validated_at: null }).label).toBe('Ausstehend');
    expect(domainStatusLabel({ cloudflare_status: 'active', ssl_status: 'active' }).label).toBe('Ausstehend');
  });

  it('Fehler vor allem anderen; Unbekanntes bleibt ausstehend', () => {
    expect(domainStatusLabel({ cloudflare_status: 'failed', ssl_status: 'active', dns_validated_at: 'x' }).tone).toBe('failed');
    expect(domainStatusLabel({ cloudflare_status: 'validating', ssl_status: 'failed' }).tone).toBe('failed');
    expect(domainStatusLabel({ cloudflare_status: 'validating', ssl_status: 'pending' }).tone).toBe('pending');
    expect(domainStatusLabel({ cloudflare_status: null, ssl_status: null }).tone).toBe('pending');
  });
});
