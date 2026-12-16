// Inhaltsqualität: Ähnlichkeit zwischen Seitentexten (Shingle-Jaccard).
//
// Interner Qualitätsindikator, KEINE Garantie für die Einhaltung der Google-
// Richtlinien (Doorway Pages, Scaled Content Abuse). Eine niedrige Ähnlichkeit
// beweist keinen Mehrwert; eine hohe ist ein Warnsignal für Seiten, die sich
// nur im Ortsnamen unterscheiden.

export const QUALITY_DISCLAIMER =
  'Ähnlichkeitswerte sind interne Indikatoren. Kein Prozentwert garantiert die Einhaltung der Google-Spam-Richtlinien; maßgeblich ist eigenständiger Nutzen für Besucher.';

export function normalizeText(text: string, stripTerms: readonly string[] = []): string[] {
  let t = text.toLowerCase();
  for (const term of stripTerms) {
    if (term.trim()) t = t.split(term.toLowerCase()).join(' ');
  }
  return t
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

export function shingles(tokens: readonly string[], size = 4): Set<string> {
  const out = new Set<string>();
  if (tokens.length < size) {
    if (tokens.length) out.add(tokens.join(' '));
    return out;
  }
  for (let i = 0; i + size <= tokens.length; i++) out.add(tokens.slice(i, i + size).join(' '));
  return out;
}

export function jaccard(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 && b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

export type DoorwayRisk = 'niedrig' | 'erhöht' | 'hoch';

export interface SimilarityFinding {
  a: string;
  b: string;
  similarity: number;
  risk: DoorwayRisk;
}

export interface PageText {
  id: string;
  text: string;
  /** Ortsnamen o. Ä., die vor dem Vergleich entfernt werden (Städte-Tausch erkennen). */
  locationTerms?: readonly string[];
}

export const SIMILARITY_THRESHOLDS = { elevated: 0.5, high: 0.8 } as const;

export function riskFor(similarity: number): DoorwayRisk {
  if (similarity >= SIMILARITY_THRESHOLDS.high) return 'hoch';
  if (similarity >= SIMILARITY_THRESHOLDS.elevated) return 'erhöht';
  return 'niedrig';
}

/** Paarweiser Vergleich (auch projektübergreifend gegen veröffentlichte Seiten). */
export function comparePages(pages: readonly PageText[], shingleSize = 4): SimilarityFinding[] {
  const prepared = pages.map((p) => ({ id: p.id, set: shingles(normalizeText(p.text, p.locationTerms), shingleSize) }));
  const out: SimilarityFinding[] = [];
  for (let i = 0; i < prepared.length; i++) {
    for (let j = i + 1; j < prepared.length; j++) {
      const similarity = Math.round(jaccard(prepared[i].set, prepared[j].set) * 1000) / 1000;
      out.push({ a: prepared[i].id, b: prepared[j].id, similarity, risk: riskFor(similarity) });
    }
  }
  return out.sort((x, y) => y.similarity - x.similarity);
}
