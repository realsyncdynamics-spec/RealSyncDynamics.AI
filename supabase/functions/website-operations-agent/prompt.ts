// Prompt- und Antwortvertrag von website-operations-agent (Entscheidung D3=C,
// PR #2523, 05.12.2026): Die Website-Generierung bleibt im Nutzerpfad bei
// USER_MAX_TOKENS_CAP (2048 Ausgabe-Tokens). Keine Policy-/Limit-Änderung im
// ai-gateway, kein Umweg über `siteos.builder`/`app_builder_code`. Stattdessen
// ist das Ausgabeformat so schlank, dass eine vollständige Antwort in das
// Budget passt:
//
//   - CSS steht nur einmal im <style> des html (früher zusätzlich als eigenes
//     Feld `css` — doppelt ausgegeben). `css` wird serverseitig aus dem html
//     gelesen, die Antwortform der Function bleibt unverändert.
//   - Der KI-Hinweis wird nicht als eigener Satz im JSON wiederholt, sondern
//     steht als fester Text im Footer; der Server erkennt ihn dort.
//   - Feste Obergrenzen: höchstens MAX_SECTIONS Sektionen, html höchstens
//     MAX_HTML_CHARS Zeichen, eine Zeile, Attribute in einfachen
//     Anführungszeichen (kein JSON-Escaping von `"` und Zeilenumbrüchen).
//
// Hält sich das Modell nicht daran und wird abgeschnitten, ist die Antwort
// kein gültiges JSON → parseGeneratedWebsite() liefert null → 502
// AI_OUTPUT_INCOMPLETE (unverändert). Der Vertrag ist eine Schätzung, keine
// Garantie: Tokenizer zählen unterschiedlich (siehe estimateTokens).
//
// Reines Modul ohne `jsr:`-/Deno-Importe, damit vitest es direkt prüft
// (test/edge/website-operations-prompt.test.ts).

/** Ausgabe-Budget des Nutzerpfads; muss USER_MAX_TOKENS_CAP entsprechen (Test). */
export const OUTPUT_TOKEN_BUDGET = 2048;
export const MAX_SECTIONS = 5;
export const MAX_HTML_CHARS = 4800;
export const MAX_SEO_TITLE_CHARS = 60;
export const MAX_SEO_DESCRIPTION_CHARS = 155;
export const MAX_SEO_KEYWORDS = 5;

/** Fester KI-Hinweis im Footer (EU AI Act Transparenz). */
export const AI_DISCLOSURE_TEXT = 'Diese Website wurde mit KI-Unterstützung erstellt.';
/** Erkennung im html, auch wenn das Modell „ü“ als Entity oder „ue“ schreibt. */
const AI_DISCLOSURE_PATTERN = /mit KI-Unterst(?:ü|&uuml;|&#252;|&#xfc;|ue)tzung erstellt/i;

/**
 * Konservative Token-Schätzung: 3 Zeichen je Token (HTML/deutscher Text liegt
 * bei gängigen Tokenizern meist darüber, also eher zu hoch geschätzt).
 */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3);
}

export interface WebsitePromptInput {
  industry: string;
  company_name: string;
  description?: string;
  services?: string[];
  contact_email?: string;
}

const INDUSTRY_TEMPLATES: Record<string, string> = {
  'tattoo-studio': 'portfolio, artists, booking CTA',
  'handwerker': 'services, project references, contact form',
  'dienstleister': 'services, process, testimonials',
  'einzelunternehmer': 'personal brand, about, services',
};

export function buildWebsitePrompt(req: WebsitePromptInput): string {
  const template = INDUSTRY_TEMPLATES[req.industry] || 'professional business website';
  return `You are a web designer. Create a compact one-page website for a ${req.industry} business.

Company: ${req.company_name}
Description: ${req.description || 'not provided'}
Services: ${req.services?.join(', ') || 'not specified'}
Contact: ${req.contact_email || 'not provided'}
Style: ${template}

Output budget is small. Return ONLY one JSON object on a single line, no markdown, no code fences, no comments:
{"html":"<!doctype html>...","sections":["hero","services","contact"],"seo":{"title":"...","description":"...","keywords":["..."]}}

Hard limits:
1. "html" is one line, at most ${MAX_HTML_CHARS} characters. Use single quotes for all HTML attributes. No line breaks, no indentation.
2. At most ${MAX_SECTIONS} sections. Each section: one heading and at most 2 short sentences or a list of at most 4 items. No repeated text.
3. All CSS inside one <style> in <head>, at most 25 short rules, mobile-first, system fonts. No separate css field, no external files, no images, no inline SVG, no JavaScript except a cookie notice of at most 3 lines.
4. <head>: charset, viewport, <title>, meta description, og:title, og:description, one compact JSON-LD LocalBusiness with name only.
5. Semantic HTML5, accessible (lang='de', labels, alt texts if any).
6. Footer: links to 'datenschutz' and 'impressum' (placeholders) and the exact text: ${AI_DISCLOSURE_TEXT}
7. "sections" lists the section ids in order. "seo.title" at most ${MAX_SEO_TITLE_CHARS} characters, "seo.description" at most ${MAX_SEO_DESCRIPTION_CHARS}, at most ${MAX_SEO_KEYWORDS} keywords.

Return ONLY the JSON object.`;
}

export interface ParsedWebsite {
  html: string;
  css: string;
  sections: string[];
  seo: Record<string, unknown>;
  /** AI_DISCLOSURE_TEXT, wenn er im html steht, sonst '' (→ Compliance-Hinweis). */
  ai_disclosure: string;
}

/** Entfernt genau einen umschließenden ```/```json-Block, sonst unverändert. */
function stripSingleFence(content: string): string {
  const m = /^\s*```(?:json)?\s*\n?([\s\S]*?)\n?```\s*$/.exec(content);
  return m ? m[1] : content;
}

/** Inhalt aller <style>-Blöcke des html (für das bisherige Feld `css`). */
export function extractCss(html: string): string {
  const parts: string[] = [];
  const re = /<style[^>]*>([\s\S]*?)<\/style>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) parts.push(m[1]);
  return parts.join('\n');
}

/**
 * null bei ungültigem/abgeschnittenem JSON oder fehlendem html — der Aufrufer
 * antwortet dann 502 AI_OUTPUT_INCOMPLETE.
 */
export function parseGeneratedWebsite(content: string): ParsedWebsite | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripSingleFence(content));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const g = parsed as Record<string, unknown>;
  if (typeof g.html !== 'string' || g.html.trim() === '') return null;
  const html = g.html;
  // Abwärtskompatibel: ein vom Modell trotzdem geliefertes css-Feld wird
  // genutzt, sonst der <style>-Inhalt.
  const css = typeof g.css === 'string' && g.css.trim() !== '' ? g.css : extractCss(html);
  return {
    html,
    css,
    sections: Array.isArray(g.sections) ? g.sections.filter((s): s is string => typeof s === 'string') : [],
    seo: g.seo && typeof g.seo === 'object' && !Array.isArray(g.seo) ? (g.seo as Record<string, unknown>) : {},
    ai_disclosure: AI_DISCLOSURE_PATTERN.test(html) ? AI_DISCLOSURE_TEXT : '',
  };
}
