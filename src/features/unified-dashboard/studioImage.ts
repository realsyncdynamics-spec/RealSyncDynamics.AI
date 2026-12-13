// Bildgenerierung in der Studio-Kachel „Bilder“ (AP-GS-02, 13.12.2026).
//
// Kein neuer KI-Weg: dieselbe `op: 'generate_image'` im bestehenden
// ai-gateway wie das Hero-Bildfeld im Landingpage-Builder (M6), mit
// Entitlement `siteos.builder`, Ratenlimit, Policy und Prüfpfad auf dem
// Server. Sichtbar nur mit `VITE_SITEOS_AI_IMAGE=on`; serverseitig bleibt die
// Erzeugung zusätzlich an `AI_GATEWAY_IMAGE_PROVIDER` gebunden.
import type { HeroMediaRatio } from '../../../packages/siteos-core/src/index';

/** Muss zu IMAGE_PROMPT_MIN/MAX_CHARS in supabase/functions/_shared/aiGateway/imageGeneration.ts passen. */
export const STUDIO_IMAGE_PROMPT_MIN = 3;
export const STUDIO_IMAGE_PROMPT_MAX = 1000;

export type StudioAspectRatio = '16:9' | '1:1' | '4:5';

/** 4:5 erzeugt das Gateway nicht; dann bleibt der Knopf gesperrt. */
export function studioImageRatio(ratio: StudioAspectRatio): HeroMediaRatio | null {
  if (ratio === '16:9' || ratio === '1:1') return ratio;
  return null;
}

/** Strukturierter Prompt, wenn er passt; sonst die Eingabe, gekürzt. Zu kurz → null. */
export function studioImagePrompt(userPrompt: string, masterPrompt: string): string | null {
  const master = masterPrompt.trim();
  if (master.length >= STUDIO_IMAGE_PROMPT_MIN && master.length <= STUDIO_IMAGE_PROMPT_MAX) return master;
  const plain = userPrompt.trim().slice(0, STUDIO_IMAGE_PROMPT_MAX).trim();
  return plain.length >= STUDIO_IMAGE_PROMPT_MIN ? plain : null;
}

/** Alt-Text aus dem Projektnamen, höchstens 160 Zeichen (IMAGE_ALT_MAX_CHARS). */
export function studioImageAlt(projectName: string): string {
  const name = projectName.trim() || 'Projekt';
  return `Marken-Visual für ${name}`.slice(0, 160);
}

/** Bytes eines `data:image/…;base64,…`-URI für die CreatorSeal-Registrierung. */
export function dataUriBytes(dataUri: string): Uint8Array | null {
  const match = /^data:image\/[a-z+.-]+;base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUri);
  if (!match) return null;
  const binary = atob(match[1]!);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
