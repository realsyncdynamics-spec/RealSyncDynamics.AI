// Pipeline: Prompt → auslieferbares, nachweisbares Ergebnis.
//
// Ein Aufruf, weil die Reihenfolge nicht verhandelbar ist: erst Brief, dann
// Blueprint, dann Hash, dann Prüfung, dann Bewertung. Wer die Prüfung nach
// dem Hash einsetzt, bekommt einen Nachweis über eine ungeprüfte Struktur.
//
// Der Endpunkt `siteos/builder` ruft ausschließlich diese Funktion auf
// und persistiert deren Ergebnis.

import { readGalleryBrief } from './render/gallery.ts';
import { canonicalHash, sha256Hex } from './canonical.ts';
import { mergeBrief, parseBrief, type BriefEnrichment, type SiteBrief } from './blueprint/brief.ts';
import { synthesizeBlueprint } from './blueprint/synthesize.ts';
import { deriveRequests, refineBlueprint } from './blueprint/refine.ts';
import { analyzeBlueprint } from './analysis/blueprint.ts';
import { computeScores } from './scoring/scores.ts';
import { planAgentTasks, type AgentTask } from './agents/registry.ts';
import type { Locale, RuntimeFinding, ScoreBreakdown, SiteBlueprint } from './types.ts';

export interface BuildOptions {
  locale?: Locale;
  /** Vom Sprachmodell ergänzte Felder. Compliance-neutral (siehe mergeBrief). */
  enrichment?: BriefEnrichment;
  /** Modell-ID für den Herkunftsnachweis; `null` bei modellfreiem Fallback. */
  model?: string | null;
  /** Zeitstempel der Erzeugung. Ohne Angabe bleibt das Ergebnis deterministisch. */
  createdAt?: string;
}

export interface BuildResult {
  brief: SiteBrief;
  blueprint: SiteBlueprint;
  /** Kanonischer SHA-256 des Blueprints — Anker im Evidence Vault. */
  blueprintSha256: string;
  findings: RuntimeFinding[];
  scores: ScoreBreakdown;
  /** Abgeleitete Arbeitspakete für die asynchronen Agenten. */
  tasks: AgentTask[];
}

export async function buildSiteFromPrompt(prompt: string, options: BuildOptions = {}): Promise<BuildResult> {
  const { brief: input, preset } = readGalleryBrief(prompt);
  const base = parseBrief(input, options.locale ?? 'de');
  const brief = options.enrichment ? mergeBrief(base, options.enrichment) : base;

  const synthesized = synthesizeBlueprint(brief, {
    source: 'ai-builder',
    model: options.model ?? null,
    promptSha256: await sha256Hex(prompt),
    createdAt: options.createdAt,
  });

  // Der Prompt wird zweimal gelesen — mit unterschiedlichem Auftrag.
  //
  //   1. `parseBrief` bestimmt Branche und Compliance-Gerüst. Das ist die
  //      Ebene, die nicht verhandelbar ist.
  //   2. Hier werden die ausdrücklich genannten Wünsche ergänzt: Stil
  //      („dunkel", „runder") und Bausteine („Terminbuchung", „Referenzen").
  //
  // Beides läuft über dieselbe Verfeinerung wie jede spätere Änderung. Ein
  // Prompt kann damit nichts erreichen, was ein Kunde später nicht auch
  // sagen könnte — und nichts, was das Compliance-Profil umgeht.
  let blueprint = refineBlueprint(synthesized, input).blueprint;
  for (const request of deriveRequests(input)) {
    blueprint = refineBlueprint(blueprint, request).blueprint;
  }

  if (preset) {
    blueprint.theme = { ...blueprint.theme, mode: 'dark', surface: preset.surface,
      accent: preset.accent, foreground: '#faf8f4',
      fontDisplay: preset.serif ? 'Georgia, serif' : 'system-ui, sans-serif' };
    const hero = blueprint.pages.find(page => page.path === '/')?.blocks.find(block => block.kind === 'hero');
    if (hero) hero.content = { ...hero.content, headline: preset.headline, galleryArtwork: preset.id };
  }

  const blueprintSha256 = await canonicalHash(blueprint);
  const findings = analyzeBlueprint(blueprint);
  const scores = computeScores(findings);

  return { brief, blueprint, blueprintSha256, findings, scores, tasks: planAgentTasks(findings) };
}
