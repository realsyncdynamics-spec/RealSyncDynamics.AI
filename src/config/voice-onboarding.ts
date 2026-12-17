/**
 * Anzeige-Schalter für die Übergabe aus dem Voice-Selbst-Onboarding (`/voice/start`).
 *
 * `VITE_VOICE_ONBOARDING_HANDOFF_ENABLED=true` im Build schaltet die Seite frei.
 * Default = aus: Die Seite merkt sich dann nichts und schreibt nichts.
 * Kaufen und Freischalten entscheidet weiter allein der Server
 * (checkout-voice-agent, stripe-webhook, provision-voice-agent).
 */
export function voiceOnboardingHandoffEnabled(
  raw: unknown = import.meta.env?.VITE_VOICE_ONBOARDING_HANDOFF_ENABLED,
): boolean {
  return String(raw ?? '').trim().toLowerCase() === 'true';
}
