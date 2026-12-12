// 3D-Bühne (`scene3d`) — Ausgabe für die veröffentlichte Seite.
//
// ## Warum die ausgelieferte Seite ein Standbild zeigt
//
// Veröffentlichte SiteOS-Seiten sind statisches HTML ohne Skript: Die
// Vorschau läuft unter `script-src 'none'` und `img-src data:`
// (`src/lib/preview-sandbox.ts`), das Artefakt besteht nur aus HTML-Dateien
// (`deploy/artifact.ts`). Eine WebGL-Szene bräuchte ein Skript und einen
// eigenen Datei-Typ im Bündel — beides ein Umbau der Auslieferung.
//
// Die Bühne wird deshalb als **prozedurales Inline-SVG** ausgeliefert: eine
// isometrische Szene je Welt, gefärbt über CSS-Variablen, die aus den
// geprüften Farben des Blocks stammen. Kein Request, kein Skript, keine
// externe Quelle; eine leichte Schwebebewegung kommt aus CSS und entfällt
// bei `prefers-reduced-motion`. Die Seite ist damit ohne WebGL und ohne
// JavaScript vollständig nutzbar — Überschrift, Text und Schaltfläche sind
// normales HTML. Die interaktive three.js-Szene gibt es nur im Editor
// (`src/features/siteos/editor/scene3d/`), nachgeladen und abschaltbar.
//
// Byte-Stabilität: Das Stylesheet der Bühne steht nur im Kopf von Seiten,
// die eine Bühne führen. Seiten ohne `scene3d` bleiben byte-gleich.

import type { SiteBlock } from '../types.ts';
import { escapeHtml, safeUrl } from './escape.ts';
import { resolveScene3dPalette, scene3dWorld, type Scene3dWorld } from '../blueprint/scene3d.ts';

/** Markup einer Bühne. `heading` kommt aus der H1-Buchführung des Renderers. */
export function renderScene3dSection(block: SiteBlock, heading: string, fallbackHeadline: string): string {
  const content = block.content as Record<string, unknown>;
  const world = scene3dWorld(content.world);
  const palette = resolveScene3dPalette(world, content.colors);
  const cta = content.primaryCta as { label?: unknown; href?: unknown } | undefined;
  const ctaHref = cta ? safeUrl(cta.href) : null;
  const ctaLabel = typeof cta?.label === 'string' && cta.label.trim() !== '' ? cta.label : world.defaults.ctaLabel;
  const headline = typeof content.headline === 'string' && content.headline.trim() !== '' ? content.headline : fallbackHeadline;

  // Alle Werte im style-Attribut sind `#rrggbb` aus `resolveScene3dPalette`
  // — geprüft, nicht escaped (CSS kennt kein Escaping, siehe theme.ts).
  const style = [
    `--s3d-bg:${palette.background}`,
    `--s3d-ink:${palette.ink}`,
    `--s3d-accent:${palette.accent}`,
    `--s3d-accent-ink:${palette.accentInk}`,
    `--s3d-glow:${palette.glow}`,
  ].join(';');

  return [
    `<section id="${escapeHtml(block.id)}" data-scene3d="${world.id}" data-scene3d-mode="${palette.mode}" style="${style}">`,
    `<div class="s3d-stage" aria-hidden="true">${renderScene3dStill(world.id, block.id)}</div>`,
    '<div class="s3d-copy">',
    content.eyebrow ? `<p class="s3d-eyebrow">${escapeHtml(content.eyebrow)}</p>` : '',
    `<${heading}>${escapeHtml(headline)}</${heading}>`,
    content.subline ? `<p>${escapeHtml(content.subline)}</p>` : '',
    // `safeUrl` liefert den Wert bereits escaped.
    ctaHref ? `<a class="s3d-cta" href="${ctaHref}">${escapeHtml(ctaLabel)}</a>` : '',
    '</div>',
    '</section>',
  ].filter((line) => line !== '').join('\n');
}

// ─────────────────────────────────────────────────────────────────────
// Standbild
// ─────────────────────────────────────────────────────────────────────

type Pt = readonly [number, number];

const R: Pt = [0.866, 0.5];
const L: Pt = [-0.866, 0.5];

const add = (p: Pt, v: Pt, k: number): Pt => [p[0] + v[0] * k, p[1] + v[1] * k];
const down = (p: Pt, h: number): Pt => [p[0], p[1] + h];
const poly = (pts: Pt[], cls: string): string =>
  `<polygon class="${cls}" points="${pts.map(([x, y]) => `${Math.round(x)},${Math.round(y)}`).join(' ')}"/>`;

/**
 * Isometrischer Quader. `top` ist die hintere obere Ecke; `w` läuft nach
 * rechts unten, `d` nach links unten, `h` ist die Höhe.
 */
function isoBox(top: Pt, w: number, d: number, h: number, grain = 0): string {
  const a = top;
  const b = add(a, R, w);
  const c = add(b, L, d);
  const e = add(a, L, d);
  const parts = [
    poly([a, b, c, e], 's3d-f1'),
    poly([e, c, down(c, h), down(e, h)], 's3d-f3'),
    poly([c, b, down(b, h), down(c, h)], 's3d-f2'),
  ];
  // Maserung: Linien längs der Oberseite.
  for (let i = 1; i <= grain; i += 1) {
    const s = add(a, L, (d / (grain + 1)) * i);
    const t = add(s, R, w);
    parts.push(`<line class="s3d-ln" x1="${Math.round(s[0])}" y1="${Math.round(s[1])}" x2="${Math.round(t[0])}" y2="${Math.round(t[1])}"/>`);
  }
  return parts.join('');
}

/** Rautenfläche (Boden, Tisch). */
function isoPlane(top: Pt, w: number, d: number, cls: string): string {
  const b = add(top, R, w);
  return poly([top, b, add(b, L, d), add(top, L, d)], cls);
}

function wineGlass(x: number, y: number, s: number): string {
  // Kelch, Stiel, Fuß — als Pfade, gefüllt mit Akzent (Wein) und Glaskante.
  const bowl = `M${x - 34 * s},${y} C${x - 38 * s},${y + 70 * s} ${x + 38 * s},${y + 70 * s} ${x + 34 * s},${y} Z`;
  const wine = `M${x - 30 * s},${y + 28 * s} C${x - 26 * s},${y + 66 * s} ${x + 26 * s},${y + 66 * s} ${x + 30 * s},${y + 28 * s} Z`;
  return [
    `<path class="s3d-glass" d="${bowl}"/>`,
    `<path class="s3d-f2" d="${wine}"/>`,
    `<rect class="s3d-glass" x="${x - 2 * s}" y="${y + 58 * s}" width="${4 * s}" height="${70 * s}"/>`,
    `<ellipse class="s3d-glass" cx="${x}" cy="${y + 130 * s}" rx="${30 * s}" ry="${7 * s}"/>`,
  ].join('');
}

function sphere(cx: number, cy: number, r: number, gradientId: string): string {
  return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#${gradientId})"/>`;
}

/**
 * Prozedurales Standbild einer Welt. Rein dekorativ (`aria-hidden` am
 * Container), Farben ausschließlich über Klassen und CSS-Variablen. IDs der
 * Verläufe tragen die Block-ID, damit zwei Bühnen auf einer Seite sich nicht
 * gegenseitig die Verläufe überschreiben.
 */
export function renderScene3dStill(world: Scene3dWorld, blockId: string): string {
  const uid = `s3d-${blockId.replace(/[^a-zA-Z0-9-]/g, '')}`;
  const defs = [
    '<defs>',
    `<radialGradient id="${uid}-glow" cx="0.8" cy="0.1" r="0.75"><stop offset="0" class="s3d-glow-stop" stop-opacity=".75"/><stop offset="1" class="s3d-glow-stop" stop-opacity="0"/></radialGradient>`,
    `<radialGradient id="${uid}-orb" cx="0.35" cy="0.3" r="0.75"><stop offset="0" class="s3d-glow-stop"/><stop offset="1" class="s3d-accent-stop"/></radialGradient>`,
    '</defs>',
    `<rect width="1200" height="800" fill="url(#${uid}-glow)"/>`,
  ].join('');

  let body: string;
  switch (world) {
    case 'gastro':
      body = [
        // Tisch, Kerze, zwei Gläser, Lichtpunkte.
        isoPlane([860, 470], 380, 380, 's3d-floor'),
        '<g class="s3d-float">',
        '<circle class="s3d-bokeh" cx="980" cy="180" r="46"/>',
        '<circle class="s3d-bokeh" cx="1110" cy="300" r="28"/>',
        '<circle class="s3d-bokeh" cx="760" cy="250" r="20"/>',
        '</g>',
        wineGlass(830, 420, 1.6),
        wineGlass(1000, 470, 1.35),
        '<rect class="s3d-f1" x="905" y="520" width="34" height="110"/>',
        '<ellipse class="s3d-flame" cx="922" cy="500" rx="12" ry="26"/>',
      ].join('');
      break;

    case 'gesundheit':
      body = [
        // Lichtbahnen, ruhige Flächen, schwebende Kugeln.
        '<polygon class="s3d-beam" points="760,0 900,0 1200,520 1200,760"/>',
        '<polygon class="s3d-beam" points="960,0 1040,0 1200,280 1200,420"/>',
        isoPlane([900, 470], 340, 340, 's3d-floor'),
        isoBox([900, 430], 220, 160, 46),
        isoBox([900, 360], 150, 110, 36),
        '<g class="s3d-float">',
        sphere(1040, 240, 70, `${uid}-orb`),
        sphere(790, 300, 38, `${uid}-orb`),
        '</g>',
      ].join('');
      break;

    case 'handwerk':
    default:
      body = [
        // Werkbank mit gestapelten Bohlen, Werkstattlicht von rechts oben.
        isoPlane([880, 480], 360, 360, 's3d-floor'),
        isoBox([880, 400], 300, 150, 60, 4),
        isoBox([905, 320], 240, 110, 52, 3),
        '<g class="s3d-float">',
        isoBox([930, 210], 170, 80, 44, 2),
        '</g>',
      ].join('');
  }

  return `<svg viewBox="0 0 1200 800" preserveAspectRatio="xMaxYMid slice" focusable="false">${defs}${body}</svg>`;
}

// ─────────────────────────────────────────────────────────────────────
// Stylesheet
// ─────────────────────────────────────────────────────────────────────

/**
 * Stylesheet der Bühne. Unabhängig vom Theme: Die Bühne bringt ihre Farben
 * im eigenen `style`-Attribut mit. Selektoren sind auf `section[data-scene3d]`
 * begrenzt und schlagen die Strukturregeln der Layoutschicht über Spezifität,
 * nicht über `!important`.
 */
export function renderScene3dCss(): string {
  const S = 'section[data-scene3d]';
  return [
    `${S}{position:relative;overflow:hidden;display:flex;align-items:flex-end;`,
    'min-height:clamp(26rem,70vh,40rem);margin:0 0 1.5rem;',
    'padding:clamp(2rem,6vw,4.5rem) clamp(1.25rem,5vw,3rem);',
    'background:linear-gradient(165deg,var(--s3d-bg),color-mix(in srgb,var(--s3d-bg) 55%,#000));',
    'color:var(--s3d-ink);border-radius:var(--radius,0);}',
    `${S}[data-scene3d-mode="light"]{background:linear-gradient(180deg,var(--s3d-bg),color-mix(in srgb,var(--s3d-bg) 80%,var(--s3d-accent)));}`,
    // Lesefläche hinter dem Text, über dem Standbild.
    `${S}::before{content:"";position:absolute;inset:0;z-index:1;pointer-events:none;`,
    'background:linear-gradient(90deg,color-mix(in srgb,var(--s3d-bg) 90%,transparent) 0%,',
    'color-mix(in srgb,var(--s3d-bg) 55%,transparent) 45%,transparent 75%);}',
    `${S}>.s3d-stage{position:absolute;inset:0;z-index:0;max-width:none;margin:0;}`,
    `${S}>.s3d-stage>svg,${S}>.s3d-stage>canvas{display:block;width:100%;height:100%;}`,
    `${S}>.s3d-copy{position:relative;z-index:2;max-width:36rem;margin:0;}`,
    `${S} h1,${S} h2{color:var(--s3d-ink);font-size:clamp(2.1rem,5.5vw,3.9rem);line-height:1.05;margin:.35em 0 .4em;}`,
    `${S} p{color:var(--s3d-ink);max-width:52ch;}`,
    `${S} .s3d-eyebrow{margin:0;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;`,
    'font-size:.78rem;letter-spacing:.14em;text-transform:uppercase;}',
    `${S} .s3d-cta{display:inline-block;margin-top:1rem;padding:.85rem 1.4rem;font-weight:600;`,
    'text-decoration:none;background:var(--s3d-accent);color:var(--s3d-accent-ink);border-radius:var(--radius,0);}',
    `${S} .s3d-cta:focus-visible{outline:3px solid var(--s3d-ink);outline-offset:3px;}`,
    // Flächen der Szene.
    `${S} .s3d-f1{fill:color-mix(in srgb,var(--s3d-accent) 78%,#fff);}`,
    `${S} .s3d-f2{fill:var(--s3d-accent);}`,
    `${S} .s3d-f3{fill:color-mix(in srgb,var(--s3d-accent) 55%,#000);}`,
    `${S} .s3d-ln{stroke:color-mix(in srgb,var(--s3d-accent) 45%,#000);stroke-width:2;opacity:.45;}`,
    `${S} .s3d-floor{fill:color-mix(in srgb,var(--s3d-bg) 72%,#000);opacity:.55;}`,
    `${S}[data-scene3d-mode="light"] .s3d-floor{fill:color-mix(in srgb,var(--s3d-bg) 80%,var(--s3d-accent));opacity:.7;}`,
    `${S} .s3d-glass{fill:color-mix(in srgb,var(--s3d-ink) 14%,transparent);stroke:var(--s3d-ink);stroke-width:2;stroke-opacity:.55;}`,
    `${S} .s3d-flame{fill:var(--s3d-glow);}`,
    `${S} .s3d-bokeh{fill:var(--s3d-glow);opacity:.22;}`,
    `${S} .s3d-beam{fill:#fff;opacity:.35;}`,
    `${S} .s3d-glow-stop{stop-color:var(--s3d-glow);}`,
    `${S} .s3d-accent-stop{stop-color:var(--s3d-accent);}`,
    '@keyframes s3dFloat{from{transform:translateY(0);}to{transform:translateY(-14px);}}',
    `${S} .s3d-float{animation:s3dFloat 7s ease-in-out infinite alternate;}`,
    // Schmale Ansicht: Text unten, Lesefläche von unten.
    `@media (max-width:640px){${S}::before{background:linear-gradient(0deg,`,
    'color-mix(in srgb,var(--s3d-bg) 94%,transparent) 0%,color-mix(in srgb,var(--s3d-bg) 70%,transparent) 55%,transparent 85%);}}',
    // Bewegung nur ohne Abbestellung (WCAG 2.3.3) — zusätzlich zur
    // globalen Regel im Theme, damit sie auch in der Editor-Leinwand greift.
    `@media (prefers-reduced-motion:reduce){${S} .s3d-float{animation:none;}}`,
  ].join('');
}
