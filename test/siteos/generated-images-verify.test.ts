import { describe, expect, it } from 'vitest';
import {
  buildSiteFromPrompt,
  type GeneratedHeroMedia,
  type PageEdit,
  type SiteBlueprint,
} from '../../packages/siteos-core/src/index';
import {
  MAX_NEW_IMAGES_PER_EDIT,
  verifyGeneratedImages,
  type ImageEvidenceLookup,
} from '../../supabase/functions/siteos/generated-images';

/**
 * M6 — `siteos/edit` übernimmt ein generiertes Hero-Bild nur, wenn die Bytes
 * zur Prüfsumme passen und der Prüfpfad des ai-gateway das Bild für DIESEN
 * Mandanten ausweist. Sonst 422, nichts wird gespeichert.
 */
const T1 = '11111111-1111-4111-8111-111111111111';

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function sample(): Promise<SiteBlueprint> {
  const built = await buildSiteFromPrompt('Erstelle eine Website für einen Dachdecker in Kassel.', {
    locale: 'de', model: 'test-model', createdAt: '2026-12-05T00:00:00.000Z',
  });
  return built.blueprint;
}

async function image(requestId = 'req-1'): Promise<GeneratedHeroMedia> {
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x02, 0xff, 0xd9]);
  return {
    kind: 'generated',
    src: `data:image/jpeg;base64,${Buffer.from(bytes).toString('base64')}`,
    sha256: await sha256Hex(bytes),
    width: 1024,
    height: 576,
    alt: 'Dach',
    ratio: '16:9',
    provenance: { digitalSourceType: 'trainedAlgorithmicMedia', provider: 'nebius', model: 'm', requestId, createdAt: '2026-12-05T18:00:00.000Z' },
  };
}

function editsWith(bp: SiteBlueprint, media: unknown): PageEdit[] {
  const home = bp.pages.find((p) => p.path === '/')!;
  return [{ path: '/', blocks: home.blocks.map((b) => ({ id: b.id, kind: b.kind, ...(b.kind === 'hero' ? { content: { media } } : {}) })) }];
}

function recordingLookup(answer: boolean): ImageEvidenceLookup & { calls: Array<Record<string, string>> } {
  const calls: Array<Record<string, string>> = [];
  const fn = (async (args: { tenantId: string; requestId: string; sha256: string }) => {
    calls.push(args);
    return answer;
  }) as ImageEvidenceLookup & { calls: typeof calls };
  fn.calls = calls;
  return fn;
}

describe('verifyGeneratedImages', () => {
  it('lässt Bearbeitungen ohne neues Bild unberührt', async () => {
    const bp = await sample();
    const lookup = recordingLookup(false);
    expect(await verifyGeneratedImages({ tenantId: T1, stored: bp, edits: editsWith(bp, undefined), lookup })).toEqual({ ok: true, verified: 0 });
    expect(lookup.calls).toEqual([]);
  });

  it('übernimmt ein Bild mit passendem Prüfpfad des Mandanten', async () => {
    const bp = await sample();
    const media = await image();
    const lookup = recordingLookup(true);
    const result = await verifyGeneratedImages({ tenantId: T1, stored: bp, edits: editsWith(bp, media), lookup });
    expect(result).toEqual({ ok: true, verified: 1 });
    expect(lookup.calls).toEqual([{ tenantId: T1, requestId: 'req-1', sha256: media.sha256 }]);
  });

  it('lehnt ein Bild ohne Prüfpfad ab (422)', async () => {
    const bp = await sample();
    const result = await verifyGeneratedImages({ tenantId: T1, stored: bp, edits: editsWith(bp, await image()), lookup: recordingLookup(false) });
    expect(result).toMatchObject({ ok: false, status: 422, code: 'IMAGE_PROVENANCE_UNVERIFIED' });
  });

  it('lehnt ab, wenn die Bytes nicht zur Prüfsumme passen — auch bei vorhandenem Prüfpfad', async () => {
    const bp = await sample();
    const media = { ...(await image()), sha256: 'b'.repeat(64) };
    const lookup = recordingLookup(true);
    const result = await verifyGeneratedImages({ tenantId: T1, stored: bp, edits: editsWith(bp, media), lookup });
    expect(result).toMatchObject({ ok: false, status: 422 });
    expect(lookup.calls).toEqual([]);
  });

  it('prüft ein bereits gespeichertes Bild nicht erneut', async () => {
    const bp = await sample();
    const media = await image();
    const hero = bp.pages.find((p) => p.path === '/')!.blocks.find((b) => b.kind === 'hero')!;
    hero.content.media = media;
    const lookup = recordingLookup(false);
    expect(await verifyGeneratedImages({ tenantId: T1, stored: bp, edits: editsWith(bp, media), lookup })).toEqual({ ok: true, verified: 0 });
  });

  it(`begrenzt neue Bilder je Speichern auf ${MAX_NEW_IMAGES_PER_EDIT}`, async () => {
    const bp = await sample();
    const edits: PageEdit[] = [];
    for (let i = 0; i < MAX_NEW_IMAGES_PER_EDIT + 1; i += 1) {
      edits.push({ path: '/', blocks: [{ kind: 'hero', content: { media: await image(`req-${i}`) } }] });
    }
    const result = await verifyGeneratedImages({ tenantId: T1, stored: bp, edits, lookup: recordingLookup(true) });
    expect(result).toMatchObject({ ok: false, status: 400 });
  });
});
