// Bild im Hero — Platzhalter oder KI-generiertes Bild (M6, Creative Studio Pilot).
//
// ## Warum es nur diese zwei Arten gibt
//
// Bis M6 zeigte der Hero nur einen Platzhalter: Für ein Bild aus fremder
// Quelle ist die Rechtelage nicht geklärt. Ein über `ai-gateway` erzeugtes
// Bild ist der erste Fall mit geklärter Herkunft — es entsteht im eigenen
// Prüfpfad, mit Prüfsumme und Modellangabe. Eigene Uploads gibt es weiterhin
// nicht.
//
// Daraus folgt eine einfache Invariante für Art. 50 EU AI Act:
// **Jedes `<img>` im Hero ist ein generiertes Bild und trägt die Kennzeichnung.**
// Der Renderer setzt sichtbaren Hinweis und maschinenlesbare Attribute nur
// über `kind: 'generated'`; ein Bild ohne Kennzeichnung lässt sich über den
// Editor nicht ausliefern.
//
// ## Was dieses Modul prüft und was nicht
//
// Es prüft die **Form** (Datenformat, Größe, Prüfsummenformat, Herkunfts-
// angaben). Ob die Bytes zur Prüfsumme passen und ob es für diese Prüfsumme
// einen Abschluss `ai:call` mit `op = generate_image` desselben Mandanten
// gibt, prüft der Server vor `applyPageEdits` (`supabase/functions/siteos/
// handlers/edit.ts`). Der Kern bleibt rein und synchron.

/** Seitenverhältnisse, die der Hero und der Bilderzeuger kennen. */
export const HERO_MEDIA_RATIOS = Object.freeze(['16:9', '4:3', '1:1'] as const);
export type HeroMediaRatio = (typeof HERO_MEDIA_RATIOS)[number];

/** IPTC-Begriff für vollständig von einem trainierten Modell erzeugte Medien. */
export const DIGITAL_SOURCE_TYPE_TRAINED = 'trainedAlgorithmicMedia' as const;
export const DIGITAL_SOURCE_TYPE_URI = 'http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia';

/** Sichtbarer Hinweis unter jedem generierten Bild (Art. 50 EU AI Act). */
export const AI_IMAGE_LABEL = 'KI-generiertes Bild';

/**
 * Obergrenze für ein Bild im Blueprint. Bis eine Medienablage freigegeben
 * ist, liegt das Bild als `data:`-URI im Blueprint — die Grenze hält
 * Version, Hash und ausgeliefertes HTML klein genug.
 */
export const MAX_GENERATED_IMAGE_BYTES = 450_000;

const SHA_PATTERN = /^[0-9a-f]{64}$/;
const JPEG_DATA_URI = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/;
const MAX_ALT_LENGTH = 160;
const MAX_META_LENGTH = 120;

export interface GeneratedImageProvenance {
  digitalSourceType: typeof DIGITAL_SOURCE_TYPE_TRAINED;
  /** Verarbeiter laut Prüfpfad, z. B. `nebius`. */
  provider: string;
  /** Modellkennung laut Prüfpfad, z. B. `black-forest-labs/flux-schnell`. */
  model: string;
  /** `request_id` des Prüfpfads (`ai_evidence_events.evidence.request_id`). */
  requestId: string;
  /** ISO-Zeitpunkt der Erzeugung. */
  createdAt: string;
}

export interface PlaceholderHeroMedia {
  kind: 'placeholder';
  alt: string;
  ratio: HeroMediaRatio;
}

export interface GeneratedHeroMedia {
  kind: 'generated';
  /** `data:image/jpeg;base64,…` — mit eingebetteten IPTC/XMP-Angaben. */
  src: string;
  /** SHA-256 (hex) über die Bild-Bytes, wie im Prüfpfad. */
  sha256: string;
  width: number;
  height: number;
  alt: string;
  ratio: HeroMediaRatio;
  provenance: GeneratedImageProvenance;
}

export type HeroMedia = PlaceholderHeroMedia | GeneratedHeroMedia;

/** Ein Bild, dessen Herkunft der Server vor dem Speichern belegen muss. */
export interface GeneratedImageClaim {
  path: string;
  blockIndex: number;
  sha256: string;
  requestId: string;
  src: string;
}

function isRatio(value: unknown): value is HeroMediaRatio {
  return typeof value === 'string' && (HERO_MEDIA_RATIOS as readonly string[]).includes(value);
}

function cleanLine(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, max);
}

/** Byte-Länge eines Base64-Strings ohne Dekodieren. */
export function base64ByteLength(b64: string): number {
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.floor((b64.length * 3) / 4) - padding;
}

/** Base64-Nutzlast eines zulässigen Bild-`src`, sonst `null`. */
export function jpegDataUriPayload(src: unknown): string | null {
  if (typeof src !== 'string') return null;
  const match = JPEG_DATA_URI.exec(src);
  if (!match) return null;
  if (base64ByteLength(match[1]) > MAX_GENERATED_IMAGE_BYTES) return null;
  return match[1];
}

function positiveDimension(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value)) return null;
  return value >= 64 && value <= 2048 ? value : null;
}

function cleanProvenance(value: unknown): GeneratedImageProvenance | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  if (v.digitalSourceType !== DIGITAL_SOURCE_TYPE_TRAINED) return null;
  const provider = cleanLine(v.provider, MAX_META_LENGTH);
  const model = cleanLine(v.model, MAX_META_LENGTH);
  const requestId = cleanLine(v.requestId, MAX_META_LENGTH);
  const createdAt = cleanLine(v.createdAt, 40);
  if (!provider || !model || !requestId || Number.isNaN(Date.parse(createdAt))) return null;
  return { digitalSourceType: DIGITAL_SOURCE_TYPE_TRAINED, provider, model, requestId, createdAt };
}

/** Prüft ein generiertes Bild auf seine Form. `null` = ungültig. */
export function cleanGeneratedMedia(value: unknown): GeneratedHeroMedia | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  if (v.kind !== 'generated') return null;
  if (jpegDataUriPayload(v.src) === null) return null;
  const sha256 = typeof v.sha256 === 'string' ? v.sha256.toLowerCase() : '';
  if (!SHA_PATTERN.test(sha256)) return null;
  const width = positiveDimension(v.width);
  const height = positiveDimension(v.height);
  if (width === null || height === null) return null;
  const provenance = cleanProvenance(v.provenance);
  if (!provenance) return null;
  return {
    kind: 'generated',
    src: v.src as string,
    sha256,
    width,
    height,
    // Ein Bild ohne Alternativtext wäre ein Barrierefreiheitsbefund — der
    // Hinweis ist dann wenigstens wahr.
    alt: cleanLine(v.alt, MAX_ALT_LENGTH) || AI_IMAGE_LABEL,
    ratio: isRatio(v.ratio) ? v.ratio : '16:9',
    provenance,
  };
}

/**
 * Bereinigt eine Bearbeitung des Hero-Bildes.
 *
 *   • `{ kind: 'placeholder' }`   → Bild entfernen, Platzhalter zurück
 *   • `{ kind: 'generated', … }`  → Form prüfen; Herkunft prüft der Server
 *   • alles andere                → gespeicherter Stand bleibt
 */
export function sanitizeHeroMedia(incoming: unknown, stored: unknown): HeroMedia | undefined {
  const storedMedia = stored as Partial<HeroMedia> | undefined;
  if (typeof incoming !== 'object' || incoming === null) return storedMedia as HeroMedia | undefined;
  const v = incoming as Record<string, unknown>;

  if (v.kind === 'placeholder') {
    const fallbackAlt = storedMedia?.kind === 'placeholder' ? storedMedia.alt ?? '' : '';
    return {
      kind: 'placeholder',
      alt: cleanLine(v.alt, MAX_ALT_LENGTH) || fallbackAlt,
      ratio: isRatio(v.ratio) ? v.ratio : isRatio(storedMedia?.ratio) ? storedMedia!.ratio as HeroMediaRatio : '16:9',
    };
  }

  const generated = cleanGeneratedMedia(v);
  return generated ?? (storedMedia as HeroMedia | undefined);
}

/** Ist `value` ein (formal) gültiges generiertes Bild? */
export function isGeneratedHeroMedia(value: unknown): value is GeneratedHeroMedia {
  return cleanGeneratedMedia(value) !== null;
}

/** Prüfsummen aller generierten Bilder eines Blueprints (bereits gespeichert = belegt). */
export function generatedImageHashes(pages: ReadonlyArray<{ blocks: ReadonlyArray<{ content: Record<string, unknown> }> }>): Set<string> {
  const out = new Set<string>();
  for (const page of pages) {
    for (const block of page.blocks) {
      const media = cleanGeneratedMedia(block.content.media);
      if (media) out.add(media.sha256);
    }
  }
  return out;
}

/**
 * Generierte Bilder einer Bearbeitung, deren Herkunft noch nicht belegt ist.
 * `known` sind Prüfsummen, die schon im gespeicherten Blueprint stehen.
 */
export function generatedImageClaims(
  edits: ReadonlyArray<{ path: string; blocks: ReadonlyArray<{ content?: Record<string, unknown> }> }>,
  known: ReadonlySet<string>,
): GeneratedImageClaim[] {
  const claims: GeneratedImageClaim[] = [];
  for (const edit of edits) {
    (edit.blocks ?? []).forEach((block, blockIndex) => {
      const media = cleanGeneratedMedia(block.content?.media);
      if (!media || known.has(media.sha256)) return;
      claims.push({ path: edit.path, blockIndex, sha256: media.sha256, requestId: media.provenance.requestId, src: media.src });
    });
  }
  return claims;
}
