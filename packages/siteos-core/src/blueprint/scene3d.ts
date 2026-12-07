// 3D-Bühne (`scene3d`) — Katalog der Branchen-Welten.
//
// Eine Welt ist eine Vorlage für den Block `scene3d`: Texte und Farben als
// Vorbelegung, dazu die Figur, die der Renderer als Standbild zeichnet und
// der Editor als 3D-Szene zeigt. Inhaltsquelle ist der Showcase
// „RealSync – 3D Landingpage Showcase" (Welten Atelier, Terroir, Praxis
// Lumen). Übernommen sind nur Texte und Farbwerte — keine Bilder.
//
// Die Vorbelegungen sind Beispieltexte einer Vorlage, keine Aussagen über
// den Betrieb: Sie behaupten keine Kennzahlen, Referenzen oder Siegel und
// sind im Editor vollständig änderbar.
//
// Farben werden hier geprüft, nicht im Renderer erfunden: nur `#rrggbb`.
// Kontrast wird beim Rendern erzwungen (`resolveScene3dPalette`) — eine
// frei gewählte Textfarbe, die auf dem Hintergrund unlesbar wäre, fällt auf
// die lesbarere Variante zurück (WCAG 2.2 — 1.4.3).

import type { IndustryKey } from '../types.ts';
import { contrastRatio, relativeLuminance } from '../render/theme.ts';

export type Scene3dWorld = 'handwerk' | 'gastro' | 'gesundheit';

export const SCENE3D_WORLD_IDS: readonly Scene3dWorld[] = Object.freeze(['handwerk', 'gastro', 'gesundheit']);

/** Redaktionell änderbare Farben einer Bühne. Leer = Farbe der Welt. */
export interface Scene3dColors {
  background: string;
  ink: string;
  accent: string;
}

export interface Scene3dWorldPreset {
  id: Scene3dWorld;
  /** Branche, wie sie im Builder heißt. */
  label: string;
  /** Name der Welt aus dem Showcase. */
  name: string;
  description: string;
  /** Hell oder dunkel in der Grundfassung der Welt. */
  mode: 'light' | 'dark';
  colors: Readonly<Scene3dColors>;
  /** Lichtfarbe der Szene (nicht redaktionell, folgt der Welt). */
  glow: string;
  defaults: Readonly<{
    eyebrow: string;
    headline: string;
    subline: string;
    ctaLabel: string;
  }>;
}

export const SCENE3D_WORLDS: Readonly<Record<Scene3dWorld, Scene3dWorldPreset>> = Object.freeze({
  handwerk: {
    id: 'handwerk',
    label: 'Handwerk',
    name: 'Atelier',
    description: 'Für Tischlereien, Manufakturen und Meisterbetriebe. Warmes Werkstattlicht und echte Materialtiefe.',
    mode: 'dark',
    colors: { background: '#3b2616', ink: '#fff4e6', accent: '#e8b77a' },
    glow: '#ffd6a0',
    defaults: {
      eyebrow: 'Werkstatt · Projekte · Kontakt',
      headline: 'Holz mit Haltung.',
      subline: 'Maßarbeit aus der eigenen Werkstatt — vom ersten Entwurf bis zur Montage bei Ihnen vor Ort.',
      ctaLabel: 'Projekt anfragen',
    },
  },
  gastro: {
    id: 'gastro',
    label: 'Gastro',
    name: 'Terroir',
    description: 'Für Restaurants, Weingüter und Bars. Kerzenlicht-Stimmung mit der Reservierung direkt im ersten Bild.',
    mode: 'dark',
    colors: { background: '#2a0610', ink: '#ffe9d6', accent: '#c8423b' },
    glow: '#ffba6e',
    defaults: {
      eyebrow: 'Karte · Weine · Reservieren',
      headline: 'Abende, die bleiben.',
      subline: 'Saisonale Küche, ausgewählte Weine und ein Tisch, der auf Sie wartet.',
      ctaLabel: 'Tisch reservieren',
    },
  },
  gesundheit: {
    id: 'gesundheit',
    label: 'Gesundheit',
    name: 'Praxis Lumen',
    description: 'Für Arzt- und Therapiepraxen. Ruhige Flächen, weiches Tageslicht und die Terminbuchung im Fokus.',
    mode: 'light',
    colors: { background: '#eef7f5', ink: '#0f3b37', accent: '#0f766e' },
    glow: '#ffffff',
    defaults: {
      eyebrow: 'Leistungen · Team · Termin',
      headline: 'Ruhe beginnt hier.',
      subline: 'Eine Praxis mit Zeit für Ihre Fragen — und ein Termin, der sich nach Ihnen richtet.',
      ctaLabel: 'Termin buchen',
    },
  },
});

export function isScene3dWorld(value: unknown): value is Scene3dWorld {
  return typeof value === 'string' && (SCENE3D_WORLD_IDS as readonly string[]).includes(value);
}

/** Welt aus einem gespeicherten Wert; Unbekanntes fällt auf Handwerk. */
export function scene3dWorld(value: unknown): Scene3dWorldPreset {
  return isScene3dWorld(value) ? SCENE3D_WORLDS[value] : SCENE3D_WORLDS.handwerk;
}

/** Welt, die zur Branche eines Briefs passt — Vorbelegung neuer Blöcke. */
export function scene3dWorldForIndustry(industry: IndustryKey): Scene3dWorld {
  switch (industry) {
    case 'gastronomie': return 'gastro';
    case 'zahnarzt':
    case 'arztpraxis': return 'gesundheit';
    default: return 'handwerk';
  }
}

const HEX6 = /^#[0-9a-fA-F]{6}$/;

/** Nur `#rrggbb`, kleingeschrieben; alles andere ist „keine Angabe" (`''`). */
export function sanitizeScene3dColor(value: unknown): string {
  if (typeof value !== 'string') return '';
  const raw = value.trim();
  return HEX6.test(raw) ? raw.toLowerCase() : '';
}

export interface Scene3dPalette extends Scene3dColors {
  /** Textfarbe auf der Akzentfläche (Schaltfläche). */
  accentInk: string;
  glow: string;
  mode: 'light' | 'dark';
}

const BLACK = '#111111';
const WHITE = '#ffffff';

/**
 * Endgültige Farben einer Bühne: Angaben des Redakteurs, sonst die Welt.
 * Text und Schaltfläche werden auf Lesbarkeit geprüft (4.5:1); reicht der
 * Kontrast nicht, gilt die lesbarere von Welt-, Schwarz- oder Weißfarbe.
 */
export function resolveScene3dPalette(world: Scene3dWorldPreset, colors: unknown): Scene3dPalette {
  const source = typeof colors === 'object' && colors !== null ? (colors as Record<string, unknown>) : {};
  const background = sanitizeScene3dColor(source.background) || world.colors.background;
  const accent = sanitizeScene3dColor(source.accent) || world.colors.accent;
  const wantedInk = sanitizeScene3dColor(source.ink) || world.colors.ink;

  return {
    background,
    accent,
    ink: readableOn(background, [wantedInk, world.colors.ink, WHITE, BLACK]),
    accentInk: readableOn(accent, [WHITE, BLACK]),
    glow: world.glow,
    // Hell/dunkel folgt der tatsächlichen Fläche, nicht der Welt — ein
    // heller Hintergrund in einer dunklen Welt wird nicht abgedunkelt.
    mode: (relativeLuminance(background) ?? 0) > 0.35 ? 'light' : 'dark',
  };
}

/** Erste Kandidatin mit 4.5:1 — sonst die mit dem höchsten Kontrast. */
function readableOn(background: string, candidates: string[]): string {
  let best = candidates[0];
  let bestRatio = 0;
  for (const candidate of candidates) {
    const ratio = contrastRatio(candidate, background) ?? 0;
    if (ratio >= 4.5) return candidate;
    if (ratio > bestRatio) {
      best = candidate;
      bestRatio = ratio;
    }
  }
  return best;
}
