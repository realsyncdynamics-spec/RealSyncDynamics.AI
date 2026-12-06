// KI-Hinweis für Bot-Kanäle (Art. 50 Abs. 1 EU AI Act).
//
// Pflicht: Wer mit einem KI-System interagiert, muss spätestens bei der ersten
// Interaktion erfahren, dass er mit einer KI spricht bzw. schreibt. Das
// Website-Widget erledigt das über AIDisclosureNotice.tsx. Dieses Modul deckt
// WhatsApp ab (REA-Radar 02.12.2026). Der Telefonpfad bekommt seinen Hinweis
// über #2443 (_shared/voice-disclosure.ts, vor <Gather>, nicht unterbrechbar).
//
// Regel: Die erste Bot-Nachricht einer Konversation trägt den Hinweis. Ob es
// schon eine Bot-Nachricht gab, ergibt sich aus dem gespeicherten Verlauf
// (role = 'assistant'). Folgenachrichten bekommen ihn nicht erneut.
//
// Reine Funktionen ohne Deno-Imports, damit Vitest sie direkt laden kann.
//
// WORTLAUT FREIGEGEBEN: Inhaber Dominik Steiner, 02.12.2026 (Rechtstext).
// Jede Änderung an AI_DISCLOSURE_TEXT oder BOT_TOPIC_RULES braucht eine neue
// Einzel-Freigabe; dann auch dieses Datum anpassen.

export const AI_DISCLOSURE_WORDING_STATUS = 'FREIGEGEBEN_2026-12-02' as const;

export type DisclosureChannel = 'whatsapp';

export const AI_DISCLOSURE_TEXT: Record<DisclosureChannel, string> = {
  // Bewusst ohne Angebot „Mitarbeiter verlangen“: Eine Übergabe per Stichwort
  // gibt es im Code noch nicht, der Hinweis darf nichts versprechen.
  whatsapp: 'Hinweis: Sie schreiben mit einem KI-Assistenten.',
};

// Erkennt nur den freigegebenen Wortlaut selbst. Bewusst KEINE unscharfe
// Erkennung („KI-Assistent“ irgendwo im Text): Die erste Antwort kann vom
// Modell stammen und per Prompt-Injection z. B. „Ich bin kein KI-Assistent“
// enthalten — das darf den Hinweis weder unterdrücken noch im Prüfpfad als
// gegeben gelten (Security-Review 02.12.2026).
export function alreadyDisclosesAi(text: string, channel: DisclosureChannel): boolean {
  return text.trimStart().startsWith(AI_DISCLOSURE_TEXT[channel]);
}

/** true, solange der Bot in dieser Konversation noch nichts gesagt hat. */
export function needsAiDisclosure(prior: ReadonlyArray<{ role: string }>): boolean {
  return !prior.some((m) => m.role === 'assistant');
}

export interface DisclosedReply {
  text: string;
  /** true, wenn der Hinweis in `text` enthalten ist (eingefügt oder schon vorhanden). */
  disclosed: boolean;
}

/**
 * Setzt den KI-Hinweis vor die Antwort, wenn es die erste Bot-Nachricht der
 * Konversation ist. Gibt zusätzlich zurück, ob der Hinweis enthalten ist —
 * das landet als `ai_disclosure: true` in den Nachrichten-Metadaten
 * (Prüfpfad).
 */
export function applyAiDisclosure(
  reply: string,
  channel: DisclosureChannel,
  prior: ReadonlyArray<{ role: string }>,
): DisclosedReply {
  if (!needsAiDisclosure(prior)) return { text: reply, disclosed: false };
  if (alreadyDisclosesAi(reply, channel)) return { text: reply, disclosed: true };
  return { text: `${AI_DISCLOSURE_TEXT[channel]}\n\n${reply}`, disclosed: true };
}

/** Metadaten-Ergänzung für insertMessage (nur wenn der Hinweis enthalten ist). */
export function disclosureMetadata(d: DisclosedReply): Record<string, unknown> {
  return d.disclosed
    ? { ai_disclosure: true, ai_disclosure_wording: AI_DISCLOSURE_WORDING_STATUS }
    : {};
}
