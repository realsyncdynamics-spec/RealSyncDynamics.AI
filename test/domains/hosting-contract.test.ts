import { describe, expect, it } from 'vitest';
import { registrationFromWebsiteReachability } from '../../src/features/domains/checks';
import { platformHostname, tenantForHostname } from '../../src/features/domains/platformHost';
import { unconfiguredDomainProvider } from '../../src/features/domains/provider';

describe('domain checks stay separate', () => {
  it('does not treat a live website as a free domain', async () => {
    expect(registrationFromWebsiteReachability({ httpStatus: 200, reachable: true })).toEqual({
      registrable: null,
      source: 'not_a_registrar',
      reason: 'Ob eine Adresse antwortet, sagt nicht, ob der Name frei registrierbar ist.',
    });
    expect(registrationFromWebsiteReachability({ httpStatus: null, reachable: false }).registrable).toBeNull();
  });

  it('returns no quote while no registrar is connected', async () => {
    const answer = await unconfiguredDomainProvider.checkAvailability('mein-unternehmen', 'de');
    expect(answer.status).toBe('not_configured');
    expect(JSON.stringify(answer)).not.toContain('"registrable":true');
  });

  it('does not assign an unknown hostname to a tenant', () => {
    expect(platformHostname('Mein Projekt')).toBeNull();
    expect(platformHostname('www')).toBeNull();
    expect(platformHostname('api')).toBeNull();
    expect(platformHostname('atelier-nord')).toBe('atelier-nord.sites.realsyncdynamicsai.de');
    const routes = new Map([['atelier-nord.sites.realsyncdynamicsai.de', 'tenant-a']]);
    expect(tenantForHostname('fremd.sites.realsyncdynamicsai.de', routes)).toBeNull();
    expect(tenantForHostname('atelier-nord.sites.realsyncdynamicsai.de', routes)).toBe('tenant-a');
    expect(tenantForHostname('realsyncdynamicsai.de', routes)).toBeNull();
  });
});
