import { describe, expect, it } from 'vitest';
import {
  AI_IMAGE_LABEL,
  MAX_GENERATED_IMAGE_BYTES,
  applyPageEdits,
  buildSiteFromPrompt,
  generatedImageClaims,
  generatedImageHashes,
  renderSite,
  sanitizeHeroMedia,
  type BlockEdit,
  type GeneratedHeroMedia,
  type SiteBlueprint,
} from '../../packages/siteos-core/src/index';

/**
 * M6 — KI-generiertes Hero-Bild.
 *
 * Invariante (Art. 50 EU AI Act): Jedes ausgelieferte Hero-`<img>` ist ein
 * generiertes Bild mit sichtbarem Hinweis und maschinenlesbaren Attributen.
 * Was die Form nicht besteht, bleibt Platzhalter bzw. gespeicherter Stand.
 */
async function sample(): Promise<SiteBlueprint> {
  const built = await buildSiteFromPrompt('Erstelle eine Website für eine Schreinerei in Freiburg.', {
    locale: 'de', model: 'test-model', createdAt: '2026-12-05T00:00:00.000Z',
  });
  return built.blueprint;
}

function home(bp: SiteBlueprint) {
  return bp.pages.find((p) => p.path === '/')!;
}

function generated(overrides: Partial<GeneratedHeroMedia> = {}): GeneratedHeroMedia {
  return {
    kind: 'generated',
    src: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==',
    sha256: 'a'.repeat(64),
    width: 1024,
    height: 576,
    alt: 'Werkbank mit Holzbrettern',
    ratio: '16:9',
    provenance: {
      digitalSourceType: 'trainedAlgorithmicMedia',
      provider: 'nebius',
      model: 'black-forest-labs/flux-schnell',
      requestId: 'req-1',
      createdAt: '2026-12-05T18:00:00.000Z',
    },
    ...overrides,
  };
}

function withHeroMedia(bp: SiteBlueprint, media: unknown): BlockEdit[] {
  return home(bp).blocks.map((b) => ({
    id: b.id,
    kind: b.kind,
    ...(b.kind === 'hero' ? { content: { media } } : {}),
  }));
}

describe('Hero-Bild — Bereinigung', () => {
  it('übernimmt ein formal gültiges generiertes Bild', () => {
    const media = sanitizeHeroMedia(generated(), { kind: 'placeholder', alt: 'x', ratio: '16:9' });
    expect(media).toMatchObject({ kind: 'generated', sha256: 'a'.repeat(64), alt: 'Werkbank mit Holzbrettern' });
  });

  it('lässt bei ungültiger Angabe den gespeicherten Stand stehen', () => {
    const stored = { kind: 'placeholder', alt: 'Ansicht', ratio: '16:9' };
    expect(sanitizeHeroMedia(generated({ src: 'https://evil.example/x.jpg' }), stored)).toBe(stored);
    expect(sanitizeHeroMedia(generated({ src: 'data:image/png;base64,AAAA' }), stored)).toBe(stored);
    expect(sanitizeHeroMedia(generated({ sha256: 'nope' }), stored)).toBe(stored);
    expect(sanitizeHeroMedia({ ...generated(), provenance: { ...generated().provenance, digitalSourceType: 'digitalCapture' } }, stored)).toBe(stored);
    expect(sanitizeHeroMedia('<img src=x>', stored)).toBe(stored);
  });

  it('weist zu große Bilder ab', () => {
    const big = 'A'.repeat(Math.ceil((MAX_GENERATED_IMAGE_BYTES + 10) / 3) * 4);
    const stored = { kind: 'placeholder', alt: 'Ansicht', ratio: '16:9' };
    expect(sanitizeHeroMedia(generated({ src: `data:image/jpeg;base64,${big}` }), stored)).toBe(stored);
  });

  it('setzt einen Alternativtext, wenn keiner angegeben ist', () => {
    const media = sanitizeHeroMedia(generated({ alt: '' }), undefined) as GeneratedHeroMedia;
    expect(media.alt).toBe(AI_IMAGE_LABEL);
  });

  it('entfernt ein Bild mit { kind: placeholder }', () => {
    const media = sanitizeHeroMedia({ kind: 'placeholder' }, generated());
    expect(media).toEqual({ kind: 'placeholder', alt: '', ratio: '16:9' });
  });
});

describe('Hero-Bild — Bearbeitung und Auslieferung', () => {
  it('setzt das Bild über applyPageEdits und rendert es gekennzeichnet', async () => {
    const bp = await sample();
    const applied = applyPageEdits(bp, [{ path: '/', blocks: withHeroMedia(bp, generated()) }]);
    const hero = home(applied.blueprint).blocks.find((b) => b.kind === 'hero')!;
    expect((hero.content.media as GeneratedHeroMedia).kind).toBe('generated');

    const html = renderSite(applied.blueprint).find((f) => f.path === '/')!.html;
    expect(html).toContain('<figure data-ai-generated="true" data-ai-source-type="trainedAlgorithmicMedia"');
    expect(html).toContain('data-ai-model="black-forest-labs/flux-schnell"');
    expect(html).toContain(`<figcaption data-ai-label>${AI_IMAGE_LABEL}</figcaption>`);
    expect(html).toContain('alt="Werkbank mit Holzbrettern"');
    expect(html).not.toContain('data-placeholder="true"');
  });

  it('liefert ohne Bild weiterhin den Platzhalter', async () => {
    const bp = await sample();
    const html = renderSite(bp).find((f) => f.path === '/')!.html;
    expect(html).toContain('data-placeholder="true"');
    expect(html).not.toContain('<figure data-ai-generated');
  });

  it('rendert ein manipuliertes Bild im gespeicherten Blueprint nie ungekennzeichnet', async () => {
    const bp = await sample();
    const hero = home(bp).blocks.find((b) => b.kind === 'hero')!;
    hero.content.media = { ...generated(), src: 'javascript:alert(1)' };
    const html = renderSite(bp).find((f) => f.path === '/')!.html;
    expect(html).not.toContain('<img');
    expect(html).toContain('data-placeholder="true"');
  });
});

describe('Hero-Bild — Herkunftsansprüche für den Server', () => {
  it('nennt nur Bilder, deren Prüfsumme noch nicht gespeichert ist', async () => {
    const bp = await sample();
    const edits = [{ path: '/', blocks: withHeroMedia(bp, generated()) }];
    expect(generatedImageClaims(edits, new Set())).toEqual([
      expect.objectContaining({ path: '/', sha256: 'a'.repeat(64), requestId: 'req-1' }),
    ]);
    expect(generatedImageClaims(edits, new Set(['a'.repeat(64)]))).toEqual([]);
  });

  it('liest gespeicherte Prüfsummen aus dem Blueprint', async () => {
    const bp = await sample();
    const applied = applyPageEdits(bp, [{ path: '/', blocks: withHeroMedia(bp, generated()) }]);
    expect([...generatedImageHashes(applied.blueprint.pages)]).toEqual(['a'.repeat(64)]);
    expect(generatedImageHashes(bp.pages).size).toBe(0);
  });
});
