import type { SiteBlueprint } from '../types.ts';

// Fixed first-party examples shared by the public gallery and the builder.
export const galleryPresets = [
  { id: 'aurum', name: 'Aurum', industry: 'Immobilien', headline: 'Wohnen mit Weitblick.', description: 'Architektur im Abendlicht für Makler und Bauträger.', surface: '#22191c', accent: '#eac29a', serif: true },
  { id: 'ignite', name: 'Ignite', industry: 'SaaS', headline: 'Ship schneller.', description: 'Leuchtende Produktoberflächen für Software und Start-ups.', surface: '#081627', accent: '#75d9ff', serif: false },
  { id: 'kinetik', name: 'Kinetik', industry: 'Fitness', headline: 'Mehr Puls.', description: 'Kraftvolle Kontraste für Studios und Coaches.', surface: '#16190b', accent: '#dafa58', serif: false },
  { id: 'paragraf', name: 'Paragraf', industry: 'Recht', headline: 'Recht mit Klarheit.', description: 'Warmes Bibliothekslicht und klare Leistungen für Kanzleien.', surface: '#241910', accent: '#ebc893', serif: true },
  { id: 'torque', name: 'Torque', industry: 'Auto', headline: 'Fahrfreude, live.', description: 'Showroom-Licht und spiegelnder Lack für Autohäuser.', surface: '#111519', accent: '#ff9fa4', serif: false },
  { id: 'salon-nuance', name: 'Salon Nuance', industry: 'Beauty', headline: 'Schnitt mit Charakter.', description: 'Warmes Spiegellicht und sanfte Töne für Salons.', surface: '#402b29', accent: '#ffcab6', serif: true },
  { id: 'praxis-lumen', name: 'Praxis Lumen', industry: 'Gesundheit', headline: 'Ruhe beginnt hier.', description: 'Lichte Räume und ruhige Typografie für Praxen.', surface: '#173938', accent: '#cde9d6', serif: false },
  { id: 'terroir', name: 'Terroir', industry: 'Restaurant', headline: 'Abende, die bleiben.', description: 'Kerzenlicht und Burgundertöne für die Gastronomie.', surface: '#30151d', accent: '#edc0ae', serif: true },
  { id: 'atelier', name: 'Atelier', industry: 'Handwerk', headline: 'Holz mit Haltung.', description: 'Material und Maßanfertigungen aus der Werkstatt.', surface: '#241d16', accent: '#e3b075', serif: true },
  { id: 'rennwerk', name: 'Rennwerk Walk-In', industry: 'Barbershop', headline: 'Ein Ort mit Charakter.', description: 'Fiktives Barbershop-Konzept: Außenansicht, Salon und Handwerk als drei KI-visualisierte Szenen.', surface: '#171410', accent: '#D9AF77', serif: true },
] as const;

export type GalleryPreset = typeof galleryPresets[number];

export function galleryPreset(id: string | null) {
  return galleryPresets.find(preset => preset.id === id);
}

export function galleryBrief(preset: GalleryPreset, brief: string) {
  return brief.trim() + '\n[RealSync-Vorlage: ' + preset.id + ']';
}

export function readGalleryBrief(input: string) {
  const marker = /\n\[RealSync-Vorlage: ([a-z-]+)\]$/.exec(input);
  const preset = galleryPreset(marker?.[1] ?? null);
  return { preset, brief: preset && marker ? input.slice(0, marker.index) : input };
}

/** Apply one first-party preset through the existing SiteOS path.
 * Customer copy, compliance, forms and provenance remain owned by SiteOS. */
export function applyGalleryPreset(blueprint: SiteBlueprint, preset: GalleryPreset): SiteBlueprint {
  const theme = { ...blueprint.theme, mode: 'dark' as const, surface: preset.surface,
    accent: preset.accent, foreground: '#faf8f4',
    fontDisplay: preset.serif ? 'Georgia, serif' : 'system-ui, sans-serif' };
  const pages = blueprint.pages.map(page => {
    if (page.path !== '/') return page;
    const index = page.blocks.findIndex(block => block.kind === 'hero');
    if (index < 0) return page;
    return { ...page, blocks: page.blocks.map((block, i) => i === index
      ? { ...block, content: { ...block.content, headline: preset.headline, galleryArtwork: preset.id } }
      : block) };
  });
  return { ...blueprint, theme, pages };
}
