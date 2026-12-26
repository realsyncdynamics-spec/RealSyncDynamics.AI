import { escapeHtml } from './escape.ts';
import { galleryArtwork } from './galleryArtwork.ts';

// Only first-party, versioned concept assets; never read URLs from a blueprint.
const SCENES = [
  { key: 'rennwerk', title: 'Ankommen', alt: 'Fiktiver Salon am Waldrand im Abendlicht', text: 'Der erste Eindruck: Licht, Architektur und Umgebung.' },
  { key: 'rennwerk-interior', title: 'Eintreten', alt: 'Fiktiver Saloninnenraum mit warm beleuchteten Spiegeln', text: 'Raum und Atmosphäre geben der Marke einen eigenen Charakter.' },
  { key: 'rennwerk-craft', title: 'Erleben', alt: 'Inszenierte KI-Visualisierung präziser Barber-Handarbeit', text: 'Handwerk und Details im Mittelpunkt.' },
] as const;

export const WALK_IN_LABEL = 'KI-generierte Konzeptvisualisierung · keine reale Betriebsaufnahme';

/** Render a bounded three-scene scroll story. IDs and content are escaped,
 * source bytes come solely from the existing static gallery registry. */
export function renderGalleryWalkIn(blockId: string): string {
  // Avoid the native renderer's [id*="--hero--"] selector on nested scenes.
  const anchorRoot = escapeHtml(blockId.replaceAll('--', '_'));
  const anchors = SCENES.map((_, i) => `walk-in-${anchorRoot}-${i + 1}`);
  return [
    '<div data-cinematic-walk-in aria-label="Walk-In · Konzept-Rundgang">',
    '<h2 class="walk-in-title">Drei Szenen, eine Geschichte.</h2>',
    '<p class="walk-in-notice">' + WALK_IN_LABEL + '.</p>',
    '<nav aria-label="Szenen">',
    ...SCENES.map((scene, i) => `<a href="#${anchors[i]}">${scene.title}</a>`),
    '</nav>',
    ...SCENES.map((scene, i) => [
      `<article id="${anchors[i]}" class="walk-in-scene">`,
      `<figure data-ai-generated="true"><div class="walk-in-frame"><img src="${galleryArtwork[scene.key]}" width="1200" height="675" alt="${scene.alt}" loading="${i === 0 ? 'eager' : 'lazy'}" decoding="async"></div>`,
      '<figcaption data-ai-label>' + WALK_IN_LABEL + '</figcaption></figure>',
      `<div class="walk-in-copy"><h3>${scene.title}</h3><p>${scene.text}</p></div>`,
      '</article>',
    ].join('')),
    '</div>',
  ].join('\n');
}

/** Default/static fallback is usable without script or scroll animation.
 * Use animation only if the browser implements view timelines and the user
 * has not requested reduced motion. The editor uses the same static layout. */
export function renderGalleryWalkInCss(motion = true): string {
  return [
    '[data-hero-walk-in]{display:block!important;max-width:none!important;margin:0!important;padding:clamp(2rem,4vw,4rem) clamp(1rem,5vw,5rem)!important;overflow:clip!important;}',
    '[data-hero-walk-in]>h1,[data-hero-walk-in]>h2{max-width:22ch!important;font-size:clamp(2.4rem,6vw,5rem)!important;line-height:1.04!important;margin:0 auto 1rem!important;text-align:center;}',
    '[data-hero-walk-in]>p{max-width:66ch!important;margin:0 auto 1.5rem!important;text-align:center;}',
    '[data-hero-walk-in]>a{display:table!important;margin:1.5rem auto 0!important;}',
    '[data-cinematic-walk-in]{max-width:1180px!important;margin:1.5rem auto!important;}',
    '[data-cinematic-walk-in] .walk-in-title{font-size:clamp(1.3rem,2.1vw,1.9rem);text-align:center;margin:0 auto .35rem;}',
    '[data-cinematic-walk-in] .walk-in-notice{margin:0 auto .8rem;text-align:center;font-size:.95rem;}',
    '[data-cinematic-walk-in] nav{display:flex;flex-wrap:wrap;justify-content:center;gap:.65rem;margin:0 0 1.2rem;}',
    '[data-cinematic-walk-in] nav a{padding:.65rem 1rem;border:1px solid var(--accent);text-decoration:none;font-weight:600;}',
    '[data-cinematic-walk-in] nav a:focus-visible{outline:2px solid var(--accent);outline-offset:3px;}',
    '[data-cinematic-walk-in] .walk-in-scene{position:relative;display:grid;grid-template-columns:1fr;gap:0;margin:0 0 clamp(2.5rem,6vw,5rem);scroll-margin-top:6rem;min-width:0;}',
    '[data-cinematic-walk-in] figure{margin:0!important;min-width:0;max-width:none!important;}',
    '[data-cinematic-walk-in] .walk-in-frame{overflow:hidden;aspect-ratio:16/9;background:#171410;}',
    '[data-cinematic-walk-in] .walk-in-frame img{display:block;width:100%!important;height:100%!important;max-width:none!important;object-fit:cover;aspect-ratio:auto!important;}',
    '[data-cinematic-walk-in] figcaption{font-size:.875rem;line-height:1.4;padding:.6rem 0;}',
    '[data-cinematic-walk-in] .walk-in-copy{padding:1rem 0;max-width:54ch;}',
    '[data-cinematic-walk-in] .walk-in-copy h3{margin:0 0 .4rem;font-size:clamp(1.7rem,3vw,2.7rem);font-family:var(--font-display);color:var(--foreground);}',
    '[data-cinematic-walk-in] .walk-in-copy p{margin:0;}',
    '@media(max-width:600px){[data-cinematic-walk-in] .walk-in-frame{aspect-ratio:4/3;}[data-cinematic-walk-in] nav a{flex:1;text-align:center;padding:.65rem .35rem;}}',
    motion ? '@supports(animation-timeline:view()){ @media(prefers-reduced-motion:no-preference){ @keyframes rsd-walk-in-drift{from{transform:scale(1.06) translateY(1%);}to{transform:scale(1) translateY(0);}} [data-cinematic-walk-in] .walk-in-frame img{animation:rsd-walk-in-drift linear both;animation-timeline:view();animation-range:entry 0% exit 100%;}}}' : '',
    '@media(prefers-reduced-motion:reduce){[data-cinematic-walk-in] *{animation:none!important;transition:none!important;scroll-behavior:auto!important;}}',
  ].filter(Boolean).join('');
}
