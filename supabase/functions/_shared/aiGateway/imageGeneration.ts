// Bildgenerierung im ai-gateway (M6, Creative Studio Pilot).
//
// Kein eigener Endpunkt und keine neue Edge Function (Grenze 200): ein
// zusätzlicher `op: 'generate_image'` im bestehenden ai-gateway, mit
// derselben Kette wie jeder Textaufruf — Auth + Mandant, Entitlement
// `siteos.builder`, Ratenlimit, PDP, Evidence-Reservierung (fail-closed),
// Verbrauchsbuchung, Evidence-Abschluss.
//
// Anbieter: Nebius Token Factory (OpenAI-ähnliches `/v1/images/generations`),
// Modell FLUX.1 [schnell] (Apache 2.0). Nebius ist ein externer Anbieter →
// Residency `cloud`, niemals `eu_local` (siehe callEvidence.ts).
//
// Reine Hilfsfunktionen ohne Deno-/jsr-Importe, damit Vitest das Modul
// direkt testen kann.

import type { Rejection } from './access.ts';

export const IMAGE_OP = 'generate_image';
export const IMAGE_FEATURE = 'siteos_image';
/** Profil-Kennung im Prüfpfad. Kein Text-Profil, daher nicht in ModelProfile. */
export const IMAGE_MODEL_PROFILE = 'image-default';
export const IMAGE_TASK_TYPE = 'image_generation';

export const NEBIUS_IMAGE_DEFAULT_MODEL = 'black-forest-labs/flux-schnell';

export const IMAGE_PROMPT_MIN_CHARS = 3;
export const IMAGE_PROMPT_MAX_CHARS = 1000;
export const IMAGE_ALT_MAX_CHARS = 160;
/** Muss zu `MAX_GENERATED_IMAGE_BYTES` in siteos-core passen. */
export const IMAGE_MAX_BYTES = 450_000;

export const IMAGE_SIZES = Object.freeze({
  '16:9': { width: 1024, height: 576 },
  '4:3': { width: 1024, height: 768 },
  '1:1': { width: 768, height: 768 },
} as const);
export type ImageRatio = keyof typeof IMAGE_SIZES;

/**
 * Feste Negativ-Vorgabe: Text, Logos und Wasserzeichen in generierten
 * Bildern führen zu falschen Angaben und Markenproblemen auf Kundenseiten.
 */
export const IMAGE_NEGATIVE_PROMPT = 'text, letters, watermark, logo, signature';

export interface ParsedImageRequest {
  prompt: string;
  ratio: ImageRatio;
  width: number;
  height: number;
  alt: string;
}

function isRatio(value: unknown): value is ImageRatio {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(IMAGE_SIZES, value);
}

function clean(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

/**
 * Prüft den Body von `op: 'generate_image'`. Modell, Größe und Anbieter
 * kommen nie aus der Anfrage — nur Beschreibung, Seitenverhältnis und
 * Alternativtext.
 */
export function parseImageRequest(body: Record<string, unknown>): ParsedImageRequest | Rejection {
  const prompt = clean(body.prompt, IMAGE_PROMPT_MAX_CHARS + 1);
  if (prompt.length < IMAGE_PROMPT_MIN_CHARS) {
    return { status: 400, code: 'BAD_REQUEST', message: `prompt must have at least ${IMAGE_PROMPT_MIN_CHARS} characters` };
  }
  if (prompt.length > IMAGE_PROMPT_MAX_CHARS) {
    return { status: 400, code: 'BAD_REQUEST', message: `prompt must not exceed ${IMAGE_PROMPT_MAX_CHARS} characters` };
  }
  const ratio: ImageRatio = body.ratio === undefined ? '16:9' : isRatio(body.ratio) ? body.ratio : ('' as ImageRatio);
  if (!isRatio(ratio)) return { status: 400, code: 'BAD_REQUEST', message: 'ratio must be one of 16:9, 4:3, 1:1' };
  const { width, height } = IMAGE_SIZES[ratio];
  return { prompt, ratio, width, height, alt: clean(body.alt, IMAGE_ALT_MAX_CHARS) };
}

// ── Anbieter ──────────────────────────────────────────────────────────

export interface ImageGenerationInput {
  prompt: string;
  width: number;
  height: number;
  requestId: string;
}

export interface ImageGenerationResult {
  bytes: Uint8Array;
  mime: 'image/jpeg';
  provider: string;
  model: string;
  latencyMs: number;
}

export interface ImageProviderLike {
  readonly id: string;
  readonly model: string;
  generateImage(input: ImageGenerationInput): Promise<ImageGenerationResult>;
}

export class ImageProviderError extends Error {
  constructor(readonly code: string, message: string, readonly status = 502) {
    super(message);
    this.name = 'ImageProviderError';
  }
}

export interface NebiusImageConfig {
  apiKey: string;
  /** Ohne `/v1`. */
  baseUrl: string;
  model?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export async function sha256HexBytes(bytes: Uint8Array): Promise<string> {
  // Kopie auf eigenem ArrayBuffer (BufferSource-Typ, kein SharedArrayBuffer).
  const buf = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Nebius Token Factory — `POST /v1/images/generations`, Antwort als
 * Base64-JPEG. Server-only. Der API-Schlüssel verlässt den Server nie.
 */
export class NebiusImageAdapter implements ImageProviderLike {
  readonly id = 'nebius';
  readonly model: string;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;

  constructor(private readonly config: NebiusImageConfig) {
    this.model = config.model?.trim() || NEBIUS_IMAGE_DEFAULT_MODEL;
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.now = config.now ?? (() => Date.now());
  }

  async generateImage(input: ImageGenerationInput): Promise<ImageGenerationResult> {
    const started = this.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs ?? 60_000);
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.config.baseUrl.replace(/\/+$/, '')}/v1/images/generations`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.config.apiKey}`,
          'x-request-id': input.requestId,
        },
        body: JSON.stringify({
          model: this.model,
          prompt: input.prompt,
          negative_prompt: IMAGE_NEGATIVE_PROMPT,
          width: input.width,
          height: input.height,
          response_format: 'b64_json',
          response_extension: 'jpg',
        }),
        signal: controller.signal,
      });
    } catch (e) {
      const aborted = (e as Error)?.name === 'AbortError';
      throw new ImageProviderError(
        aborted ? 'IMAGE_PROVIDER_TIMEOUT' : 'IMAGE_PROVIDER_UNREACHABLE',
        aborted ? 'Nebius image request timed out' : 'Nebius image endpoint unreachable',
        503,
      );
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) {
      // Fehltext des Anbieters nicht durchreichen (kann Prompt-Teile enthalten).
      throw new ImageProviderError('IMAGE_PROVIDER_ERROR', `Nebius image request failed with HTTP ${res.status}`, res.status >= 500 ? 502 : 422);
    }
    let json: { data?: Array<{ b64_json?: string | null }> };
    try {
      json = await res.json();
    } catch {
      throw new ImageProviderError('IMAGE_PROVIDER_ERROR', 'Nebius image response is not JSON');
    }
    const b64 = json?.data?.[0]?.b64_json;
    if (typeof b64 !== 'string' || b64 === '') {
      throw new ImageProviderError('IMAGE_PROVIDER_ERROR', 'Nebius image response has no image');
    }
    let bytes: Uint8Array;
    try {
      bytes = base64ToBytes(b64);
    } catch {
      throw new ImageProviderError('IMAGE_PROVIDER_ERROR', 'Nebius image response is not valid base64');
    }
    return { bytes, mime: 'image/jpeg', provider: this.id, model: this.model, latencyMs: Math.max(0, this.now() - started) };
  }
}
