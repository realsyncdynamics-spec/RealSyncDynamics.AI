/**
 * SSRF-Schranke für `siteos/discover` (Website-Leser des KI-Sekretariats).
 *
 * Vorher prüfte der Handler nur den Hostnamen der Eingabe und jeder
 * Weiterleitung (`isBlockedHostname`). Ein Name, der auf eine interne Adresse
 * auflöst (`127.0.0.1.nip.io`, eigener A-Eintrag auf 169.254.169.254), wurde
 * abgerufen. Dazu fehlten `.local`, `.internal`, IPv4-in-IPv6-Formen und
 * Nicht-Standard-Ports; `startsWith('fc')` sperrte dafür echte Domains wie
 * `fcbayern.de`. Jetzt läuft der Abruf über `fetchGuarded`, dieselbe Schranke
 * wie bei gdpr-audit und cookie-scan.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  fetchGuarded,
  TargetRefusedError,
  type ResolveLike,
} from '../../supabase/functions/_shared/public-scan/observe';
import { validateScanTarget } from '../../supabase/functions/_shared/public-scan/target';

const code = readFileSync('supabase/functions/siteos/handlers/discover.ts', 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:])\/\/.*$/gm, '$1');

describe('siteos/discover nutzt die gemeinsame SSRF-Schranke (Quelltext)', () => {
  it('ruft nur über fetchGuarded ab, ohne eigenen fetch und ohne eigene Hostnamen-Liste', () => {
    expect(code).toContain("from '../../_shared/public-scan/observe.ts'");
    expect(code).toMatch(/await fetchGuarded\(/);
    expect(code).not.toMatch(/\bfetch\(/);
    expect(code).not.toMatch(/redirect:\s*'(manual|follow)'/);
    expect(code).not.toContain('isBlockedHostname');
  });

  it('prüft die Eingabe mit validateScanTarget vor Anmeldung und Abruf', () => {
    const pruefung = code.indexOf('validateScanTarget(rawUrl)');
    expect(pruefung).toBeGreaterThan(-1);
    expect(pruefung).toBeLessThan(code.indexOf('auth.getUser()'));
    expect(pruefung).toBeLessThan(code.indexOf('await discover('));
  });

  it('meldet eine abgelehnte Adresse oder Weiterleitung als 400, nicht als 502', () => {
    expect(code).toMatch(/instanceof TargetRefusedError[\s\S]{0,40}jsonError\(400, 'TARGET_REFUSED'/);
  });
});

describe('Verhalten der Schranke für die Fälle des Website-Lesers', () => {
  const ohneAbruf = () => {
    const besucht: string[] = [];
    const fetchImpl = async (input: string) => { besucht.push(input); return new Response('<html></html>'); };
    return { besucht, fetchImpl };
  };
  const loestAuf = (adressen: Record<string, string[]>): ResolveLike =>
    async (host) => adressen[host] ?? ['93.184.215.14'];

  it.each([
    ['127.0.0.1.nip.io', ['127.0.0.1']],
    ['metadaten.angreifer.example', ['169.254.169.254']],
    ['intern.angreifer.example', ['10.0.0.5']],
    ['v6.angreifer.example', ['::ffff:127.0.0.1']],
    ['nat64.angreifer.example', ['64:ff9b::a9fe:a9fe']],
    ['gemischt.angreifer.example', ['93.184.215.14', '192.168.1.1']],
  ])('lehnt %s ab, weil er auf %j auflöst, ohne abzurufen', async (host, adressen) => {
    const { besucht, fetchImpl } = ohneAbruf();
    await expect(
      fetchGuarded(`https://${host}/`, { timeoutMs: 1000, fetchImpl, resolveImpl: loestAuf({ [host]: adressen }) }),
    ).rejects.toBeInstanceOf(TargetRefusedError);
    expect(besucht).toEqual([]);
  });

  it('lehnt eine Weiterleitung auf einen Namen mit interner Adresse ab', async () => {
    const besucht: string[] = [];
    const fetchImpl = async (input: string) => {
      besucht.push(input);
      return new Response(null, { status: 302, headers: { location: 'https://intern.angreifer.example/admin' } });
    };
    await expect(
      fetchGuarded('https://betrieb.example/', {
        timeoutMs: 1000, fetchImpl, resolveImpl: loestAuf({ 'intern.angreifer.example': ['10.0.0.5'] }),
      }),
    ).rejects.toBeInstanceOf(TargetRefusedError);
    expect(besucht).toEqual(['https://betrieb.example/']);
  });

  it('liest eine öffentliche Seite und nennt die tatsächlich gelesene Adresse', async () => {
    const fetchImpl = async (input: string) => input === 'http://betrieb.example/'
      ? new Response(null, { status: 301, headers: { location: 'https://www.betrieb.example/' } })
      : new Response('<title>Betrieb</title>', { status: 200, headers: { 'content-type': 'text/html' } });
    const response = await fetchGuarded('http://betrieb.example/', { timeoutMs: 1000, fetchImpl, resolveImpl: loestAuf({}) });
    expect(response.status).toBe(200);
    expect(response.url).toBe('https://www.betrieb.example/');
  });

  it.each(['http://localhost/', 'http://drucker.local/', 'http://metadata.google.internal/', 'https://betrieb.example:8443/', 'http://[::1]/'])(
    'Eingangsprüfung lehnt %s ab',
    (url) => { expect(validateScanTarget(url).ok).toBe(false); },
  );

  it('Gegenprobe: Domains, die mit fc/fd beginnen, sind erlaubt (alter Fehltreffer)', () => {
    expect(validateScanTarget('https://fcbayern.de/').ok).toBe(true);
    expect(validateScanTarget('https://fdp.de/').ok).toBe(true);
  });
});
