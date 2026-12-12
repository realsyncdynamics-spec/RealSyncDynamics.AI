import { describe, expect, test } from 'vitest';
import {
  assessScanCoverage,
  isUnassessableAudit,
  visibleTextLength,
} from '../../supabase/functions/_shared/scan-coverage';

/**
 * Schützt den gdpr-audit-Scanner vor trügerischer Entwarnung bei rein
 * client-gerenderten Seiten: Eine SPA-Shell liefert statisch kaum Inhalt,
 * Tracker/Consent/Pflicht-Links werden erst per JS nachgeladen. Statt
 * selbstbewusst einen Score zu präsentieren, soll die Engine 'limited'
 * melden. Prerendered/SSG-Seiten (echter Inhalt) bleiben 'full'.
 */

const BUNDLE = '<script type="module" crossorigin src="/assets/index-abc.js"></script>';

describe('assessScanCoverage — failed', () => {
  test('Fetch-Fehler → failed', () => {
    expect(assessScanCoverage('', null, 'timeout').coverage).toBe('failed');
  });
  test('kein Status → failed', () => {
    expect(assessScanCoverage('<html></html>', null, null).coverage).toBe('failed');
  });
});

describe('assessScanCoverage — limited', () => {
  test('Vite/CRA-Shell ohne Inhalt → limited (client_rendered_shell)', () => {
    const html = `<!DOCTYPE html><html lang="de"><head><title>App</title></head><body><div id="root"></div>${BUNDLE}</body></html>`;
    const a = assessScanCoverage(html, 200, null);
    expect(a.coverage).toBe('limited');
    expect(a.reason).toBe('client_rendered_shell');
    expect(a.notice).toMatch(/client-seitig/i);
  });

  test('Shell mit noscript-„enable JavaScript" → limited', () => {
    const html = `<html><body><noscript>You need to enable JavaScript to run this app.</noscript><div id="root"></div></body></html>`;
    expect(assessScanCoverage(html, 200, null).coverage).toBe('limited');
  });

  test('HTTP-Fehlerseite → limited (http_*)', () => {
    const html = `<html><body><h1>403 Forbidden</h1></body></html>`;
    const a = assessScanCoverage(html, 403, null);
    expect(a.coverage).toBe('limited');
    expect(a.reason).toBe('http_403');
  });
});

describe('assessScanCoverage — full (keine False-Positives)', () => {
  test('prerendered SPA mit echtem Inhalt + Navigation → full', () => {
    // Realistischer Auszug: Root-Mount + Module-Bundle, aber viel sichtbarer
    // Text und >5 Links (wie realsyncdynamicsai.de, ~4900 Zeichen / 36 Links).
    const nav = Array.from({ length: 8 }, (_, i) => `<a href="/seite-${i}">Navigationspunkt ${i}</a>`).join('');
    const prose = 'Governance Operating System für DSGVO, AI Act und Continuous Compliance. '.repeat(12);
    const html = `<!DOCTYPE html><html lang="de"><head><title>RSD</title></head><body><div id="root"><header>${nav}</header><main><h1>Compliance-Plattform</h1><p>${prose}</p></main></div>${BUNDLE}</body></html>`;
    expect(assessScanCoverage(html, 200, null).coverage).toBe('full');
  });

  test('klassische server-gerenderte Seite ohne Root-Mount → full', () => {
    const html = `<html><body><h1>Kanzlei Müller</h1><p>${'Wir beraten Sie umfassend. '.repeat(40)}</p><a href="/datenschutz">Datenschutz</a></body></html>`;
    expect(assessScanCoverage(html, 200, null).coverage).toBe('full');
  });
});

describe('visibleTextLength', () => {
  test('ignoriert script/style/head', () => {
    const html = `<head><title>x</title></head><body><script>var a=${'x'.repeat(999)}</script><p>Hallo Welt</p></body>`;
    expect(visibleTextLength(html)).toBeLessThan(20);
  });
});

// Spiegelt MIN_VISIBLE_TEXT aus scan-coverage.ts. Nicht exportiert; waere es
// das, stuende hier ein Import statt einer Zahl.
const MIN_VISIBLE_TEXT_FOR_TEST = 500;

describe('Skript-Inhalt zaehlt nicht als sichtbarer Text', () => {
  // `</script >` ist ein GUELTIGES End-Tag — HTML erlaubt Leerraum vor dem
  // `>`. Der fruehere Ausdruck `<script[\s\S]*?<\/script>` verfehlte es, und
  // der Bundle-Inhalt zaehlte zur sichtbaren Textlaenge.
  //
  // Diese Laenge entscheidet ueber `coverage`. Eine JS-Shell rutschte damit
  // von 'limited' auf 'full': Der Bericht behauptet, die Seite vollstaendig
  // gesehen zu haben, obwohl er nur das Geruest hatte — und verschweigt
  // genau den Vorbehalt, fuer den `coverage` existiert.
  const bundle = 'var a=1;/* '.repeat(60) + 'x'.repeat(200);
  const shell = (close: string) => `<html><head><title>x</title></head><body>
    <div id="root"></div>
    <script type="module" src="/a.js">${bundle}</script${close}>
  </body></html>`;

  test('zaehlt Bundle-Inhalt nicht mit, auch bei "</script >"', () => {
    // Gemessen vor dem Fix: 860 Zeichen statt 0.
    expect(visibleTextLength(shell(' '))).toBe(visibleTextLength(shell('')));
    expect(visibleTextLength(shell(' '))).toBeLessThan(MIN_VISIBLE_TEXT_FOR_TEST);
  });

  test('meldet eine JS-Shell weiterhin als limited — mit und ohne Leerraum', () => {
    for (const close of ['', ' ', '\t']) {
      const result = assessScanCoverage(shell(close), 200, null);
      expect(result.coverage, `Schreibweise "</script${close}>"`).toBe('limited');
      expect(result.reason).toBe('client_rendered_shell');
    }
  });

  test('zaehlt echten Inhalt weiterhin voll', () => {
    const echt = `<html><body><p>${'Sichtbarer Fliesstext. '.repeat(40)}</p></body></html>`;
    expect(visibleTextLength(echt)).toBeGreaterThan(MIN_VISIBLE_TEXT_FOR_TEST);
  });

  test('entfernt auch head, style und noscript mit Leerraum im End-Tag', () => {
    const html = '<head><title>geheim</title></head >'
      + '<style>.a{content:"geheim"}</style >'
      + '<noscript>geheim</noscript >'
      + '<p>Sichtbar</p>';
    const text = visibleTextLength(html);
    // „Sichtbar" allein ist 8 Zeichen; alles Uebrige darf nicht mitzaehlen.
    expect(text).toBeLessThan(20);
  });
});

describe('isUnassessableAudit — gespeicherte Audits ohne belastbaren Score', () => {
  test('explizite Abruffehler und eingeschränkte Coverage gewinnen vor sonstigen Metadaten', () => {
    for (const diagnostic of [
      { fetched: false }, { fetched_status: null }, { fetch_error: 'timeout' },
      { coverage: 'failed' }, { coverage: 'limited' },
    ]) expect(isUnassessableAudit({ issues: [], ...diagnostic })).toBe(true);
  });
  test('fetch_failed (nicht existierende Domain, Score 88) → nicht auswertbar', () => {
    expect(isUnassessableAudit({ issues: [{ id: 'fetch_failed' }], fetched_status: null })).toBe(true);
  });
  test('nur JS-Grundgerüst → nicht auswertbar', () => {
    expect(isUnassessableAudit({ issues: [{ id: 'scan_coverage_limited' }], fetched_status: 200 })).toBe(true);
  });
  test('HTTP-Fehlerseite → nicht auswertbar', () => {
    expect(isUnassessableAudit({ issues: [], fetched_status: 404 })).toBe(true);
  });
  test('normaler Scan mit Befunden → auswertbar', () => {
    expect(isUnassessableAudit({ issues: [{ id: 'no_https' }, null], fetched_status: 200 })).toBe(false);
    expect(isUnassessableAudit({})).toBe(false);
  });
});
