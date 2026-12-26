// Adapt the versioned export of Sync & AI Cinematic Web Builder (2c567f8).
// An isolated concept only: never persist an existing tenant project, publish,
// claim provider evidence or execute the HTML/URLs in the external export.
import { canonicalHash } from '../canonical.ts';
import { analyzeBlueprint } from '../analysis/blueprint.ts';
import { computeScores } from '../scoring/scores.ts';
import { planAgentTasks } from '../agents/registry.ts';
import type { BuildResult } from '../pipeline.ts';
import type { SiteBrief } from './brief.ts';
import { applyGalleryPreset, galleryPreset } from '../render/gallery.ts';
import { getIndustryPreset } from './industries.ts';
import { buildBlock, deriveCompliance, synthesizeBlueprint } from './synthesize.ts';

const CONCEPT_NOTICE =
  'Unveröffentlichte Konzeptdemo – keine verifizierten Geschäftsdaten, keine echte Buchung und keine Datenübermittlung.';

const AMBER = {
  mode: 'dark', accent: '#D9AF77', surface: '#171410', foreground: '#F5EBDB',
  fontDisplay: 'Georgia, serif', fontBody: 'Arial, sans-serif', radiusPx: 0,
} as const;

type WalkInBrief = {
  name: string;
  locality: string | null;
  headline: string;
  services: string[];
};

function line(value: unknown, max: number, optional = false): string {
  if (typeof value !== 'string' || value.length > max || /[\u0000-\u001F\u007F]/.test(value)) {
    throw new Error('cinematic.invalid-text');
  }
  const clean = value.trim();
  if (!optional && !clean) throw new Error('cinematic.invalid-text');
  return clean;
}

/** Narrow POC: only the version-1 amber Barbershop Walk-In export. */
function parseWalkIn(value: unknown): WalkInBrief {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('cinematic.invalid-export');
  const v = value as Record<string, unknown>;
  if (v.version !== 1 || v.mode !== 'walk' || v.industry !== 'Barbershop'
      || v.mood !== 'amber' || v.goal !== 'Terminanfrage') {
    throw new Error('cinematic.unsupported-pilot');
  }
  if (!Array.isArray(v.offers) || v.offers.length > 8) throw new Error('cinematic.invalid-offers');
  const services = v.offers.map((offer: unknown) => line(offer, 120));
  if (services.join('\n').length > 500) throw new Error('cinematic.invalid-offers');
  // Do not trust exported palette, scenePlan, media, URLs, HTML or authority.
  // The allowed fixed values above define this narrow adapter.
  return {
    name: line(v.name, 80),
    locality: line(v.location, 80, true) || null,
    headline: line(v.headline, 100),
    services,
  };
}

export interface CinematicWalkInPreview extends BuildResult {
  readonly previewOnly: true;
  readonly mediaStatus: 'first-party-concept-only';
}

/**
 * Create a NEW, local concept using the existing canonical SiteOS model,
 * built-in blocks, hash, analysis and agent plan. No runtime or DB calls.
 * One native hero uses exactly the existing first-party gallery preset and
 * its labelled, three-scene concept imagery. No tenant media or provider
 * evidence is created. The exported media/HTML are still ignored.
 */
export async function buildCinematicWalkInPreview(value: unknown): Promise<CinematicWalkInPreview> {
  const request = parseWalkIn(value);
  const brief: SiteBrief = {
    name: request.name, industry: 'sonstiges', industryConfident: false,
    locality: request.locality,
    summary: [request.name, request.locality, CONCEPT_NOTICE].filter(Boolean).join(' · '),
    services: request.services, highlights: [], locale: 'de',
  };
  const preset = galleryPreset('rennwerk');
  if (!preset) throw new Error('cinematic.preset-unavailable');
  const initial = applyGalleryPreset(synthesizeBlueprint(brief, { source: 'import', theme: AMBER }), preset);
  const pages = initial.pages.map((page) => {
    const blocks = page.blocks.flatMap((block) => {
      if (page.path === '/' && block.kind === 'hero') {
        return [{
          ...block,
          content: {
            ...block.content,
            headline: request.headline,
            subline: CONCEPT_NOTICE,
            primaryCta: { label: 'Konzeptinformationen', href: '/kontakt' },
          },
        }];
      }
      if (page.path === '/' && block.kind === 'features') {
        return [{ ...block, content: {
          ...block.content,
          heading: 'Vor dem Kundenstart',
          items: [
            { label: 'Betriebsdaten', description: 'Name, Leistungen und echte Kontaktdaten bestätigen.' },
            { label: 'Medien', description: 'Konzeptmotive durch freigegebene Kundenaufnahmen ersetzen oder ausdrücklich freigeben.' },
          ],
        } }];
      }
      if (page.path === '/' && block.kind === 'faq') {
        return [{ ...block, content: {
          ...block.content,
          items: [
            { question: 'Zeigt die Vorlage einen realen Salon?', answer: 'Nein. Die drei Bilder sind KI-generierte Konzeptvisualisierungen.' },
            { question: 'Kann ich hier einen Termin buchen?', answer: 'Nein. Ein Buchungs- oder Kontaktziel wird erst im Kundenprojekt eingerichtet.' },
          ],
        } }];
      }
      if (page.path === '/' && block.kind === 'cta') {
        return [{ ...block, content: { ...block.content, headline: 'Konzeptinformationen', href: '/kontakt' } }];
      }
      // The preview has no collection form, even when rendered without a
      // sandbox. Keep the existing legal pages and navigation, not a second UI.
      if (block.kind === 'contact-form' || block.kind === 'booking') {
        const native = buildBlock('about', 950, page.path, brief, false);
        return [{ ...native, content: { heading: 'Terminanfrage – Konzept', body: CONCEPT_NOTICE } }];
      }
      return [block];
    });
    return { ...page, noindex: true, blocks };
  });
  const blueprint = {
    ...initial,
    pages,
    compliance: deriveCompliance(brief, pages, getIndustryPreset(brief.industry).compliance),
  };
  const findings = analyzeBlueprint(blueprint);
  return {
    previewOnly: true,
    mediaStatus: 'first-party-concept-only',
    brief,
    blueprint,
    blueprintSha256: await canonicalHash(blueprint),
    findings,
    scores: computeScores(findings),
    tasks: planAgentTasks(findings),
  };
}
