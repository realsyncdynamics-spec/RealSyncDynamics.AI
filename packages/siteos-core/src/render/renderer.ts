// Blueprint → HTML.
//
// Schließt die Lücke zwischen „geprüfter Beschreibung" und „auslieferbarer
// Seite". Der Renderer ist deterministisch und abhängigkeitsfrei: gleicher
// Blueprint ⇒ byte-gleiches HTML. Damit ist auch das Auslieferungsartefakt
// hashbar und gehört in dieselbe Nachweiskette wie der Blueprint.
//
// Der Renderer ist die Stelle, an der die Compliance-Zusagen des Blueprints
// tatsächlich eingelöst werden. Was hier nicht ausgeliefert wird, existiert
// für einen Prüfer nicht — deshalb ist er so gebaut, dass sein Ergebnis die
// Live-Analysatoren (analysis/observation.ts) besteht:
//
//   • `lang` am <html>                    → accessibility.missing-lang
//   • <title> + meta[description]         → seo.*-not-delivered
//   • genau eine <h1>                     → seo.missing-h1 / seo.multiple-h1
//   • link[rel=canonical]                 → seo.missing-canonical
//   • Footer-Links auf Impressum/Datenschutz → gdpr.*-link-not-delivered
//   • data-ai-disclosure bei generiertem Inhalt → eu-ai-act.disclosure-*
//   • alt an jedem <img>                  → accessibility.image-without-alt
//   • <label> an jedem Eingabefeld        → accessibility.form-without-labels
//   • Drittanbieter erst nach Einwilligung → tdddg.third-party-before-consent
//
// Diese Kopplung ist in test/siteos/render.test.ts abgesichert: der
// gerenderte Output wird durch `analyzeObservation` geschickt.

import type { SiteBlock, SiteBlueprint, SitePage } from '../types.ts';
import { attr, escapeHtml, jsonLdPayload, safeUrl } from './escape.ts';
import { galleryPreset } from './gallery.ts';
import { galleryArtwork } from './galleryArtwork.ts';
import { renderGalleryWalkIn, renderGalleryWalkInCss } from './galleryWalkIn.ts';
import { renderThemeCss } from './theme.ts';
import { renderPresentationCss, type PresentationLevel } from './presentation.ts';
import { AI_IMAGE_LABEL, DIGITAL_SOURCE_TYPE_TRAINED, cleanGeneratedMedia } from '../blueprint/media.ts';
import {
  AI_TEXT_LABEL,
  PRICE_CALCULATOR_LIMITS,
  PRICE_ESTIMATE_DETAIL,
  PRICE_ESTIMATE_NOTICE,
  PRICE_FIELD_QUANTITY,
  PRICE_FIELD_SERVICE,
  PRICE_FORMAT_JS,
  formatPriceRange,
  normalizePriceItems,
  type PriceItem,
} from '../blueprint/price-calculator.ts';
import { MINI_APP_EVAL_JS } from '../mini-apps/browser.ts';
import { validateMiniAppTemplate } from '../mini-apps/engine.ts';
import { miniAppTemplateById } from '../mini-apps/templates.ts';
import type { MiniAppTemplate } from '../mini-apps/types.ts';

/**
 * Hero-Bild. Zwei Fälle:
 *
 *   • Platzhalter — kein Bild mit geklärter Rechtelage. Der Alternativtext
 *     wird trotzdem gesetzt, damit die Auszeichnung beim Einsetzen stimmt.
 *   • KI-generiertes Bild (M6) — nur mit sichtbarem Hinweis und
 *     maschinenlesbaren Attributen (Art. 50 EU AI Act). Die Bytes tragen
 *     zusätzlich IPTC `DigitalSourceType` im XMP (eingebettet im ai-gateway).
 *
 * Der Renderer prüft die Form erneut (`cleanGeneratedMedia`): Was dort
 * durchfällt, wird als Platzhalter ausgeliefert, nie als ungekennzeichnetes
 * Bild.
 */
function renderHeroMedia(media: { kind?: unknown; alt?: unknown; ratio?: unknown } | undefined): string {
  if (!media) return '';
  const generated = media.kind === 'generated' ? cleanGeneratedMedia(media) : null;
  if (generated) {
    return [
      `<figure data-ai-generated="true"${attr('data-ai-source-type', DIGITAL_SOURCE_TYPE_TRAINED)}${attr('data-ai-model', generated.provenance.model)}${attr('data-ratio', generated.ratio)}>`,
      `<img${attr('src', generated.src)}${attr('alt', generated.alt)}${attr('width', generated.width)}${attr('height', generated.height)} decoding="async">`,
      `<figcaption data-ai-label>${escapeHtml(AI_IMAGE_LABEL)}</figcaption>`,
      '</figure>',
    ].join('');
  }
  return `<div role="img"${attr('aria-label', media.alt)}${attr('data-ratio', media.ratio)} data-placeholder="true"></div>`;
}

export interface RenderOptions {
  /**
   * Basis-URL der Site. Nötig für Canonical-Links und JSON-LD. Ohne Angabe
   * werden relative Canonicals gesetzt — gültig, aber schwächer.
   */
  baseUrl?: string;
  /**
   * Darstellungsstufe. `minimal` (Default) hält das Ergebnis byte-stabil und
   * ist die Grundlage der Artefakt-Hashes. `showcase` hängt die Layoutschicht
   * aus `presentation.ts` an — dieselbe Struktur, gestaltet.
   *
   * Der Default bleibt bewusst `minimal`: Ein Aufrufer, der die Optik nicht
   * anfordert, darf sie nicht ungefragt in seinem Hash wiederfinden.
   */
  presentation?: PresentationLevel;
  /**
   * Anfragen-Eingang (P1-01, Edge Function `site-inbox`). Nur gesetzt, wenn
   * das Website-Projekt ein `site_inbox_bindings`-Binding hat. Dann bekommt
   * jedes Formular (`contact-form`, `booking`) `action` auf den Endpoint,
   * Site-Schlüssel, Formular-Kennung, Honeypot und — falls konfiguriert —
   * den Turnstile-Container.
   *
   * Ohne diese Option ist die Ausgabe byte-identisch zum bisherigen Stand —
   * bestehende Artefakt-Hashes bleiben gültig. `tenant_id`/Projekt-ID stehen
   * nie im Markup.
   */
  inbox?: InboxFormOptions;
}

export interface InboxFormOptions {
  /** Öffentlicher Site-Schlüssel aus `site_inbox_bindings.site_ref` (24 Zeichen base64url). */
  siteRef: string;
  /** Absolute https-URL der Edge Function `site-inbox`. */
  endpoint: string;
  /**
   * Öffentlicher Cloudflare-Turnstile-Site-Key. Ohne ihn wird kein Widget
   * gerendert — der Endpoint lehnt Einreichungen ohne Turnstile-Token ab.
   */
  turnstileSiteKey?: string;
}

/** Honeypot-Feldname — identisch zu `supabase/functions/site-inbox/logic.ts`. */
export const INBOX_HONEYPOT_FIELD = 'company_website';
/**
 * Turnstile-Action der Formulare — identisch zu `SITE_INBOX_TURNSTILE_ACTION`
 * in `supabase/functions/site-inbox/turnstile.ts`; der Server prüft sie.
 */
export const INBOX_TURNSTILE_ACTION = 'site-inbox';
/**
 * Hüllfelder angebundener Formulare — identisch zu `RESERVED_FIELD_NAMES` in
 * `supabase/functions/site-inbox/logic.ts`. Gleichnamige Blueprint-Felder
 * werden in angebundenen Formularen nicht gerendert (keine Kollision mit
 * site_ref, form_ref, nonce, Einwilligung, Honeypot, Turnstile-Token).
 */
export const INBOX_RESERVED_FIELD_NAMES: readonly string[] = Object.freeze([
  'site_ref',
  'form_ref',
  'nonce',
  'consent',
  'company_website',
  'cf-turnstile-response',
  'g-recaptcha-response',
  'tenant_id',
  'website_project_id',
  'project_id',
  'binding_id',
  // Preisrechner (MA-01): Auswahl und serverseitig berechneter Richtpreis.
  PRICE_FIELD_SERVICE,
  PRICE_FIELD_QUANTITY,
  'richtpreis',
]);
/** Herkunft des Turnstile-Skripts (Cloudflare). */
export const TURNSTILE_SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js';

/** Nachladeadresse: explizites Rendern, erst nach Einwilligung (kein Auto-Render). */
export const TURNSTILE_SCRIPT_SRC_EXPLICIT = `${TURNSTILE_SCRIPT_SRC}?render=explicit`;

/** Hinweis an der Einwilligungsschranke vor dem Laden von Turnstile. */
export const INBOX_TURNSTILE_NOTICE =
  'Zum Absenden ist eine Sicherheitsprüfung von Cloudflare (Turnstile) nötig. Erst mit Klick auf „Sicherheitsprüfung laden“ wird sie geladen; dabei werden technische Daten (u. a. IP-Adresse und Browsermerkmale) an Cloudflare übertragen.';

const SITE_REF_PATTERN = /^[A-Za-z0-9_-]{24}$/;
const TURNSTILE_KEY_PATTERN = /^[A-Za-z0-9_-]{1,100}$/;

/**
 * Prüft die Inbox-Option. Ungültige Werte führen zu „keine Anbindung“ statt
 * zu einem halb verdrahteten Formular — fail-closed, nichts landet ungeprüft
 * im Markup.
 */
export function normalizeInboxOptions(inbox: InboxFormOptions | undefined): InboxFormOptions | undefined {
  if (!inbox) return undefined;
  if (!SITE_REF_PATTERN.test(inbox.siteRef)) return undefined;
  let endpoint: string;
  try {
    const url = new URL(inbox.endpoint);
    if (url.protocol !== 'https:') return undefined;
    endpoint = url.toString();
  } catch {
    return undefined;
  }
  const key = inbox.turnstileSiteKey && TURNSTILE_KEY_PATTERN.test(inbox.turnstileSiteKey)
    ? inbox.turnstileSiteKey
    : undefined;
  return key ? { siteRef: inbox.siteRef, endpoint, turnstileSiteKey: key } : { siteRef: inbox.siteRef, endpoint };
}

export interface RenderedPage {
  path: string;
  html: string;
}

/** Rendert alle Seiten des Blueprints. Reihenfolge folgt dem Blueprint. */
export function renderSite(blueprint: SiteBlueprint, options: RenderOptions = {}): RenderedPage[] {
  return blueprint.pages.map((page) => ({
    path: page.path,
    html: renderPage(blueprint, page, options),
  }));
}

export function renderPage(blueprint: SiteBlueprint, page: SitePage, options: RenderOptions = {}): string {
  const lang = escapeHtml(blueprint.locales.default);
  const title = escapeHtml(page.path === '/' ? blueprint.seo.defaultTitle : `${page.title} — ${blueprint.name}`);
  const description = escapeHtml(page.description || blueprint.seo.defaultDescription);
  const canonical = canonicalUrl(page.path, options.baseUrl);

  // Genau eine H1 je Seite: der erste Block, der eine Überschrift führen
  // darf, bekommt sie — alle weiteren rendern H2. Ohne diese Buchführung
  // erzeugt eine Seite mit Hero UND Services zwei H1.
  const state: RenderState = { h1Used: false, inbox: normalizeInboxOptions(options.inbox), inboxFormRendered: false };

  const body = renderBlocksWithState(blueprint, page.blocks, state).map((b) => b.html).join('\n');

  return [
    '<!doctype html>',
    `<html lang="${lang}">`,
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${title}</title>`,
    `<meta name="description" content="${description}">`,
    `<link rel="canonical" href="${canonical}">`,
    page.noindex ? '<meta name="robots" content="noindex">' : '',
    renderStructuredData(blueprint, page, options),
    // Inline statt externer Datei: das Stylesheet ist klein, und ein
    // eigener Request würde die erste Darstellung verzögern. Die Werte
    // sind in theme.ts geprüft, nicht escaped — CSS kennt kein Escaping.
    `<style>${renderThemeCss(blueprint.theme)}</style>`,
    // Die Layoutschicht folgt dem Kern-Stylesheet und überschreibt dessen
    // Grundregeln — nie umgekehrt. Sonst gewänne die Optik gegen die
    // Lesbarkeits- und Fokusregeln, die geprüft werden.
    options.presentation === 'showcase'
      ? `<style>${renderPresentationCss(blueprint.theme)}</style>`
      : '',
    state.walkInRendered ? `<style>${renderGalleryWalkInCss()}</style>` : '',
    '</head>',
    '<body>',
    // Sprungmarke zum Inhalt (WCAG 2.2 — 2.4.1).
    '<a class="skip-link" href="#inhalt">Zum Inhalt springen</a>',
    body,
    // Skripte nur auf Seiten, die tatsächlich ein angebundenes Formular
    // enthalten — sonst bleibt der Rumpf unverändert.
    state.inboxFormRendered && state.inbox ? renderInboxScripts(state.inbox) : '',
    // Rechenskript nur auf Seiten mit Preisrechner (MA-01).
    state.priceCalculatorRendered ? renderPriceCalculatorScript() : '',
    // Rechenskript nur auf Seiten mit Mini-App (MA-04).
    state.miniAppRendered ? renderMiniAppScript() : '',
    '</body>',
    '</html>',
  ].filter((line) => line !== '').join('\n');
}

interface RenderState {
  h1Used: boolean;
  walkInRendered?: boolean;
  /** Anfragen-Eingang; undefined = Formular ohne Ziel (Bestand). */
  inbox?: InboxFormOptions;
  /** Wird gesetzt, sobald ein angebundenes Formular gerendert wurde. */
  inboxFormRendered?: boolean;
  /** Wird gesetzt, sobald ein Preisrechner gerendert wurde (MA-01). */
  priceCalculatorRendered?: boolean;
  /** Wird gesetzt, sobald eine Mini-App gerendert wurde (MA-04). */
  miniAppRendered?: boolean;
}

/** Ein gerenderter Block, wie er im Seitenrumpf steht. */
export interface RenderedBlock {
  id: string;
  html: string;
  /**
   * Welche Überschriftenebene der Block bekommen hat. `null`, wenn der Block
   * keine Seitenüberschrift führt (Navigation, Karte, CTA, Hinweis, Fuß)
   * oder nichts gerendert hat (leere Referenzliste).
   */
  heading: 'h1' | 'h2' | null;
}

/**
 * Rendert die Blöcke einer Seite einzeln, mit derselben H1-Buchführung wie
 * `renderPage`: aneinandergehängt ergeben die Fragmente byte-gleich den
 * Seitenrumpf. Gedacht für Oberflächen, die Blöcke einzeln zeigen müssen
 * (der Block-Editor), ohne dass dort ein zweiter Renderer entsteht — der
 * wäre die Stelle, an der Vorschau und Auslieferung auseinanderliefen.
 */
export function renderPageBlocks(blueprint: SiteBlueprint, page: SitePage): RenderedBlock[] {
  return renderBlocksWithState(blueprint, page.blocks, { h1Used: false });
}

/**
 * Rendert einen einzelnen Block mit vorgegebener Überschriftenebene. Für
 * Vorschauen, die einen Block außerhalb seiner Seite darstellen; die Ebene
 * kommt dann aus `renderPageBlocks` der aktuellen Seite.
 */
export function renderBlockHtml(blueprint: SiteBlueprint, block: SiteBlock, heading: 'h1' | 'h2'): string {
  return renderBlock(blueprint, block, { h1Used: heading === 'h2' });
}

function renderBlocksWithState(blueprint: SiteBlueprint, blocks: SiteBlock[], state: RenderState): RenderedBlock[] {
  return blocks.map((block) => {
    const before = state.h1Used;
    const html = renderBlock(blueprint, block, state);
    // Die Ebene ergibt sich aus der Buchführung, nicht aus dem Block-Typ:
    // Der erste Block, der eine Überschrift setzt, kippt `h1Used`.
    const heading: RenderedBlock['heading'] = html === '' || !usesPageHeading(block)
      ? null
      : state.h1Used !== before ? 'h1' : 'h2';
    return { id: block.id, html, heading };
  });
}

/** Blocktypen, deren Überschrift über `headingTag` vergeben wird. */
function usesPageHeading(block: SiteBlock): boolean {
  switch (block.kind) {
    case 'hero': case 'services': case 'features': case 'about': case 'team':
    case 'testimonials': case 'faq': case 'contact-form': case 'booking': case 'legal-text':
    case 'price-calculator': case 'mini-app':
      return true;
    default:
      return false;
  }
}

// ─────────────────────────────────────────────────────────────────────
// Blöcke
// ─────────────────────────────────────────────────────────────────────

function renderBlock(blueprint: SiteBlueprint, block: SiteBlock, state: RenderState): string {
  const id = escapeHtml(block.id);
  const content = block.content as Record<string, unknown>;

  switch (block.kind) {
    case 'navigation': {
      // Seitenlinks sind optional: Blueprints aus früheren Ständen führen
      // sie nicht, und ein leeres <ul> wäre für Screenreader eine leere
      // Liste statt gar keiner. Fehlen sie, bleibt die Ausgabe unverändert.
      const links = Array.isArray(content.links) ? content.links : [];
      const items = links
        .map((link) => {
          const entry = link as { label?: unknown; href?: unknown };
          const href = safeUrl(entry.href);
          return href ? `<li><a href="${href}">${escapeHtml(entry.label ?? '')}</a></li>` : '';
        })
        .filter((l) => l !== '');

      return [
        `<header id="${id}">`,
        '<nav aria-label="Hauptnavigation">',
        `<a href="/">${escapeHtml(content.brand ?? blueprint.name)}</a>`,
        ...(items.length > 0 ? ['<ul>', ...items, '</ul>'] : []),
        '</nav>',
        '</header>',
        // Der Inhaltsanker sitzt direkt hinter der Navigation.
        '<main id="inhalt">',
      ].join('\n');
    }

    case 'hero': {
      const heading = headingTag(state);
      const media = content.media as { kind?: unknown; alt?: unknown; ratio?: unknown } | undefined;
      const example = media?.kind === 'placeholder' && typeof content.galleryArtwork === 'string'
        ? galleryPreset(content.galleryArtwork) : undefined;
      const walkIn = example?.id === 'rennwerk';
      if (walkIn) state.walkInRendered = true;
      const cta = content.primaryCta as { label?: unknown; href?: unknown } | undefined;
      const ctaHref = cta ? safeUrl(cta.href) : null;

      // `data-emphasis` steuert die Höhe des Heroes in der Layoutschicht.
      // Der Wert stammt aus einer festen Liste, nicht aus dem Blueprint:
      // Er landet als Attribut im ausgelieferten HTML, und was dort landet,
      // wird nicht durchgereicht.
      // Fehlt es (Default), ist die Ausgabe unverändert — das Attribut wird
      // nur gesetzt, wenn der Blueprint es tatsächlich führt.
      return [
        `<section id="${id}"${attr('data-emphasis', heroEmphasis(content.emphasis))}${walkIn ? ' data-hero-walk-in' : ''}>`,
        `<${heading}>${escapeHtml(content.headline ?? blueprint.name)}</${heading}>`,
        content.subline ? `<p>${escapeHtml(content.subline)}</p>` : '',
        walkIn
          ? renderGalleryWalkIn(block.id)
          : example
          ? `<figure data-ai-generated="true" data-ratio="1:1"><img src="${galleryArtwork[example.id]}" width="300" height="300" alt="${escapeHtml(example.description)}"><figcaption data-ai-label>KI-generiertes Vorlagenmotiv · ${escapeHtml(example.name)}</figcaption></figure>`
          : renderHeroMedia(media),
        ctaHref ? `<a href="${ctaHref}">${escapeHtml(cta?.label ?? 'Kontakt')}</a>` : '',
        '</section>',
      ].filter((l) => l !== '').join('\n');
    }

    case 'services':
    case 'features': {
      const heading = headingTag(state);
      const items = Array.isArray(content.items) ? content.items : [];
      return [
        `<section id="${id}">`,
        `<${heading}>${escapeHtml(content.heading ?? '')}</${heading}>`,
        '<ul>',
        ...items.map((item) => {
          const entry = item as { label?: unknown; description?: unknown };
          const label = escapeHtml(entry.label ?? '');
          const desc = entry.description ? ` <span>${escapeHtml(entry.description)}</span>` : '';
          return `<li><strong>${label}</strong>${desc}</li>`;
        }),
        '</ul>',
        '</section>',
      ].join('\n');
    }

    case 'about': {
      const heading = headingTag(state);
      return [
        `<section id="${id}">`,
        `<${heading}>${escapeHtml(content.heading ?? 'Über uns')}</${heading}>`,
        `<p>${escapeHtml(content.body ?? '')}</p>`,
        '</section>',
      ].join('\n');
    }

    case 'team': {
      const heading = headingTag(state);
      const members = Array.isArray(content.members) ? content.members : [];
      return [
        `<section id="${id}">`,
        `<${heading}>${escapeHtml(content.heading ?? 'Team')}</${heading}>`,
        ...members.map((m) => `<p>${escapeHtml((m as { name?: unknown }).name ?? '')}</p>`),
        '</section>',
      ].join('\n');
    }

    case 'testimonials': {
      const items = Array.isArray(content.items) ? content.items : [];
      // Leere Bewertungslisten werden NICHT gerendert. Eine Überschrift
      // „Stimmen" ohne Stimmen darunter suggeriert Referenzen, die es nicht
      // gibt (§ 5 UWG).
      if (items.length === 0) return '';
      const heading = headingTag(state);
      return [
        `<section id="${id}">`,
        `<${heading}>${escapeHtml(content.heading ?? 'Stimmen')}</${heading}>`,
        ...items.map((item) => `<blockquote>${escapeHtml((item as { quote?: unknown }).quote ?? '')}</blockquote>`),
        '</section>',
      ].join('\n');
    }

    case 'faq': {
      const heading = headingTag(state);
      const items = Array.isArray(content.items) ? content.items : [];
      return [
        `<section id="${id}">`,
        `<${heading}>${escapeHtml(content.heading ?? 'Häufige Fragen')}</${heading}>`,
        ...items
          // Fragen ohne Antwort werden ausgelassen statt leer gerendert.
          .filter((item) => (item as { answer?: unknown }).answer)
          .map((item) => {
            const entry = item as { question?: unknown; answer?: unknown };
            return `<details><summary>${escapeHtml(entry.question)}</summary><p>${escapeHtml(entry.answer)}</p></details>`;
          }),
        '</section>',
      ].join('\n');
    }

    case 'contact-form':
    case 'booking':
      if (state.inbox) state.inboxFormRendered = true;
      return renderForm(id, content, headingTag(state), state.inbox);

    case 'price-calculator': {
      // Ohne gültige Leistung kein Block — eine leere Hülle oder ein
      // Richtpreis ohne Grundlage wäre irreführend (§ 5 UWG).
      const items = normalizePriceItems(content.items);
      if (!items.some((item) => item !== null)) return '';
      if (state.inbox) state.inboxFormRendered = true;
      state.priceCalculatorRendered = true;
      return renderPriceCalculator(id, content, items, headingTag(state), state.inbox);
    }

    case 'mini-app': {
      // Nur geprüfte Vorlagen aus dem Verzeichnis; unbekannt oder ungültig
      // ⇒ kein Block (fail-closed).
      const template = typeof content.template === 'string' ? miniAppTemplateById(content.template) : undefined;
      if (!template || validateMiniAppTemplate(template).length > 0) return '';
      state.miniAppRendered = true;
      return renderMiniApp(id, content, template, headingTag(state));
    }

    case 'map':
      return renderConsentGate(id, block, content);

    case 'cta': {
      const href = safeUrl(content.href);
      return [
        `<section id="${id}">`,
        `<h2>${escapeHtml(content.headline ?? '')}</h2>`,
        href ? `<a href="${href}">${escapeHtml(content.headline ?? 'Kontakt')}</a>` : '',
        '</section>',
      ].filter((l) => l !== '').join('\n');
    }

    case 'legal-text': {
      const heading = headingTag(state);
      // Rechtstexte werden zur Build-Zeit aus dem Legal-Modul eingesetzt.
      // Der Renderer markiert nur die Stelle — er erfindet keinen Rechtstext.
      return [
        `<section id="${id}"${attr('data-legal-document', content.documentRef)}>`,
        `<${heading}>${escapeHtml(legalHeading(content.documentRef))}</${heading}>`,
        '<!-- legal:content -->',
        '</section>',
      ].join('\n');
    }

    case 'ai-disclosure':
      // Das Attribut ist der maschinenlesbare Anker, auf den die
      // Live-Analyse prüft (Art. 50 EU AI Act).
      return [
        `<aside id="${id}" data-ai-disclosure${attr('data-ai-model', content.model)}>`,
        `<p>${escapeHtml(content.text ?? '')}</p>`,
        '</aside>',
      ].join('\n');

    case 'footer': {
      const links = Array.isArray(content.legalLinks) ? content.legalLinks : [];
      return [
        // Schließt das <main> aus dem navigation-Block.
        '</main>',
        `<footer id="${id}">`,
        '<nav aria-label="Rechtliches">',
        '<ul>',
        ...links.map((link) => {
          const entry = link as { label?: unknown; href?: unknown };
          const href = safeUrl(entry.href);
          return href ? `<li><a href="${href}">${escapeHtml(entry.label ?? '')}</a></li>` : '';
        }).filter((l) => l !== ''),
        '</ul>',
        '</nav>',
        '</footer>',
      ].join('\n');
    }
  }
}

/** Zusätze für Formulare mit eigenem Vorspann (Preisrechner). Ohne Angabe unverändert. */
interface FormExtras {
  defaultHeading?: string;
  /** Markup vor dem Formular (Einleitung, Preisliste). */
  before?: string;
  /** Markup im Formular vor den Kontaktfeldern. */
  fieldsBefore?: string;
  submitLabel?: string;
  sectionAttrs?: string;
}

function renderForm(id: string, content: Record<string, unknown>, heading: string, inbox?: InboxFormOptions, extras: FormExtras = {}): string {
  const declared = Array.isArray(content.fields) ? content.fields : [];
  // Ohne Anbindung unverändert (Artefakt-Hashes bleiben gültig).
  const fields = inbox
    ? declared.filter((f) => !INBOX_RESERVED_FIELD_NAMES.includes(String(f).toLowerCase()))
    : declared;
  const privacyHref = safeUrl(content.privacyHref);
  // Angebundenes Formular: Ziel ist der Endpoint `site-inbox`. Der Server
  // löst Mandant und Projekt allein aus `site_ref` auf; `form_ref` (Block-ID)
  // sagt ihm, welches Formular des veröffentlichten Blueprints gemeint ist —
  // erlaubte Felder und Einwilligungspflicht liest er dort, nicht hier.
  const formOpen = inbox
    ? `<form method="post"${attr('action', inbox.endpoint)}${attr('data-legal-basis', content.legalBasis)} data-site-inbox>`
    : `<form method="post"${attr('data-legal-basis', content.legalBasis)}>`;
  const inboxHidden = inbox
    ? [
        `<input type="hidden" name="site_ref"${attr('value', inbox.siteRef)}>`,
        `<input type="hidden" name="form_ref" value="${id}">`,
        '<input type="hidden" name="nonce" value="">',
        // Honeypot: für Menschen unsichtbar, für Hilfstechnik verborgen.
        `<div class="inbox-hp" aria-hidden="true"><label for="${id}--hp">Firmenwebsite</label><input id="${id}--hp" name="${INBOX_HONEYPOT_FIELD}" type="text" tabindex="-1" autocomplete="off"></div>`,
      ].join('\n')
    : '';
  // Turnstile hinter einer Einwilligungsschranke: Der bloße Seitenaufruf
  // lädt nichts von Cloudflare (§ 25 Abs. 1 TDDDG). Erst der Klick auf
  // „Sicherheitsprüfung laden“ lädt das Skript (render=explicit) und rendert
  // das Widget in `.inbox-ts-widget`. Kein `cf-turnstile`-Container im Markup,
  // damit nichts automatisch rendert.
  const turnstile = inbox?.turnstileSiteKey
    ? [
        `<div class="inbox-ts" data-inbox-turnstile${attr('data-sitekey', inbox.turnstileSiteKey)} data-action="${INBOX_TURNSTILE_ACTION}">`,
        `<p>${escapeHtml(INBOX_TURNSTILE_NOTICE)}</p>`,
        '<button type="button" data-turnstile-consent>Sicherheitsprüfung laden</button>',
        '<div class="inbox-ts-widget"></div>',
        '</div>',
      ].join('\n')
    : '';
  const status = inbox ? '<p class="inbox-status" data-inbox-status aria-live="polite"></p>' : '';

  return [
    `<section id="${id}"${extras.sectionAttrs ?? ''}>`,
    `<${heading}>${escapeHtml(content.heading ?? extras.defaultHeading ?? 'Kontakt')}</${heading}>`,
    extras.before ?? '',
    formOpen,
    inboxHidden,
    extras.fieldsBefore ?? '',
    ...fields.map((field) => {
      const name = escapeHtml(field);
      const fieldId = `${id}--${name}`;
      // Jedes Feld bekommt ein verbundenes <label> — ohne das ist das
      // Formular mit Screenreader nicht bedienbar (WCAG 2.2 — 3.3.2).
      return [
        `<label for="${fieldId}">${escapeHtml(fieldLabel(String(field)))}</label>`,
        `<input id="${fieldId}" name="${name}" type="${escapeHtml(fieldType(String(field)))}" required>`,
      ].join('\n');
    }),
    content.consentText
      ? [
          `<label for="${id}--consent">${escapeHtml(content.consentText)}</label>`,
          `<input id="${id}--consent" name="consent" type="checkbox" required>`,
        ].join('\n')
      : '',
    privacyHref ? `<p><a href="${privacyHref}">Datenschutzerklärung</a></p>` : '',
    turnstile,
    status,
    `<button type="submit">${escapeHtml(extras.submitLabel ?? 'Absenden')}</button>`,
    '</form>',
    '</section>',
  ].filter((l) => l !== '').join('\n');
}

/**
 * Preisrechner (MA-01). Preisliste und Erst-Richtpreis stehen im Markup und
 * sind ohne Skript lesbar; das Skript rechnet bei Auswahl/Menge nach. Das
 * Formular ist dasselbe wie beim Kontaktformular (`renderForm`) und geht
 * bei angebundenem Eingang an `site-inbox`, das den Richtpreis aus dem
 * veröffentlichten Blueprint selbst berechnet.
 */
function renderPriceCalculator(
  id: string,
  content: Record<string, unknown>,
  items: Array<PriceItem | null>,
  heading: string,
  inbox?: InboxFormOptions,
): string {
  const valid = items
    .map((item, index) => (item ? { item, index } : null))
    .filter((entry): entry is { item: PriceItem; index: number } => entry !== null);
  const first = valid[0].item;

  const intro = content.intro as { text?: unknown; aiDrafted?: unknown } | null | undefined;
  const introText = intro && typeof intro.text === 'string' ? intro.text.trim() : '';
  const introHtml = introText
    ? intro?.aiDrafted === true
      // Sichtbare Kennzeichnung direkt am Text (Art. 50 EU AI Act).
      ? `<p data-ai-generated="text"><span class="ai-label">${escapeHtml(AI_TEXT_LABEL)}:</span> ${escapeHtml(introText)}</p>`
      : `<p>${escapeHtml(introText)}</p>`
    : '';

  const list = [
    '<ul class="price-list">',
    ...valid.map(({ item }) =>
      `<li><strong>${escapeHtml(item.label)}</strong> <span>${escapeHtml(formatPriceRange(item.minCents, item.maxCents))} je ${escapeHtml(item.unit)}</span></li>`),
    '</ul>',
  ].join('\n');

  const fieldsBefore = [
    `<label for="${id}--${PRICE_FIELD_SERVICE}">Leistung</label>`,
    `<select id="${id}--${PRICE_FIELD_SERVICE}" name="${PRICE_FIELD_SERVICE}" required data-price-service>`,
    ...valid.map(({ item, index }) =>
      `<option value="${index}" data-min="${item.minCents}" data-max="${item.maxCents}"${attr('data-unit', item.unit)}>${escapeHtml(item.label)}</option>`),
    '</select>',
    `<label for="${id}--${PRICE_FIELD_QUANTITY}">Menge (<span data-price-unit>${escapeHtml(first.unit)}</span>)</label>`,
    `<input id="${id}--${PRICE_FIELD_QUANTITY}" name="${PRICE_FIELD_QUANTITY}" type="text" inputmode="decimal" value="1" pattern="[0-9]{1,6}([.,][0-9]{1,2})?" required data-price-quantity>`,
    `<p class="price-estimate" aria-live="polite">Richtpreis: <output for="${id}--${PRICE_FIELD_SERVICE} ${id}--${PRICE_FIELD_QUANTITY}" data-price-output>${escapeHtml(formatPriceRange(first.minCents, first.maxCents))}</output></p>`,
    `<p class="price-notice" data-price-notice><strong>${escapeHtml(PRICE_ESTIMATE_NOTICE)}.</strong> ${escapeHtml(PRICE_ESTIMATE_DETAIL)}</p>`,
  ].join('\n');

  return renderForm(id, content, heading, inbox, {
    defaultHeading: 'Preisrechner',
    before: [introHtml, list].filter((l) => l !== '').join('\n'),
    fieldsBefore,
    submitLabel: 'Anfrage senden',
    sectionAttrs: ' data-price-calculator',
  });
}

/**
 * Mini-App (MA-04). Eingabemaske aus der Vorlage, Ergebnis im Browser des
 * Besuchers. Kein `action`, kein Absenden, keine Übertragung: Die Eingaben
 * verlassen den Browser nicht. Die Vorlage steht escaped im Attribut
 * `data-mini-app` und wird vom Skript gelesen. Ohne Skript bleibt die
 * Eingabemaske sichtbar, das Ergebnis zeigt einen Hinweis.
 */
function renderMiniApp(id: string, content: Record<string, unknown>, template: MiniAppTemplate, heading: string): string {
  const fields = template.fields.map((field) => {
    const fieldId = `${id}--${field.id}`;
    const unit = field.unit ? ` (${escapeHtml(field.unit)})` : '';
    const required = field.required ? ' required' : '';
    const help = field.help ? `<small>${escapeHtml(field.help)}</small>` : '';
    if (field.kind === 'select') {
      const placeholder = field.default === undefined ? '<option value="">Bitte wählen</option>' : '';
      const options = (field.options ?? []).map((option) =>
        `<option value="${escapeHtml(option.value)}"${String(field.default) === option.value ? ' selected' : ''}>${escapeHtml(option.label)}</option>`);
      return [`<label for="${fieldId}">${escapeHtml(field.label)}</label>`, `<select id="${fieldId}" name="${escapeHtml(field.id)}"${required}>`, placeholder, ...options, '</select>', help]
        .filter((l) => l !== '').join('\n');
    }
    const value = field.default === undefined ? '' : String(field.default).replace('.', ',');
    return [
      `<label for="${fieldId}">${escapeHtml(field.label)}${unit}</label>`,
      `<input id="${fieldId}" name="${escapeHtml(field.id)}" type="text" inputmode="decimal" autocomplete="off"${attr('value', value)}${required}>`,
      help,
    ].filter((l) => l !== '').join('\n');
  });
  return [
    `<section id="${id}"${attr('data-mini-app', JSON.stringify(template))}>`,
    `<${heading}>${escapeHtml(content.heading ?? template.name)}</${heading}>`,
    `<p>${escapeHtml(template.summary)}</p>`,
    '<form data-mini-app-form novalidate>',
    ...fields,
    '</form>',
    `<p class="mini-app-result" aria-live="polite"><strong data-mini-app-primary-label>${escapeHtml(template.steps.find((s) => s.id === template.result.primary)?.label ?? '')}</strong>: <output data-mini-app-output>Bitte Angaben ausfüllen.</output></p>`,
    '<dl class="mini-app-lines" data-mini-app-lines></dl>',
    '<p class="mini-app-errors" data-mini-app-errors role="status"></p>',
    `<p class="mini-app-notice"><strong>${escapeHtml(template.notice)}</strong> Ihre Eingaben werden nicht übertragen oder gespeichert.</p>`,
    '<p><button type="button" data-mini-app-transfer hidden>Ergebnis in Anfrage übernehmen</button></p>',
    '</section>',
  ].join('\n');
}

/**
 * Rechenskript für Mini-Apps: keine Bibliothek, keine Cookies, kein Netz.
 * Rechnet mit `rsdMiniEval` (Spiegel von `evaluateMiniApp`). Die Schaltfläche
 * „Ergebnis in Anfrage übernehmen" erscheint nur, wenn die Seite ein
 * Nachrichtenfeld (`<input>` oder `<textarea>` mit `name="message"`) hat,
 * und schreibt dort nur auf Klick des Besuchers.
 */
function renderMiniAppScript(): string {
  return [
    '<script>',
    '(function(){',
    MINI_APP_EVAL_JS,
    'Array.prototype.forEach.call(document.querySelectorAll("[data-mini-app]"),function(box){',
    'var t;try{t=JSON.parse(box.getAttribute("data-mini-app"));}catch(e){return;}',
    'var form=box.querySelector("[data-mini-app-form]"),out=box.querySelector("[data-mini-app-output]"),dl=box.querySelector("[data-mini-app-lines]"),er=box.querySelector("[data-mini-app-errors]"),btn=box.querySelector("[data-mini-app-transfer]");',
    'if(!form||!out||!dl||!er)return;var last=null;',
    // Das Kontaktformular liefert `message` als <input> (renderForm), andere Formulare ggf. als <textarea>.
    'var msg=document.querySelector("textarea[name=message],input[name=message]");',
    'function upd(){var raw={};t.fields.forEach(function(f){var el=form.elements[f.id];if(el)raw[f.id]=el.value;});',
    'var r=rsdMiniEval(t,raw);while(dl.firstChild)dl.removeChild(dl.firstChild);',
    'if(!r.ok){last=null;out.textContent="\u2013";er.textContent=r.errors.map(function(x){return x.message;}).join(" \u00b7 ");if(btn)btn.hidden=true;return;}',
    'er.textContent="";out.textContent=r.primary.formatted;r.lines.forEach(function(l){var dt=document.createElement("dt");dt.textContent=l.label;var dd=document.createElement("dd");dd.textContent=l.formatted;dl.appendChild(dt);dl.appendChild(dd);});',
    'last=r;if(btn)btn.hidden=!msg;}',
    'form.addEventListener("input",upd);form.addEventListener("change",upd);form.addEventListener("submit",function(e){e.preventDefault();});',
    'if(btn&&msg){btn.addEventListener("click",function(){if(!last)return;var lines=[t.name+" (eigene Angaben, unverbindlich):"];',
    'last.lines.concat([last.primary]).forEach(function(l){lines.push("- "+l.label+": "+l.formatted);});',
    'var sep=msg.tagName==="TEXTAREA"?"\\n":"; ";msg.value=(msg.value?msg.value+(msg.tagName==="TEXTAREA"?"\\n\\n":"; "):"")+lines.join(sep);msg.focus();});}',
    'upd();});',
    '})();',
    '</script>',
  ].join('\n');
}

/**
 * Rechenskript für Preisrechner: ES5, keine Bibliothek, keine Cookies, kein
 * Netz. Rechnet mit den Cent-Werten aus `data-min`/`data-max` und derselben
 * Formatierung wie der Kern (`PRICE_FORMAT_JS`).
 */
function renderPriceCalculatorScript(): string {
  const maxHundredths = PRICE_CALCULATOR_LIMITS.quantityMax * 100;
  return [
    '<script>',
    '(function(){',
    PRICE_FORMAT_JS,
    `function rsdQty(v){v=String(v||"").trim().replace(",",".");if(!/^\\d{1,6}(\\.\\d{1,2})?$/.test(v))return null;var h=Math.round(Number(v)*100);return h>0&&h<=${maxHundredths}?h:null;}`,
    'Array.prototype.forEach.call(document.querySelectorAll("[data-price-calculator]"),function(box){',
    'var s=box.querySelector("[data-price-service]"),m=box.querySelector("[data-price-quantity]"),o=box.querySelector("[data-price-output]"),u=box.querySelector("[data-price-unit]");',
    'if(!s||!m||!o)return;',
    'function upd(){var opt=s.options[s.selectedIndex];if(!opt)return;if(u)u.textContent=opt.getAttribute("data-unit")||"";var h=rsdQty(m.value);',
    'if(h===null){o.textContent="Bitte eine g\\u00fcltige Menge angeben.";return;}',
    'o.textContent=rsdRange(Math.round(Number(opt.getAttribute("data-min"))*h/100),Math.round(Number(opt.getAttribute("data-max"))*h/100));}',
    's.addEventListener("change",upd);m.addEventListener("input",upd);',
    'var f=s.form;if(f){f.addEventListener("reset",function(){setTimeout(upd,0);});}',
    'upd();});',
    '})();',
    '</script>',
  ].join('\n');
}

/**
 * Skripte für angebundene Formulare: Turnstile (nur mit Site-Key) wird NICHT
 * beim Seitenaufruf geladen, sondern erst nach Klick auf die Schranke im
 * Formular (render=explicit). Dazu ein kleines Inline-Skript ohne Bibliothek und ohne
 * Cookies. Es sendet die Eingaben als JSON an `action`, setzt je Versuch
 * eine neue `nonce` (serverseitige Idempotenz) und zeigt die Rückmeldung an.
 * Ohne Skript sendet das Formular gewöhnlich (form-urlencoded) an `action`;
 * der Endpoint leitet dann auf die Seite zurück.
 */
function renderInboxScripts(inbox: InboxFormOptions): string {
  return [
    '<style>.inbox-hp{position:absolute;left:-10000px;top:auto;width:1px;height:1px;overflow:hidden}.inbox-status:empty{display:none}</style>',
    '<script>',
    '(function(){',
    'function nonce(){var a=new Uint8Array(18);crypto.getRandomValues(a);return Array.prototype.map.call(a,function(b){return ("0"+b.toString(16)).slice(-2);}).join("");}',
    // Turnstile erst nach Klick laden (Einwilligungsschranke, siehe renderForm).
    ...(inbox.turnstileSiteKey
      ? [
          `var TS_SRC=${JSON.stringify(TURNSTILE_SCRIPT_SRC_EXPLICIT)};`,
          'function loadTs(cb,fail){if(window.turnstile&&typeof window.turnstile.render==="function"){cb();return;}var s=document.querySelector("script[data-ts-loader]");if(!s){s=document.createElement("script");s.src=TS_SRC;s.async=true;s.setAttribute("data-ts-loader","");document.head.appendChild(s);}s.addEventListener("load",function(){cb();});s.addEventListener("error",function(){fail();});}',
          'Array.prototype.forEach.call(document.querySelectorAll("[data-inbox-turnstile]"),function(box){',
          'var b=box.querySelector("[data-turnstile-consent]");if(!b)return;',
          'b.addEventListener("click",function(){b.disabled=true;loadTs(function(){',
          'try{window.turnstile.render(box.querySelector(".inbox-ts-widget"),{sitekey:box.getAttribute("data-sitekey"),action:box.getAttribute("data-action")});b.hidden=true;}catch(e){b.disabled=false;}',
          '},function(){b.disabled=false;});});});',
        ]
      : []),
    'Array.prototype.forEach.call(document.querySelectorAll("form[data-site-inbox]"),function(f){',
    'f.addEventListener("submit",function(ev){',
    'ev.preventDefault();',
    'var st=f.querySelector("[data-inbox-status]");var btn=f.querySelector("button[type=submit]");',
    ...(inbox.turnstileSiteKey
      ? [
          'var ts=f.querySelector("[data-inbox-turnstile]");var tok=f.elements.namedItem("cf-turnstile-response");',
          'if(ts&&!(tok&&tok.value)){if(st){st.textContent="Bitte zuerst die Sicherheitsprüfung laden und abschließen.";}return;}',
        ]
      : []),
    'var n=f.elements.namedItem("nonce");if(n&&!n.value){n.value=nonce();}',
    'var body={};Array.prototype.forEach.call(f.elements,function(el){',
    'if(!el.name)return;if(el.type==="checkbox"){body[el.name]=!!el.checked;return;}',
    'if(typeof el.value==="string")body[el.name]=el.value;});',
    'if(btn){btn.disabled=true;}if(st){st.textContent="Wird gesendet …";}',
    'fetch(f.getAttribute("action"),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)})',
    '.then(function(r){return r.json().catch(function(){return {};}).then(function(j){return {ok:r.ok,json:j};});})',
    '.then(function(res){',
    'if(res.ok){f.reset();if(n){n.value="";}if(st){st.textContent="Vielen Dank – Ihre Anfrage ist eingegangen.";}if(btn){btn.disabled=false;}if(window.turnstile&&typeof window.turnstile.reset==="function"){try{window.turnstile.reset();}catch(e){}}return;}',
    'var code=res.json&&res.json.error&&res.json.error.code;',
    'var msg=code==="RATE_LIMITED"?"Zu viele Anfragen – bitte später erneut versuchen.":code==="VALIDATION"?"Bitte alle Felder ausfüllen und – falls verlangt – der Verarbeitung zustimmen.":code==="TURNSTILE_REQUIRED"||code==="TURNSTILE_FAILED"?"Die Sicherheitsprüfung ist fehlgeschlagen – bitte erneut versuchen.":"Senden derzeit nicht möglich.";',
    'if(n){n.value="";}if(st){st.textContent=msg;}if(btn){btn.disabled=false;}',
    'if(window.turnstile&&typeof window.turnstile.reset==="function"){try{window.turnstile.reset();}catch(e){}}',
    '}).catch(function(){if(st){st.textContent="Senden derzeit nicht möglich.";}if(btn){btn.disabled=false;}});',
    '});});',
    '})();',
    '</script>',
  ].filter((l) => l !== '').join('\n');
}

/**
 * Drittanbieter-Einbindung hinter einer Einwilligungsschranke.
 *
 * Entscheidend ist, was NICHT im Markup steht: kein iframe, kein src auf
 * den Fremd-Host. Der Host wird nur als `data-consent-src` hinterlegt und
 * erst nach erteilter Einwilligung per Skript nachgeladen. Damit kontaktiert
 * der bloße Seitenaufruf keinen Dritten (§ 25 Abs. 1 TDDDG).
 */
function renderConsentGate(id: string, block: SiteBlock, content: Record<string, unknown>): string {
  const hosts = block.thirdPartyHosts.join(' ');
  const category = escapeHtml(content.consentCategory ?? 'extern');

  return [
    `<section id="${id}" data-consent-required="${category}"${attr('data-consent-src', hosts)}>`,
    `<h2>${escapeHtml(content.heading ?? 'Externer Inhalt')}</h2>`,
    '<p>',
    `Dieser Inhalt wird von einem externen Anbieter geladen (${escapeHtml(hosts)}). `,
    'Er wird erst nach Ihrer Einwilligung übertragen.',
    '</p>',
    `<button type="button" data-consent-accept="${category}">Inhalt laden</button>`,
    '</section>',
  ].join('\n');
}

// ─────────────────────────────────────────────────────────────────────
// Kopfbereich
// ─────────────────────────────────────────────────────────────────────

function renderStructuredData(blueprint: SiteBlueprint, page: SitePage, options: RenderOptions): string {
  if (page.path !== '/') return '';
  if (blueprint.seo.structuredDataType.trim() === '') return '';

  const data: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': blueprint.seo.structuredDataType,
    name: blueprint.seo.siteName,
    description: blueprint.seo.defaultDescription,
  };
  if (options.baseUrl) data.url = options.baseUrl;
  if (blueprint.seo.locality) {
    data.address = { '@type': 'PostalAddress', addressLocality: blueprint.seo.locality };
  }

  return `<script type="application/ld+json">${jsonLdPayload(data)}</script>`;
}

// ─────────────────────────────────────────────────────────────────────
// Hilfsfunktionen
// ─────────────────────────────────────────────────────────────────────

/** Erste Überschrift der Seite wird H1, alle weiteren H2. */
function headingTag(state: RenderState): string {
  if (state.h1Used) return 'h2';
  state.h1Used = true;
  return 'h1';
}

function canonicalUrl(path: string, baseUrl?: string): string {
  if (!baseUrl) return escapeHtml(path);
  try {
    return escapeHtml(new URL(path, baseUrl).toString());
  } catch {
    return escapeHtml(path);
  }
}

const FIELD_LABELS: Readonly<Record<string, string>> = Object.freeze({
  name: 'Name',
  email: 'E-Mail-Adresse',
  phone: 'Telefonnummer',
  message: 'Ihre Nachricht',
  slot: 'Wunschtermin',
});

function fieldLabel(field: string): string {
  return FIELD_LABELS[field] ?? field;
}

function fieldType(field: string): string {
  switch (field) {
    case 'email': return 'email';
    case 'phone': return 'tel';
    case 'slot': return 'datetime-local';
    default: return 'text';
  }
}

const LEGAL_HEADINGS: Readonly<Record<string, string>> = Object.freeze({
  'legal:impressum': 'Impressum',
  'legal:privacy-policy': 'Datenschutzerklärung',
  'legal:accessibility-statement': 'Erklärung zur Barrierefreiheit',
  'legal:terms': 'Allgemeine Geschäftsbedingungen',
  'legal:withdrawal': 'Widerrufsbelehrung',
});

function legalHeading(ref: unknown): string {
  return LEGAL_HEADINGS[String(ref)] ?? 'Rechtliche Hinweise';
}

/**
 * Prüft die Betonung des Titelbereichs gegen die erlaubten Werte.
 *
 * `undefined` heisst „kein Attribut" — damit bleibt das Markup jedes
 * Blueprints ohne Angabe unverändert.
 */
function heroEmphasis(value: unknown): string | undefined {
  return value === 'tall' || value === 'compact' ? value : undefined;
}

