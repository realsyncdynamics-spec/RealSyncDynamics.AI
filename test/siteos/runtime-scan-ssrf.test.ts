/**
 * SSRF-Schranke für `siteos/runtime-scan`.
 *
 * Vorher rief der Handler mit `redirect: 'follow'` ab und prüfte nur die
 * Eingabe (`validateTargetUrl`, ohne DNS). Eine öffentliche Seite mit
 * `302 → http://169.254.169.254/…` lenkte den Scan auf den
 * Metadaten-Endpunkt; Namen mit interner Adresse (`127.0.0.1.nip.io`),
 * IPv4 in IPv6-Form, Carrier-Grade-NAT, Multicast und Zugangsdaten in der URL
 * gingen durch. Jetzt: Eingang über `validateScanTarget`, Abruf über
 * `fetchGuarded`, wie gdpr-audit, cookie-scan und siteos/discover.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  fetchGuarded,
  TargetRefusedError,
  type ResolveLike,
} from '../../supabase/functions/_shared/public-scan/observe';
import { validateScanTarget } from '../../supabase/functions/_shared/public-scan/target';

const code = readFileSync('supabase/functions/siteos/handlers/runtime-scan.ts', 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:])\/\/.*$/gm, '$1');

describe('siteos/runtime-scan nutzt die gemeinsame SSRF-Schranke (Quelltext)', () => {
  it('ruft nur über fetchGuarded ab, ohne automatisches Folgen und ohne eigene Prüfliste', () => {
    expect(code).toContain("from '../../_shared/public-scan/observe.ts'");
    expect(code).toMatch(/await fetchGuarded\(/);
    expect(code).not.toMatch(/\bfetch\(/);
    expect(code).not.toMatch(/redirect:\s*'(follow|manual)'/);
    expect(code).not.toContain('validateTargetUrl');
    expect(code).not.toContain('function isPrivateAddressLiteral');
  });

  it('prüft die Eingabe mit validateScanTarget vor Anmeldung und Abruf', () => {
    const pruefung = code.indexOf('validateScanTarget(rawUrl)');
    expect(pruefung).toBeGreaterThan(-1);
    expect(pruefung).toBeLessThan(code.indexOf('auth.getUser()'));
    expect(pruefung).toBeLessThan(code.indexOf('await observe('));
  });

  it('meldet ein abgelehntes Ziel als 400 TARGET_REFUSED und protokolliert den Scan weiter', () => {
    const fang = code.indexOf('instanceof TargetRefusedError');
    expect(fang).toBeGreaterThan(code.indexOf("status: 'failed'"));
    expect(code).toMatch(/instanceof TargetRefusedError[\s\S]{0,40}jsonError\(400, 'TARGET_REFUSED'/);
  });

  it('wertet die tatsächlich gelesene Adresse aus, nicht die Eingabe', () => {
    expect(code).toMatch(/const finalUrl = response\.url \|\| url\.toString\(\)/);
    expect(code).toMatch(/url: finalUrl/);
  });
});

describe('Eingangsprüfung: nichts aus der alten Liste geht verloren, Lücken sind zu', () => {
  it.each([
    // vorher schon gesperrt
    'ftp://firma.de/', 'https://firma.de:8443/', 'http://localhost/', 'http://a.localhost/',
    'http://metadata.google.internal/', 'http://drucker.local/', 'http://10.0.0.1/', 'http://127.0.0.1/',
    'http://0.0.0.0/', 'http://172.16.0.1/', 'http://192.168.1.1/', 'http://169.254.169.254/',
    'http://[::1]/', 'http://[fd00::1]/', 'http://[fe80::1]/',
    // vorher durchgelassen
    'http://[::ffff:a9fe:a9fe]/', 'http://[::ffff:127.0.0.1]/', 'http://100.64.0.1/', 'http://224.0.0.1/',
    'https://user:pw@firma.de/', 'http://router.home.arpa/',
  ])('lehnt %s ab', (url) => {
    expect(validateScanTarget(url).ok).toBe(false);
  });

  it('Gegenprobe: öffentliche Domains bleiben erlaubt', () => {
    expect(validateScanTarget('https://firma.de/').ok).toBe(true);
    expect(validateScanTarget('https://fcbayern.de/').ok).toBe(true);
  });
});

describe('Abruf: die Lücke von redirect: follow ist geschlossen', () => {
  const oeffentlich: ResolveLike = async (host) => (host === 'intern.angreifer.example' ? ['10.0.0.5'] : ['93.184.215.14']);

  it.each(['http://169.254.169.254/latest/meta-data/', 'https://intern.angreifer.example/admin'])(
    'folgt keiner Weiterleitung nach %s',
    async (ziel) => {
      const besucht: string[] = [];
      const fetchImpl = async (input: string) => {
        besucht.push(input);
        return new Response(null, { status: 302, headers: { location: ziel } });
      };
      await expect(
        fetchGuarded('https://kunde.example/', { timeoutMs: 1000, fetchImpl, resolveImpl: oeffentlich }),
      ).rejects.toBeInstanceOf(TargetRefusedError);
      expect(besucht).toEqual(['https://kunde.example/']);
    },
  );

  it('ruft einen Namen mit interner Adresse gar nicht erst ab', async () => {
    const besucht: string[] = [];
    await expect(
      fetchGuarded('https://intern.angreifer.example/', {
        timeoutMs: 1000, fetchImpl: async (input) => { besucht.push(input); return new Response('x'); }, resolveImpl: oeffentlich,
      }),
    ).rejects.toBeInstanceOf(TargetRefusedError);
    expect(besucht).toEqual([]);
  });
});
