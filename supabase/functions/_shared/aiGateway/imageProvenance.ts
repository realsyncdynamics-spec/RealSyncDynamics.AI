// Maschinenlesbare Kennzeichnung generierter Bilder (Art. 50 Abs. 2 EU AI Act).
//
// Jedes Bild aus `op: 'generate_image'` bekommt ein XMP-Paket im JPEG
// (APP1-Segment, Namensraum `http://ns.adobe.com/xap/1.0/`) mit:
//
//   • Iptc4xmpExt:DigitalSourceType = …/trainedAlgorithmicMedia
//     (IPTC-Vokabular; denselben Wert nutzt auch C2PA als Herkunftsangabe)
//   • xmp:CreatorTool  — Modell und Verarbeiter
//   • xmp:CreateDate   — Erzeugungszeitpunkt
//   • xmpMM:DocumentID — Verweis auf den Prüfpfad (request_id)
//   • dc:description   — „KI-generiertes Bild"
//
// Bewusst NICHT im Bild: der Prompt (Datenminimierung) und Mandanten- oder
// Nutzerkennungen.
//
// Ein signiertes C2PA-Manifest (JUMBF, X.509-Signatur) ist das nicht. Dafür
// fehlen Signaturzertifikat und Schlüsselverwaltung — offener Punkt im PR.
// Vorhandene APP1-Segmente des Anbieters (EXIF/XMP) werden entfernt, damit
// genau eine, eigene Herkunftsangabe im Bild steht.

export const XMP_NAMESPACE = 'http://ns.adobe.com/xap/1.0/';
export const IPTC_TRAINED_ALGORITHMIC_MEDIA = 'http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia';
export const AI_IMAGE_DESCRIPTION = 'KI-generiertes Bild';

export interface ImageProvenanceMeta {
  provider: string;
  model: string;
  requestId: string;
  createdAt: string;
}

export class ImageFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImageFormatError';
  }
}

function xmlEscape(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);
}

/** XMP-Paket mit IPTC DigitalSourceType. Deterministisch für gleiche Eingaben. */
export function buildXmpPacket(meta: ImageProvenanceMeta): string {
  const tool = xmlEscape(`RealSync Dynamics SiteOS via ${meta.provider} (${meta.model})`);
  return [
    '<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>',
    '<x:xmpmeta xmlns:x="adobe:ns:meta/">',
    '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">',
    '<rdf:Description rdf:about=""',
    ' xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/"',
    ' xmlns:xmp="http://ns.adobe.com/xap/1.0/"',
    ' xmlns:xmpMM="http://ns.adobe.com/xap/1.0/mm/"',
    ' xmlns:dc="http://purl.org/dc/elements/1.1/"',
    ` Iptc4xmpExt:DigitalSourceType="${IPTC_TRAINED_ALGORITHMIC_MEDIA}"`,
    ` xmp:CreatorTool="${tool}"`,
    ` xmp:CreateDate="${xmlEscape(meta.createdAt)}"`,
    ` xmpMM:DocumentID="${xmlEscape(`urn:realsync:ai-evidence:${meta.requestId}`)}">`,
    `<dc:description><rdf:Alt><rdf:li xml:lang="x-default">${xmlEscape(AI_IMAGE_DESCRIPTION)}</rdf:li></rdf:Alt></dc:description>`,
    '</rdf:Description>',
    '</rdf:RDF>',
    '</x:xmpmeta>',
    '<?xpacket end="r"?>',
  ].join('');
}

export function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

/**
 * Bettet das XMP-Paket als APP1 direkt hinter SOI bzw. hinter APP0 (JFIF)
 * ein und entfernt vorhandene APP1-Segmente. Wirft bei kaputtem JPEG.
 */
export function embedXmpInJpeg(bytes: Uint8Array, meta: ImageProvenanceMeta): Uint8Array {
  if (!isJpeg(bytes)) throw new ImageFormatError('not a JPEG');
  const enc = new TextEncoder();
  const payload = new Uint8Array([...enc.encode(XMP_NAMESPACE), 0, ...enc.encode(buildXmpPacket(meta))]);
  const segLength = payload.length + 2;
  if (segLength > 0xffff) throw new ImageFormatError('XMP packet too large');
  const app1 = new Uint8Array(4 + payload.length);
  app1.set([0xff, 0xe1, (segLength >> 8) & 0xff, segLength & 0xff], 0);
  app1.set(payload, 4);

  const head: Uint8Array[] = [bytes.subarray(0, 2)];
  let pos = 2;
  let app0Done = false;
  // Kopf bis zum ersten Segment, das kein APPn ist, durchlaufen.
  while (pos + 4 <= bytes.length) {
    if (bytes[pos] !== 0xff) throw new ImageFormatError('malformed JPEG segment');
    const marker = bytes[pos + 1];
    if (marker < 0xe0 || marker > 0xef) break;
    const len = (bytes[pos + 2] << 8) | bytes[pos + 3];
    if (len < 2 || pos + 2 + len > bytes.length) throw new ImageFormatError('truncated JPEG segment');
    const segment = bytes.subarray(pos, pos + 2 + len);
    if (marker === 0xe0 && !app0Done) {
      head.push(segment, app1);
      app0Done = true;
    } else if (marker !== 0xe1) {
      head.push(segment);
    }
    pos += 2 + len;
  }
  if (!app0Done) head.splice(1, 0, app1);
  const rest = bytes.subarray(pos);
  const total = head.reduce((n, s) => n + s.length, 0) + rest.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const s of [...head, rest]) {
    out.set(s, offset);
    offset += s.length;
  }
  return out;
}

/** Liest das eingebettete XMP-Paket (für Tests und spätere Prüfungen). */
export function readXmpFromJpeg(bytes: Uint8Array): string | null {
  if (!isJpeg(bytes)) return null;
  const dec = new TextDecoder();
  const ns = new TextEncoder().encode(XMP_NAMESPACE);
  let pos = 2;
  while (pos + 4 <= bytes.length && bytes[pos] === 0xff) {
    const marker = bytes[pos + 1];
    if (marker < 0xe0 || marker > 0xef) break;
    const len = (bytes[pos + 2] << 8) | bytes[pos + 3];
    if (marker === 0xe1) {
      const body = bytes.subarray(pos + 4, pos + 2 + len);
      const head = body.subarray(0, ns.length);
      if (head.every((b, i) => b === ns[i]) && body[ns.length] === 0) {
        return dec.decode(body.subarray(ns.length + 1));
      }
    }
    pos += 2 + len;
  }
  return null;
}
