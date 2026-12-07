// Entscheidung D3=C (PR #2523, 05.12.2026): website-operations-agent bleibt im
// Nutzerpfad bei USER_MAX_TOKENS_CAP (2048). Geprüft wird der Prompt-/
// Antwortvertrag in supabase/functions/website-operations-agent/prompt.ts:
//   1. Budget-Vertrag: eine gültige Beispielantwort an allen Obergrenzen passt
//      geschätzt (konservativ, 3 Zeichen/Token) unter das Ausgabe-Budget.
//   2. Prompt nennt die Obergrenzen und verlangt kein doppeltes CSS/keinen
//      wiederholten KI-Hinweis mehr.
//   3. Parser: gültig → Website; abgeschnitten/ungültig/ohne html → null
//      (Aufrufer: 502 AI_OUTPUT_INCOMPLETE).

import { describe, it, expect } from 'vitest';
import { USER_MAX_TOKENS_CAP } from '../../supabase/functions/_shared/aiGateway/access.ts';
import {
  AI_DISCLOSURE_TEXT,
  buildWebsitePrompt,
  estimateTokens,
  extractCss,
  MAX_HTML_CHARS,
  MAX_SECTIONS,
  MAX_SEO_DESCRIPTION_CHARS,
  MAX_SEO_KEYWORDS,
  MAX_SEO_TITLE_CHARS,
  OUTPUT_TOKEN_BUDGET,
  parseGeneratedWebsite,
} from '../../supabase/functions/website-operations-agent/prompt.ts';

const CSS =
  '*{box-sizing:border-box}body{margin:0;font-family:system-ui,sans-serif;color:#111;line-height:1.5}'
  + 'header,section,footer{padding:1.5rem}h1{font-size:1.8rem}h2{font-size:1.3rem}'
  + '.cta{display:inline-block;padding:.6rem 1rem;background:#0b3d91;color:#fff;text-decoration:none}'
  + 'ul{padding-left:1.2rem}#cookie{position:fixed;bottom:0;left:0;right:0;background:#222;color:#fff;padding:.8rem}'
  + '@media(min-width:768px){section{max-width:960px;margin:0 auto}}';

/** Gültige Beispielantwort an allen Obergrenzen des Vertrags. */
function maxSizedResponse(): string {
  const head =
    "<!doctype html><html lang='de'><head><meta charset='utf-8'>"
    + "<meta name='viewport' content='width=device-width,initial-scale=1'>"
    + '<title>Malerbetrieb Muster – Malerarbeiten in Neuhaus</title>'
    + "<meta name='description' content='Innen- und Außenanstrich, Fassaden und Tapezierarbeiten.'>"
    + "<meta property='og:title' content='Malerbetrieb Muster'>"
    + "<meta property='og:description' content='Innen- und Außenanstrich, Fassaden und Tapezierarbeiten.'>"
    // JSON-LD braucht doppelte Anführungszeichen → im JSON-String escaped (zählt mit).
    + '<script type=\'application/ld+json\'>{"@context":"https://schema.org","@type":"LocalBusiness","name":"Malerbetrieb Muster"}</script>'
    + `<style>${CSS}</style></head><body>`;
  const sections = [
    "<header id='hero'><h1>Malerbetrieb Muster</h1><p>Sauber, pünktlich, fair. Ihr Malerbetrieb in der Region.</p><a class='cta' href='#contact'>Anfrage senden</a></header>",
    "<section id='services'><h2>Leistungen</h2><ul><li>Innenanstrich</li><li>Fassade</li><li>Tapezieren</li><li>Lackierarbeiten</li></ul></section>",
    "<section id='about'><h2>Über uns</h2><p>Meisterbetrieb mit eigenem Team. Wir beraten vor Ort und arbeiten staubarm.</p></section>",
    "<section id='contact'><h2>Kontakt</h2><form><label for='n'>Name</label><input id='n' name='n'><label for='m'>Nachricht</label><textarea id='m' name='m'></textarea><button>Senden</button></form></section>",
  ];
  const tail =
    `<footer id='footer'><a href='/datenschutz'>Datenschutz</a> <a href='/impressum'>Impressum</a><p>${AI_DISCLOSURE_TEXT}</p></footer>`
    + "<div id='cookie'>Wir nutzen nur technisch notwendige Cookies. <button onclick=\"this.parentNode.remove()\">OK</button></div>"
    + '</body></html>';
  let html = head + sections.join('') + tail;
  // Auf genau MAX_HTML_CHARS auffüllen (längster zulässiger Fließtext).
  const filler = ' Wir arbeiten termintreu und hinterlassen jede Baustelle besenrein.';
  const insertAt = html.indexOf('</p></section>');
  let pad = '';
  while (html.length + pad.length < MAX_HTML_CHARS) pad += filler;
  pad = pad.slice(0, MAX_HTML_CHARS - html.length);
  html = html.slice(0, insertAt) + pad + html.slice(insertAt);
  expect(html.length).toBe(MAX_HTML_CHARS);

  return JSON.stringify({
    html,
    sections: ['hero', 'services', 'about', 'contact', 'footer'].slice(0, MAX_SECTIONS),
    seo: {
      title: 'M'.repeat(MAX_SEO_TITLE_CHARS),
      description: 'D'.repeat(MAX_SEO_DESCRIPTION_CHARS),
      keywords: Array.from({ length: MAX_SEO_KEYWORDS }, (_, i) => `malerarbeiten-${i}`),
    },
  });
}

describe('D3=C — Budget-Vertrag des Ausgabeformats', () => {
  it('Budget entspricht dem Nutzerpfad-Cap (2048), keine Erhöhung', () => {
    expect(OUTPUT_TOKEN_BUDGET).toBe(USER_MAX_TOKENS_CAP);
    expect(USER_MAX_TOKENS_CAP).toBe(2048);
  });

  it('gültige Beispielantwort an allen Obergrenzen passt geschätzt mit >= 10 % Reserve ins Budget', () => {
    const response = maxSizedResponse();
    expect(parseGeneratedWebsite(response)).not.toBeNull();
    expect(estimateTokens(response)).toBeLessThanOrEqual(Math.floor(OUTPUT_TOKEN_BUDGET * 0.9));
  });

  it('Gegenprobe: das alte Format (CSS doppelt, eingerückt, Attribute in ") wäre deutlich größer', () => {
    const compact = maxSizedResponse();
    const parsed = JSON.parse(compact) as { html: string };
    const legacy = JSON.stringify(
      {
        html: parsed.html.replace(/'/g, '"').replace(/></g, '>\n  <'),
        css: `<style>${CSS}</style>`,
        sections: ['hero', 'services', 'about', 'contact', 'footer'],
        seo: {},
        ai_disclosure: 'This website was generated with AI assistance by RealSyncDynamics.AI',
      },
      null,
      2,
    );
    expect(legacy.length).toBeGreaterThan(compact.length);
  });
});

describe('D3=C — Prompt', () => {
  const prompt = buildWebsitePrompt({
    industry: 'handwerker',
    company_name: 'Malerbetrieb Muster',
    services: ['Innenanstrich', 'Fassade'],
  });

  it('nennt die Obergrenzen und das Ein-Zeilen-JSON', () => {
    expect(prompt).toContain(`at most ${MAX_HTML_CHARS} characters`);
    expect(prompt).toContain(`At most ${MAX_SECTIONS} sections`);
    expect(prompt).toMatch(/single line/);
    expect(prompt).toMatch(/single quotes/);
  });

  it('kein separates css-Feld und kein wiederholter KI-Hinweis im JSON', () => {
    expect(prompt).not.toMatch(/"css"\s*:/);
    expect(prompt).not.toMatch(/"ai_disclosure"\s*:/);
    expect(prompt).toContain(AI_DISCLOSURE_TEXT);
  });

  it('verlangt weiterhin Datenschutz-/Impressum-Links und Cookie-Hinweis (Compliance-Prüfung)', () => {
    expect(prompt).toContain('datenschutz');
    expect(prompt).toContain('impressum');
    expect(prompt).toMatch(/cookie notice/);
  });

  it('der Prompt selbst ist klein (Eingabe, nicht Ausgabe — dennoch kein Aufblähen)', () => {
    expect(estimateTokens(prompt)).toBeLessThan(600);
  });
});

describe('D3=C — parseGeneratedWebsite', () => {
  it('gültige Antwort: css aus <style>, KI-Hinweis erkannt', () => {
    const r = parseGeneratedWebsite(maxSizedResponse());
    expect(r).not.toBeNull();
    expect(r!.css).toBe(CSS);
    expect(r!.sections).toHaveLength(MAX_SECTIONS);
    expect(r!.ai_disclosure).toBe(AI_DISCLOSURE_TEXT);
    expect(r!.seo).toHaveProperty('title');
  });

  it('abgeschnittene Antwort (max_tokens erreicht) → null', () => {
    const full = maxSizedResponse();
    for (const cut of [1, 10, Math.floor(full.length / 2), full.length - 1]) {
      expect(parseGeneratedWebsite(full.slice(0, cut))).toBeNull();
    }
  });

  it('kein JSON, kein Objekt, fehlendes oder leeres html → null', () => {
    expect(parseGeneratedWebsite('Hier ist Ihre Website: <html></html>')).toBeNull();
    expect(parseGeneratedWebsite('[]')).toBeNull();
    expect(parseGeneratedWebsite('null')).toBeNull();
    expect(parseGeneratedWebsite('{"sections":["hero"]}')).toBeNull();
    expect(parseGeneratedWebsite('{"html":"   "}')).toBeNull();
    expect(parseGeneratedWebsite('{"html":42}')).toBeNull();
  });

  it('ein umschließender ```json-Block wird toleriert, abgeschnittener Block nicht', () => {
    const body = '{"html":"<html><body>x</body></html>"}';
    expect(parseGeneratedWebsite('```json\n' + body + '\n```')).not.toBeNull();
    expect(parseGeneratedWebsite('```json\n' + body.slice(0, 20))).toBeNull();
  });

  it('fehlender KI-Hinweis → ai_disclosure leer (Compliance-Befund statt stillem Bestehen)', () => {
    const r = parseGeneratedWebsite('{"html":"<html><body>x</body></html>"}');
    expect(r!.ai_disclosure).toBe('');
  });

  it('KI-Hinweis auch mit HTML-Entity erkannt', () => {
    const r = parseGeneratedWebsite('{"html":"<p>Diese Website wurde mit KI-Unterst&uuml;tzung erstellt.</p>"}');
    expect(r!.ai_disclosure).toBe(AI_DISCLOSURE_TEXT);
  });

  it('abwärtskompatibel: ein geliefertes css-Feld hat Vorrang, nicht-String-Sektionen fallen weg', () => {
    const r = parseGeneratedWebsite('{"html":"<style>a{}</style>","css":"b{}","sections":["hero",1,null]}');
    expect(r!.css).toBe('b{}');
    expect(r!.sections).toEqual(['hero']);
    expect(extractCss('<style>a{}</style><style media=\'print\'>b{}</style>')).toBe('a{}\nb{}');
  });
});
