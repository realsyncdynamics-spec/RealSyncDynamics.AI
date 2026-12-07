// Herkunftsprüfung generierter Bilder vor dem Speichern (M6).
//
// Der Block-Editor darf ein Hero-Bild nur als `kind: 'generated'` setzen
// (siteos-core `media.ts`). Ob es tatsächlich aus dem ai-gateway dieses
// Mandanten stammt, prüft der Server hier — vor `applySiteEdits`:
//
//   1. Die Bytes im `data:`-URI ergeben die angegebene SHA-256.
//   2. Es gibt einen Abschluss `ai:call` mit `op = generate_image`, derselben
//      `request_id` und derselben `output_sha256` für DIESEN Mandanten in
//      `ai_evidence_events` (append-only, Hash-Kette).
//
// Bilder, deren Prüfsumme schon im gespeicherten Blueprint steht, sind
// belegt und werden nicht erneut geprüft. Scheitert eine Prüfung, lehnt der
// Server die ganze Bearbeitung ab (422) — kein stilles Weglassen, keine
// Teilübernahme.
//
// Ohne Deno-/jsr-Importe, damit Vitest das Modul direkt testen kann.

import {
  generatedImageClaims,
  generatedImageHashes,
  jpegDataUriPayload,
  type GeneratedImageClaim,
  type PageEdit,
  type SiteBlueprint,
} from '../../../packages/siteos-core/src/index.ts';

/** Mehr neue Bilder pro Speichern sind im Editor nicht vorgesehen. */
export const MAX_NEW_IMAGES_PER_EDIT = 5;

export interface ImageEvidenceLookup {
  /** true, wenn ein passender Abschluss für Mandant, request_id und Prüfsumme existiert. */
  (args: { tenantId: string; requestId: string; sha256: string }): Promise<boolean>;
}

export type ImageVerification =
  | { ok: true; verified: number }
  | { ok: false; status: number; code: string; message: string };

async function sha256HexOfBase64(b64: string): Promise<string> {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  const buf = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function verifyGeneratedImages(args: {
  tenantId: string;
  stored: SiteBlueprint;
  edits: PageEdit[];
  lookup: ImageEvidenceLookup;
}): Promise<ImageVerification> {
  const known = generatedImageHashes(args.stored.pages);
  const claims: GeneratedImageClaim[] = generatedImageClaims(args.edits, known);
  if (claims.length === 0) return { ok: true, verified: 0 };

  const unique = new Map(claims.map((c) => [`${c.requestId}:${c.sha256}`, c]));
  if (unique.size > MAX_NEW_IMAGES_PER_EDIT) {
    return { ok: false, status: 400, code: 'BAD_REQUEST', message: `at most ${MAX_NEW_IMAGES_PER_EDIT} new images per edit` };
  }

  for (const claim of unique.values()) {
    const payload = jpegDataUriPayload(claim.src);
    let actual: string | null = null;
    try {
      actual = payload ? await sha256HexOfBase64(payload) : null;
    } catch {
      actual = null;
    }
    if (actual !== claim.sha256) {
      return { ok: false, status: 422, code: 'IMAGE_PROVENANCE_UNVERIFIED', message: 'image bytes do not match the stated sha256' };
    }
    const found = await args.lookup({ tenantId: args.tenantId, requestId: claim.requestId, sha256: claim.sha256 });
    if (!found) {
      return {
        ok: false,
        status: 422,
        code: 'IMAGE_PROVENANCE_UNVERIFIED',
        message: 'image has no completed generate_image evidence for this tenant',
      };
    }
  }
  return { ok: true, verified: unique.size };
}

/** Lookup gegen `ai_evidence_events` (service_role, mandantengebunden). */
export function evidenceLookup(
  // deno-lint-ignore no-explicit-any
  admin: any,
): ImageEvidenceLookup {
  return async ({ tenantId, requestId, sha256 }) => {
    const { data, error } = await admin
      .from('ai_evidence_events')
      .select('id')
      .eq('tenant_id', tenantId)
      .eq('event_type', 'ai:call')
      .eq('evidence->>op', 'generate_image')
      .eq('evidence->>request_id', requestId)
      .eq('evidence->>output_sha256', sha256)
      .limit(1);
    // Fehler der Abfrage = nicht belegt (fail-closed).
    if (error) return false;
    return Array.isArray(data) && data.length > 0;
  };
}
