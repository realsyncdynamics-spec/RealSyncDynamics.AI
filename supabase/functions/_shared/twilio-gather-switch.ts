// Schalter für den Twilio-Gather-Pfad (bot-voice-webhook, Modus A).
//
// Voice-Schicht: Telefonie läuft künftig über EINEN Gateway (vva-sip-webhook,
// xAI Grok über SIP). Der ältere Twilio-<Gather>-Pfad wird damit überflüssig und
// soll ohne Code-Löschung abschaltbar sein — erst stilllegen, nach 30 Tagen ohne
// Nutzung entfernen.
//
// VOICE_TWILIO_GATHER_DISABLED === 'true':
//   * neue Anrufe → <Reject reason="busy"/> (nicht angenommen, nicht berechnet)
//   * laufende Anrufe (Folge-Hit mit SpeechResult) laufen innerhalb ihrer
//     Reservierung zu Ende — kein Abbruch mitten im Satz
//   * Status-Callbacks werden weiter abgerechnet
// Jeder andere Wert (auch fehlend) → unverändertes Verhalten.
//
// Ohne Supabase-/Deno-Import, damit Vitest die Regel prüfen kann.

export type TwilioGatherDecision = 'proceed' | 'reject_new_call';

export function isTwilioGatherDisabled(value: string | null | undefined): boolean {
  return value === 'true';
}

/** Nach Signatur, Nummernbindung und Status-Callback-Abrechnung aufrufen. */
export function twilioGatherDecision(disabled: boolean, speechResult: string): TwilioGatherDecision {
  if (!disabled) return 'proceed';
  return speechResult.trim() ? 'proceed' : 'reject_new_call';
}
