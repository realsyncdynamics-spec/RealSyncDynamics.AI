// ai-disclosure — KI-Hinweis für Bot-Kanäle (Art. 50 Abs. 1 EU AI Act).
//
// Art. 50 Abs. 1 verlangt, dass Personen informiert werden, wenn sie mit
// einem KI-System interagieren — spätestens bei der ersten Interaktion.
// Das Website-Widget zeigt dafür `AIDisclosureNotice.tsx`; WhatsApp und
// Telefon hatten bisher keinen Hinweis (REA-Radar 02.12.2026, AP 3).
//
// Regeln dieses Moduls:
//   * WhatsApp/Telegram: Die ERSTE Bot-Antwort eines Gesprächs trägt den
//     Hinweis als eigene Zeile. Folgeantworten nicht (keine Dopplung).
//     „Erste Antwort“ = im gespeicherten Verlauf gibt es noch keine
//     Assistenten-Nachricht.
//   * Telefon: Die Begrüßung beim ersten Hit eines Anrufs trägt den Hinweis,
//     sofern die konfigurierte Begrüßung ihn nicht schon enthält.
//
// Reine Funktionen ohne Deno-/Supabase-Imports, damit sie in Vitest laufen.
//
// WORTLAUT: Die Texte unten sind ein ENTWURF. Sie sind ein Rechtstext und
// brauchen die Einzel-Freigabe des Inhabers, bevor der Kanal produktiv geht.
// Sie versprechen bewusst keine Übergabe an Menschen, weil diese im
// WhatsApp-Kanal noch nicht technisch umgesetzt ist.

/** Hinweis für Textkanäle (WhatsApp, Telegram). Entwurf, freigabepflichtig. */
export const AI_DISCLOSURE_TEXT =
  'Hinweis: Sie schreiben mit einem KI-Assistenten, nicht mit einem Menschen.';

/** Hinweis für Telefon. Entwurf, freigabepflichtig. */
export const AI_DISCLOSURE_VOICE =
  'Hinweis: Sie sprechen mit einem KI-Assistenten, nicht mit einem Menschen.';

/** Standard-Begrüßung am Telefon, falls der Bot keine eigene hat. */
export function defaultVoiceGreeting(botName: string): string {
  const name = botName.trim();
  return name
    ? `Hallo, hier ist der KI-Assistent ${name}. Wie kann ich Ihnen helfen?`
    : 'Hallo, hier ist der KI-Assistent. Wie kann ich Ihnen helfen?';
}

// Bewusst eng: Nur ausdrückliche Nennung von „KI“ oder „künstliche
// Intelligenz“ zählt als Hinweis. „Digitaler Assistent“ oder „virtuell“
// allein reicht nicht, weil daraus nicht eindeutig hervorgeht, dass ein
// KI-System antwortet.
const DISCLOSURE_PATTERN = /(^|[^\p{L}])KI([^\p{L}]|$)|künstlich\p{L}*\s+Intelligenz/iu;

/** Enthält der Text bereits einen ausdrücklichen KI-Hinweis? */
export function hasAiDisclosure(text: string | null | undefined): boolean {
  if (!text) return false;
  return DISCLOSURE_PATTERN.test(text);
}

/**
 * Begrüßung für den ersten Hit eines Anrufs. Konfigurierte Begrüßung bleibt
 * erhalten; fehlt darin der KI-Hinweis, wird er vorangestellt.
 */
export function voiceGreetingWithDisclosure(
  greeting: string | null | undefined,
  botName: string,
): string {
  const base = (greeting ?? '').trim() || defaultVoiceGreeting(botName);
  return hasAiDisclosure(base) ? base : `${AI_DISCLOSURE_VOICE} ${base}`;
}

/** Ist dies die erste Bot-Antwort im Gespräch? */
export function isFirstAssistantTurn(
  history: ReadonlyArray<{ role: string }>,
): boolean {
  return !history.some((m) => m.role === 'assistant');
}

/**
 * Antwort für Textkanäle: Bei der ersten Bot-Antwort wird der Hinweis als
 * eigene Zeile vorangestellt (außer die Antwort enthält ihn schon).
 * Rückgabe enthält, ob ein Hinweis gegeben wurde — für den Prüfpfad.
 */
export function withFirstReplyDisclosure(
  reply: string,
  firstTurn: boolean,
): { text: string; disclosed: boolean } {
  if (!firstTurn || hasAiDisclosure(reply)) return { text: reply, disclosed: false };
  return { text: `${AI_DISCLOSURE_TEXT}\n\n${reply}`, disclosed: true };
}
