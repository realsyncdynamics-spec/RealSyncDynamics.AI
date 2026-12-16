// M6 — Bildgenerierung über ai-gateway (`op: 'generate_image'`).
//
// Geprüft wird die Kette, nicht das Modell: Auth + Mandant, Entitlement
// siteos.builder, Eingabeprüfung, Ratenlimit, Evidence-Reservierung vor dem
// Anbieter, XMP-Kennzeichnung im Bild, Abschluss mit output_sha256 — und
// fail-closed, wenn der Abschluss scheitert.

import { describe, expect, it } from 'vitest';
import {
  createAiGatewayHandler,
  type GatewayHandlerDeps,
  type GatewayLike,
  type VerifiedAuth,
} from '../../supabase/functions/ai-gateway/handler.ts';
import type { AiEvidenceEventInsert } from '../../supabase/functions/_shared/aiGateway/callEvidence.ts';
import {
  IMAGE_FEATURE,
  IMAGE_OP,
  ImageProviderError,
  NEBIUS_IMAGE_DEFAULT_MODEL,
  NebiusImageAdapter,
  base64ToBytes,
  bytesToBase64,
  parseImageRequest,
  sha256HexBytes,
  type ImageProviderLike,
} from '../../supabase/functions/_shared/aiGateway/imageGeneration.ts';
import {
  IPTC_TRAINED_ALGORITHMIC_MEDIA,
  embedXmpInJpeg,
  readXmpFromJpeg,
} from '../../supabase/functions/_shared/aiGateway/imageProvenance.ts';

const T1 = '11111111-1111-4111-8111-111111111111';
const USER_TOKEN = 'eyJhbGciOiJIUzI1NiJ9.user-u1.sig';
const URL_OP = 'https://x.supabase.co/functions/v1/ai-gateway';

/** Kleinstes JPEG mit APP0 (JFIF), einem Anbieter-APP1 (EXIF) und Rest. */
function fakeJpeg(): Uint8Array {
  const app0 = [0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0];
  const exif = [0xff, 0xe1, 0x00, 0x06, 0x45, 0x78, 0x69, 0x66];
  const rest = [0xff, 0xdb, 0x00, 0x03, 0x00, 0xff, 0xd9];
  return new Uint8Array([0xff, 0xd8, ...app0, ...exif, ...rest]);
}

function jsonErr(status: number, code: string, message: string): Response {
  return new Response(JSON.stringify({ ok: false, error: { code, message } }), { status, headers: { 'content-type': 'application/json' } });
}

interface Harness {
  handler: (req: Request) => Promise<Response>;
  evidence: AiEvidenceEventInsert[];
  providerCalls: number;
  usage: number;
  gateCalls: number;
  settles: string[];
  releases: string[];
}

function makeHarness(opts: {
  entitled?: boolean;
  provider?: ImageProviderLike | Response | null;
  evidenceFailsAt?: 'reserve' | 'complete';
  /** D2: atomare Kontingent-Reservierung aktiv (checkQuota/settle/release). */
  quota?: boolean;
} = {}): Harness {
  const h: Harness = { handler: async () => new Response(), evidence: [], providerCalls: 0, usage: 0, gateCalls: 0, settles: [], releases: [] };
  const defaultProvider: ImageProviderLike = {
    id: 'nebius',
    model: NEBIUS_IMAGE_DEFAULT_MODEL,
    generateImage: async () => {
      h.providerCalls += 1;
      return { bytes: fakeJpeg(), mime: 'image/jpeg', provider: 'nebius', model: NEBIUS_IMAGE_DEFAULT_MODEL, latencyMs: 5 };
    },
  };
  const gateway = {} as GatewayLike;
  let t = 1_000_000;
  const deps: GatewayHandlerDeps = {
    env: () => undefined,
    requireAuthAndTenant: async (req, tenant): Promise<VerifiedAuth | Response> => {
      if (req.headers.get('Authorization') !== `Bearer ${USER_TOKEN}`) return jsonErr(401, 'UNAUTHORIZED', 'invalid token');
      if (tenant !== T1) return jsonErr(403, 'FORBIDDEN', 'not a member');
      return { user: { id: 'u1' }, tenantId: T1, admin: {} };
    },
    gateBuilder: async () => {
      h.gateCalls += 1;
      return opts.entitled === false ? jsonErr(403, 'ENTITLEMENT', 'siteos.builder required') : null;
    },
    buildGateway: async () => gateway,
    buildImageProvider: opts.provider === null ? undefined : async () => (opts.provider ?? defaultProvider),
    pdpCheck: async () => null,
    providerTarget: () => ({ provider: 'nebius', localRegion: null }),
    anonAuditLog: async () => null,
    newId: () => 'req-img-1',
    now: () => (t += 10),
    wallClock: () => Date.parse('2026-12-05T18:00:00.000Z'),
    log: () => {},
    recordUsage: async () => { h.usage += 1; },
    recordEvidence: async (e) => {
      const stage = e.evidence.stage;
      if (opts.evidenceFailsAt === 'reserve' && stage === 'started') throw new Error('insert failed');
      if (opts.evidenceFailsAt === 'complete' && stage === 'completed') throw new Error('insert failed');
      h.evidence.push(e);
    },
  };
  if (opts.quota) {
    deps.checkQuota = async () => ({ ok: true });
    deps.settleQuota = async (st) => { h.settles.push(`${st.requestId}:${st.calls}:${st.tokens}`); };
    deps.releaseQuota = async (r) => { h.releases.push(`${r.requestId}:${r.reason}`); };
  }
  h.handler = createAiGatewayHandler(deps);
  return h;
}

function imageReq(body: Record<string, unknown>, token = USER_TOKEN): Request {
  return new Request(URL_OP, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ op: IMAGE_OP, feature: IMAGE_FEATURE, tenant_id: T1, prompt: 'Helle Werkstatt einer Schreinerei', ratio: '16:9', alt: 'Werkstatt', ...body }),
  });
}

describe('ai-gateway generate_image — Kette', () => {
  it('liefert ein gekennzeichnetes JPEG und schließt den Prüfpfad mit Prüfsumme ab', async () => {
    const h = makeHarness();
    const res = await h.handler(imageReq({}));
    expect(res.status).toBe(200);
    const body = await res.json() as {
      image: { data_uri: string; sha256: string; width: number; height: number; ratio: string };
      provenance: { digitalSourceType: string; provider: string; model: string; requestId: string };
      label: string;
    };
    expect(body.image.data_uri.startsWith('data:image/jpeg;base64,')).toBe(true);
    expect(body.image.width).toBe(1024);
    expect(body.image.height).toBe(576);
    expect(body.provenance).toMatchObject({ digitalSourceType: 'trainedAlgorithmicMedia', provider: 'nebius', requestId: 'req-img-1' });

    const bytes = base64ToBytes(body.image.data_uri.split(',')[1]);
    expect(await sha256HexBytes(bytes)).toBe(body.image.sha256);
    const xmp = readXmpFromJpeg(bytes)!;
    expect(xmp).toContain(IPTC_TRAINED_ALGORITHMIC_MEDIA);
    expect(xmp).toContain('urn:realsync:ai-evidence:req-img-1');
    expect(xmp).not.toContain('Schreinerei'); // kein Prompt im Bild

    const stages = h.evidence.map((e) => e.evidence.stage);
    expect(stages).toEqual(['started', 'completed']);
    const done = h.evidence[1].evidence;
    expect(done.op).toBe(IMAGE_OP);
    expect(done.tenant_id).toBe(T1);
    expect(done.output_kind).toBe('image');
    expect(done.output_sha256).toBe(body.image.sha256);
    expect(done.residency).toBe('cloud');
    expect(JSON.stringify(h.evidence)).not.toContain('Schreinerei'); // Prompt nur gehasht
    expect(h.gateCalls).toBe(1);
    expect(h.usage).toBe(1);
  });

  it('verlangt das Builder-Entitlement', async () => {
    const h = makeHarness({ entitled: false });
    const res = await h.handler(imageReq({}));
    expect(res.status).toBe(403);
    expect(h.providerCalls).toBe(0);
    expect(h.evidence).toEqual([]);
  });

  it('lehnt op generate_image mit fremdem Feature ab', async () => {
    const h = makeHarness();
    const res = await h.handler(imageReq({ feature: 'kodee_chat' }));
    expect(res.status).toBe(400);
    expect(h.providerCalls).toBe(0);
  });

  it('lehnt ungültige Eingaben ab, bevor etwas geschrieben wird', async () => {
    const h = makeHarness();
    expect((await h.handler(imageReq({ prompt: 'x' }))).status).toBe(400);
    expect((await h.handler(imageReq({ ratio: '21:9' }))).status).toBe(400);
    expect(h.evidence).toEqual([]);
    expect(h.providerCalls).toBe(0);
  });

  it('ruft ohne Evidence-Reservierung keinen Anbieter auf (fail-closed)', async () => {
    const h = makeHarness({ evidenceFailsAt: 'reserve' });
    const res = await h.handler(imageReq({}));
    expect(res.status).toBe(503);
    expect(h.providerCalls).toBe(0);
  });

  it('verwirft das Bild, wenn der Abschluss nicht geschrieben werden kann', async () => {
    const h = makeHarness({ evidenceFailsAt: 'complete' });
    const res = await h.handler(imageReq({}));
    expect(res.status).toBe(503);
    const body = await res.json() as { error: { code: string } };
    expect(body.error.code).toBe('EVIDENCE_INCOMPLETE');
    expect(JSON.stringify(body)).not.toContain('data:image');
  });

  it('antwortet 503 ohne Bildanbieter und schließt den Prüfpfad als fehlgeschlagen', async () => {
    const h = makeHarness({ provider: null });
    const res = await h.handler(imageReq({}));
    expect(res.status).toBe(503);
    expect(h.evidence.map((e) => e.evidence.stage)).toEqual(['started', 'failed']);
    expect(h.evidence[1].evidence.error_code).toBe('IMAGE_PROVIDER_UNAVAILABLE');
  });

  it('reicht eine Abschaltung per Umgebung durch (IMAGE_GENERATION_DISABLED)', async () => {
    const h = makeHarness({ provider: jsonErr(503, 'IMAGE_GENERATION_DISABLED', 'aus') });
    const res = await h.handler(imageReq({}));
    expect(res.status).toBe(503);
    expect(h.evidence[1].evidence.error_code).toBe('IMAGE_GENERATION_DISABLED');
  });

  it('begrenzt Bildanfragen enger als Text (3 pro Minute)', async () => {
    const h = makeHarness();
    const codes: number[] = [];
    for (let i = 0; i < 4; i += 1) codes.push((await h.handler(imageReq({}))).status);
    expect(codes).toEqual([200, 200, 200, 429]);
  });
});

describe('ai-gateway generate_image — Kontingent-Reservierung (D2)', () => {
  it('rechnet die Reservierung nach Erfolg ab statt doppelt zu buchen', async () => {
    const h = makeHarness({ quota: true });
    const res = await h.handler(imageReq({}));
    expect(res.status).toBe(200);
    expect(h.settles).toEqual(['req-img-1:1:0']);
    expect(h.releases).toEqual([]);
    expect(h.usage).toBe(0);
  });

  it('gibt die Reservierung frei, wenn kein Bild entsteht', async () => {
    const h = makeHarness({ quota: true, provider: jsonErr(503, 'IMAGE_GENERATION_DISABLED', 'aus') });
    const res = await h.handler(imageReq({}));
    expect(res.status).toBe(503);
    expect(h.releases).toEqual(['req-img-1:IMAGE_GENERATION_DISABLED']);
    expect(h.settles).toEqual([]);
  });

  it('gibt die Reservierung frei, wenn der Anbieter scheitert', async () => {
    const failing: ImageProviderLike = {
      id: 'nebius',
      model: NEBIUS_IMAGE_DEFAULT_MODEL,
      generateImage: async () => { throw new ImageProviderError('IMAGE_PROVIDER_ERROR', 'boom'); },
    };
    const h = makeHarness({ quota: true, provider: failing });
    const res = await h.handler(imageReq({}));
    expect(res.status).toBe(502);
    expect(h.releases).toEqual(['req-img-1:IMAGE_PROVIDER_ERROR']);
    expect(h.settles).toEqual([]);
  });
});

describe('Eingabe und Anbieter', () => {
  it('nimmt Modell und Größe nie aus der Anfrage', () => {
    const parsed = parseImageRequest({ prompt: 'Dach mit Solaranlage', ratio: '1:1', model: 'x', width: 4096 });
    expect(parsed).toEqual({ prompt: 'Dach mit Solaranlage', ratio: '1:1', width: 768, height: 768, alt: '' });
  });

  it('schickt an Nebius ein festes Modell und Base64-JPEG, ohne Schlüssel in der Antwort', async () => {
    const seen: Array<{ url: string; body: Record<string, unknown>; auth: string | null }> = [];
    const adapter = new NebiusImageAdapter({
      apiKey: 'nb-secret',
      baseUrl: 'https://api.tokenfactory.example',
      fetchImpl: (async (url: string, init: RequestInit) => {
        seen.push({ url, body: JSON.parse(String(init.body)), auth: new Headers(init.headers).get('authorization') });
        return new Response(JSON.stringify({ id: 'x', data: [{ b64_json: bytesToBase64(fakeJpeg()) }] }), { status: 200 });
      }) as unknown as typeof fetch,
    });
    const out = await adapter.generateImage({ prompt: 'Werkstatt', width: 1024, height: 576, requestId: 'r' });
    expect(seen[0].url).toBe('https://api.tokenfactory.example/v1/images/generations');
    expect(seen[0].body).toMatchObject({ model: NEBIUS_IMAGE_DEFAULT_MODEL, response_format: 'b64_json', response_extension: 'jpg', width: 1024, height: 576 });
    expect(seen[0].auth).toBe('Bearer nb-secret');
    expect(out.bytes).toEqual(fakeJpeg());
  });

  it('gibt den Fehltext des Anbieters nicht weiter', async () => {
    const adapter = new NebiusImageAdapter({
      apiKey: 'k',
      baseUrl: 'https://api.tokenfactory.example',
      fetchImpl: (async () => new Response('prompt "geheim" rejected', { status: 400 })) as unknown as typeof fetch,
    });
    await expect(adapter.generateImage({ prompt: 'geheim', width: 768, height: 768, requestId: 'r' }))
      .rejects.toThrow(/HTTP 400/);
  });
});

describe('XMP-Kennzeichnung', () => {
  it('ersetzt Anbieter-APP1 und lässt den Bildrest unverändert', () => {
    const src = fakeJpeg();
    const out = embedXmpInJpeg(src, { provider: 'nebius', model: 'm', requestId: 'r1', createdAt: '2026-12-05T18:00:00.000Z' });
    expect(Buffer.from(out).includes(Buffer.from('Exif'))).toBe(false);
    expect(Buffer.from(out.subarray(out.length - 7))).toEqual(Buffer.from(src.subarray(src.length - 7)));
    expect(readXmpFromJpeg(out)).toContain('Iptc4xmpExt:DigitalSourceType');
  });

  it('weist Nicht-JPEG ab', () => {
    expect(() => embedXmpInJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0]), { provider: 'p', model: 'm', requestId: 'r', createdAt: 'c' }))
      .toThrow(/not a JPEG/);
  });
});

describe('ai-gateway siteos_price_copy — Builder-Entitlement (MA-01)', () => {
  function priceCopyReq(): Request {
    return new Request(URL_OP, {
      method: 'POST',
      headers: { 'content-type': 'application/json', Authorization: `Bearer ${USER_TOKEN}` },
      body: JSON.stringify({ op: 'generate', feature: 'siteos_price_copy', tenant_id: T1, task_type: 'draft', model_profile: 'fast-local', input: 'Stichworte des Betriebs: Malerarbeiten', max_tokens: 300 }),
    });
  }

  it('lehnt ohne siteos.builder mit 403 ab, bevor ein Anbieter gerufen wird', async () => {
    const h = makeHarness({ entitled: false });
    const res = await h.handler(priceCopyReq());
    expect(res.status).toBe(403);
    expect(h.gateCalls).toBe(1);
    expect(h.providerCalls).toBe(0);
    expect(h.evidence).toEqual([]);
  });

  it('prüft das Entitlement auch bei gebuchtem Builder', async () => {
    const h = makeHarness({ entitled: true });
    // Der Test-Gateway ist leer; hier zählt nur, dass das Gate durchlaufen wird.
    await h.handler(priceCopyReq()).catch(() => null);
    expect(h.gateCalls).toBe(1);
  });
});
