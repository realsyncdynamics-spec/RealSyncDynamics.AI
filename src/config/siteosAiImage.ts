/**
 * Schalter für das KI-Bildfeld im Landingpage-Builder (M6).
 *
 * Default = aus. Erst `VITE_SITEOS_AI_IMAGE=on` im Build blendet das Feld
 * „Bild“ im Hero-Block ein. Serverseitig bleibt die Generierung zusätzlich
 * an `AI_GATEWAY_IMAGE_PROVIDER` gebunden; dieser Schalter steuert nur die UI
 * (Entscheidung Owner 07.12.2026: Bildfeature bleibt aus, bis der Provider
 * gesetzt ist).
 */
const raw = (import.meta.env?.VITE_SITEOS_AI_IMAGE ?? 'off').toString().toLowerCase();

export const SITEOS_AI_IMAGE_ENABLED: boolean = raw === 'on' || raw === 'true' || raw === '1';
