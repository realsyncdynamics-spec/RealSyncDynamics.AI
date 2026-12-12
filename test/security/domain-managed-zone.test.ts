/**
 * Eine Fremddomain darf nicht als verwaltete Subdomain durchgehen — und
 * kein oeffentlicher DNS-Lookup darf eine Domain aktivieren.
 *
 * ## Der Befund (2026-09-20)
 *
 * `website-domain-manager` entschied mit
 *
 * ```ts
 * domain.endsWith('realsyncdynamicsai.de')
 * ```
 *
 * ob eine Domain zu unserer Zone gehoert — ohne fuehrenden Punkt. Damit
 * galten auch `xrealsyncdynamicsai.de` oder `meine-realsyncdynamicsai.de` als
 * verwaltet, bestanden einen reinen DNS-Aufloese-Check und konnten
 * `cloudflare_status: 'active'` erhalten.
 *
 * ## Stand P1-03 (2026-12-07)
 *
 * Die Function wurde auf die Cloudflare Pages Custom Domains API umgestellt
 * (handler.ts / domains.ts). Die Zusicherungen bleiben, jetzt am Verhalten
 * geprueft (domains.ts ist Deno-frei):
 *   * Zonenpruefung mit Punkt-Grenze, kleingeschrieben.
 *   * Eigene Zone wird als Kundendomain abgelehnt (kein Kapern eigener
 *     Subdomains ueber ein Kunden-Pages-Projekt).
 *   * Es gibt keinen DNS-Lookup mehr, der einen Status setzt; „active“ kommt
 *     ausschliesslich aus der Cloudflare-Antwort.
 *   * Eine Schreibweise fuer alle DB-Zugriffe (`website_domains.domain` ist
 *     case-sensitiv UNIQUE, DNS nicht).
 */

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  isManagedDomain,
  mapCloudflareDomain,
  MANAGED_ZONE,
  normalizeDomain,
  validateCustomDomain,
} from '../../supabase/functions/website-domain-manager/domains';

const ROOT = resolve(__dirname, '../..');
const DIR = resolve(ROOT, 'supabase/functions/website-domain-manager');
const code = ['index.ts', 'handler.ts', 'domains.ts', 'cloudflare-domains.ts', 'repo.ts']
  .map((f) => readFileSync(resolve(DIR, f), 'utf8'))
  .join('\n')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:])\/\/.*$/gm, '$1');

describe('website-domain-manager: die Zonenpruefung hat eine Punkt-Grenze', () => {
  it('prueft nicht ohne fuehrenden Punkt', () => {
    expect(code).not.toMatch(/endsWith\(\s*['"`]realsyncdynamicsai\.de['"`]\s*\)/);
  });

  it('fuehrt die Zone an genau einer Stelle', () => {
    expect(MANAGED_ZONE).toBe('realsyncdynamicsai.de');
    const treffer = code.match(/MANAGED_ZONE\s*=\s*'realsyncdynamicsai\.de'/g) ?? [];
    expect(treffer.length).toBe(1);
  });

  it('Gleichheit ODER Punkt plus Zone, unabhaengig von Gross-/Kleinschreibung', () => {
    expect(isManagedDomain('realsyncdynamicsai.de')).toBe(true);
    expect(isManagedDomain('app.realsyncdynamicsai.de')).toBe(true);
    expect(isManagedDomain(' APP.REALSYNCDYNAMICSAI.DE ')).toBe(true);
    expect(isManagedDomain('xrealsyncdynamicsai.de')).toBe(false);
    expect(isManagedDomain('meine-realsyncdynamicsai.de')).toBe(false);
    expect(isManagedDomain('realsyncdynamicsai.de.evil.example')).toBe(false);
  });
});

describe('website-domain-manager: eigene Zone ist keine Kundendomain', () => {
  it('lehnt die eigene Zone und ihre Subdomains ab', () => {
    for (const d of ['realsyncdynamicsai.de', 'www.realsyncdynamicsai.de', 'APP.realsyncdynamicsai.de']) {
      const r = validateCustomDomain(d);
      expect(r.ok, d).toBe(false);
      if (!r.ok) expect(r.code).toBe('MANAGED_ZONE_NOT_ALLOWED');
    }
  });

  it('Fremddomains mit unserem Namen als Suffix bleiben gewoehnliche Kundendomains', () => {
    expect(validateCustomDomain('meine-realsyncdynamicsai.de').ok).toBe(true);
  });
});

describe('website-domain-manager: kein DNS-Lookup setzt einen Status', () => {
  it('es gibt keinen oeffentlichen DNS-Check mehr', () => {
    expect(code).not.toContain('dns.google');
    expect(code).not.toContain('checkDNSPropagation');
  });

  it('active nur aus der Cloudflare-Antwort', () => {
    expect(mapCloudflareDomain({ status: 'pending' }).cloudflare_status).not.toBe('active');
    expect(mapCloudflareDomain({}).cloudflare_status).not.toBe('active');
    expect(mapCloudflareDomain({ status: 'active' }).cloudflare_status).toBe('active');
  });

  it('die Autorisierung steht vor jeder Domain-Aktion', () => {
    const handler = readFileSync(resolve(DIR, 'handler.ts'), 'utf8');
    const auth = handler.indexOf('await deps.authenticate(req)');
    const role = handler.indexOf('DOMAIN_ADMIN_ROLES.has(role)');
    const dispatch = handler.indexOf('switch (action)');
    expect(auth).toBeGreaterThan(-1);
    expect(role).toBeGreaterThan(auth);
    expect(dispatch).toBeGreaterThan(role);
  });
});

describe('website-domain-manager: eine Schreibweise fuer alle DB-Zugriffe', () => {
  it('normalisiert kleingeschrieben und ohne FQDN-Punkt', () => {
    expect(normalizeDomain('  WWW.Kunde.DE. ')).toBe('www.kunde.de');
    expect(normalizeDomain(undefined)).toBe('');
    expect(normalizeDomain(42)).toBe('');
  });

  it('keine Aktion bekommt die Rohschreibweise aus dem Body', () => {
    expect(code).not.toMatch(/findDomain\(\s*body\./);
    expect(code).not.toMatch(/domain:\s*body\.domain/);
  });
});
