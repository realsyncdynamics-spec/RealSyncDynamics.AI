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
import { renderThemeCss } from './theme.ts';
import { renderPresentationCss, type PresentationLevel } from './presentation.ts';
import { AI_IMAGE_LABEL, DIGITAL_SOURCE_TYPE_TRAINED, cleanGeneratedMedia } from '../blueprint/media.ts';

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
  const title = escapeHtml(documentTitle(blueprint, page));
  const description = escapeHtml(page.description || blueprint.seo.defaultDescription);
  const canonical = canonicalUrl(page.path, options.baseUrl);

  // Genau eine H1 je Seite: der erste Block, der eine Überschrift führen
  // darf, bekommt sie — alle weiteren rendern H2. Ohne diese Buchführung
  // erzeugt eine Seite mit Hero UND Services zwei H1.
  const state: RenderState = { h1Used: false };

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
    page.path === '/kontakt' ? `<meta property="og:title" content="${title}">` : '',
    page.path === '/kontakt' ? `<meta property="og:description" content="${description}">` : '',
    page.path === '/kontakt' ? '<meta property="og:type" content="website">' : '',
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
    '</head>',
    '<body>',
    // Sprungmarke zum Inhalt (WCAG 2.2 — 2.4.1).
    '<a class="skip-link" href="#inhalt">Zum Inhalt springen</a>',
    body,
    '</body>',
    '</html>',
  ].filter((line) => line !== '').join('\n');
}

interface RenderState {
  h1Used: boolean;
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
      const cta = content.primaryCta as { label?: unknown; href?: unknown } | undefined;
      const ctaHref = cta ? safeUrl(cta.href) : null;

      // `data-emphasis` steuert die Höhe des Heroes in der Layoutschicht.
      // Der Wert stammt aus einer festen Liste, nicht aus dem Blueprint:
      // Er landet als Attribut im ausgelieferten HTML, und was dort landet,
      // wird nicht durchgereicht.
      // Fehlt es (Default), ist die Ausgabe unverändert — das Attribut wird
      // nur gesetzt, wenn der Blueprint es tatsächlich führt.
      return [
        `<section id="${id}"${attr('data-emphasis', heroEmphasis(content.emphasis))}>`,
        `<${heading}>${escapeHtml(content.headline ?? blueprint.name)}</${heading}>`,
        content.subline ? `<p>${escapeHtml(content.subline)}</p>` : '',
        renderHeroMedia(media),
        ctaHref ? `<a href="${ctaHref}">${escapeHtml(cta?.label ?? 'Kontakt')}</a>` : '',
        '</section>',
      ].filter((l) => l !== '').join('\n');
    }

    case 'services':
    case 'features': {
      const items = Array.isArray(content.items) ? content.items : [];
      // Eine Überschrift ohne Belege wäre eine Behauptung. Der Block bleibt
      // im Blueprint, damit die Prüfung ihn sehen kann, und fehlt in der Seite.
      if (items.length === 0) return '';
      const heading = headingTag(state);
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
      const members = Array.isArray(content.members) ? content.members : [];
      if (members.length === 0) return '';
      const heading = headingTag(state);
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
      const items = Array.isArray(content.items) ? content.items : [];
      const answered = items.filter((item) => (item as { answer?: unknown }).answer);
      if (answered.length === 0) return '';
      const heading = headingTag(state);
      return [
        `<section id="${id}">`,
        `<${heading}>${escapeHtml(content.heading ?? 'Häufige Fragen')}</${heading}>`,
        ...answered.map((item) => {
            const entry = item as { question?: unknown; answer?: unknown };
            return `<details><summary>${escapeHtml(entry.question)}</summary><p>${escapeHtml(entry.answer)}</p></details>`;
          }),
        '</section>',
      ].join('\n');
    }

    case 'contact-form':
    case 'booking':
      return renderForm(id, content, headingTag(state));

    case 'map':
      return renderConsentGate(id, block, content);

    case 'cta': {
      const href = safeUrl(content.href);
      const headline = typeof content.headline === 'string' ? content.headline.trim() : '';
      const explicit = typeof content.label === 'string' ? content.label.trim() : '';
      const linkText = explicit || headline || 'Kontakt';
      // Ohne eigene Beschriftung ist die Überschrift der Link. Beides wäre derselbe Satz zweimal.
      const showHeading = explicit !== '' && headline !== '' && headline !== explicit;
      return [
        `<section id="${id}">`,
        showHeading ? `<h2>${escapeHtml(headline)}</h2>` : '',
        href ? `<a href="${href}">${escapeHtml(linkText)}</a>` : '',
        '</section>',
      ].filter((line) => line !== '').join('\n');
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

function renderForm(id: string, content: Record<string, unknown>, heading: string): string {
  const fields = Array.isArray(content.fields) ? content.fields : [];
  const privacyHref = safeUrl(content.privacyHref);

  return [
    `<section id="${id}">`,
    `<${heading}>${escapeHtml(content.heading ?? 'Kontakt')}</${heading}>`,
    typeof content.intro === 'string' && content.intro.trim() !== ''
      ? `<p>${escapeHtml(content.intro)}</p>`
      : '',
    renderLocalFacts(content.local),
    `<form method="post"${attr('data-legal-basis', content.legalBasis)}>`,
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
    '<button type="submit">Absenden</button>',
    '</form>',
    '</section>',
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

function documentTitle(blueprint: SiteBlueprint, page: SitePage): string {
  if (page.path === '/') return blueprint.seo.defaultTitle;
  if (page.path === '/kontakt') {
    return blueprint.seo.locality
      ? `Kontakt — ${blueprint.name} in ${blueprint.seo.locality}`
      : `Kontakt — ${blueprint.name}`;
  }
  return `${page.title} — ${blueprint.name}`;
}

function renderStructuredData(blueprint: SiteBlueprint, page: SitePage, options: RenderOptions): string {
  if (page.path === '/kontakt') return contactStructuredData(blueprint, page, options);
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

function contactStructuredData(blueprint: SiteBlueprint, page: SitePage, options: RenderOptions): string {
  const organization: Record<string, unknown> = {
    '@type': blueprint.seo.structuredDataType || 'Organization',
    name: blueprint.seo.siteName,
  };
  const address = postalAddress(blueprint.seo.locality, page);
  if (address) organization.address = address;
  const telephone = localValue(page, 'telephone');
  const hours = localValue(page, 'openingHours');
  if (telephone) organization.telephone = telephone;
  if (hours) organization.openingHours = hours;
  if (organization['@type'] === 'Organization' && (address?.streetAddress || telephone || hours)) {
    organization['@type'] = 'LocalBusiness';
  }
  const data: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'ContactPage',
    name: documentTitle(blueprint, page),
    description: page.description || blueprint.seo.defaultDescription,
    mainEntity: organization,
  };
  if (options.baseUrl) {
    try {
      data.url = new URL(page.path, options.baseUrl).toString();
    } catch {
      // Ohne gültige Basis bleibt die Adresse weg. Eine erfundene Domain wäre falsch.
    }
  }
  return `<script type="application/ld+json">${jsonLdPayload(data)}</script>`;
}

// ─────────────────────────────────────────────────────────────────────
// Hilfsfunktionen
// ─────────────────────────────────────────────────────────────────────

function localValue(page: SitePage, key: string): string | null {
  const form = page.blocks.find((block) => block.kind === 'contact-form');
  const local = form?.content.local;
  if (!local || typeof local !== 'object') return null;
  const value = (local as Record<string, unknown>)[key];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function postalAddress(locality: string | null, page: SitePage): Record<string, unknown> | null {
  const street = localValue(page, 'street');
  const postal = localValue(page, 'postalCode');
  if (!locality && !street && !postal) return null;
  const address: Record<string, unknown> = { '@type': 'PostalAddress' };
  if (street) address.streetAddress = street;
  if (postal) address.postalCode = postal;
  if (locality) address.addressLocality = locality;
  return address;
}

function renderLocalFacts(local: unknown): string {
  if (!local || typeof local !== 'object') return '';
  const read = (key: string) => {
    const value = (local as Record<string, unknown>)[key];
    return typeof value === 'string' ? value.trim() : '';
  };
  const street = read('street');
  const postal = read('postalCode');
  const phone = read('telephone');
  const hours = read('openingHours');
  const city = [postal, read('locality')].filter(Boolean).join(' ');
  const lines = [
    street ? `<p>${escapeHtml(street)}</p>` : '',
    city ? `<p>${escapeHtml(city)}</p>` : '',
    phone ? `<p><a href="${escapeHtml(phoneHref(phone))}">${escapeHtml(phone)}</a></p>` : '',
    hours ? `<p>Öffnungszeiten: ${escapeHtml(hours)}</p>` : '',
  ].filter(Boolean);
  return lines.length > 0 ? `<address>${lines.join('')}</address>` : '';
}

function phoneHref(phone: string): string {
  const compact = phone.replace(/[^\d+]/g, '');
  return compact.startsWith('+') || compact.startsWith('0') ? `tel:${compact}` : `tel:${compact}`;
}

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
