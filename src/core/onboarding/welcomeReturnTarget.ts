/**
 * Ziel nach `/welcome` für angemeldete Rückkehrer ohne echten Rücksprung
 * (`?next=` fehlt oder meint nur `/app/dashboard`) und ohne Post-Checkout-
 * Assistent (#1865).
 *
 * `/app/dashboard` übernimmt einen offenen Scanbericht nur bei genau einem
 * Arbeitsbereich und zeigt bei einem Fehlschlag nichts an. Bleibt die
 * Übernahme auf `/welcome` offen (z. B. mehrere Arbeitsbereiche, E-Mail noch
 * nicht bestätigt), muss die Person auf `/app/activation`: Nur dort gibt es
 * die bewusste Auswahl des Arbeitsbereichs und eine sichtbare Meldung.
 *
 * Die eigentliche Zielwahl (inkl. Erhalt von Parametern wie `beta=1`) liegt
 * in `resolvePostLoginDestination` (`features/auth/postLoginDestination.ts`).
 * Dieser Helfer liefert nur den Einrichtungsstand, den sie dafür bekommt.
 */

import type { ClaimOutcome } from '../../features/audit/pendingAudit';

export interface WelcomeOnboardingInput {
  /** `tenants.onboarded_at` gesetzt (`true`), fehlt (`false`), unbekannt (`null`). */
  tenantOnboarded: boolean | null;
  /** Ausgang der Übernahme auf `/welcome`; `null`, wenn keine lief. */
  claimOutcome: ClaimOutcome | null;
}

/**
 * Wiederholbar gescheitert heißt: Die Merknotiz ist noch da und die Übernahme
 * braucht eine Entscheidung oder einen weiteren Versuch. Endgültige Fehler
 * haben die Notiz bereits entfernt; dort hilft die Aktivierung nicht weiter.
 */
export function claimNeedsAttention(outcome: ClaimOutcome | null): boolean {
  return outcome?.status === 'failed' && outcome.retryable;
}

/**
 * Einrichtungsstand für `resolvePostLoginDestination`: Eine offene Übernahme
 * zählt wie „nicht eingerichtet“, damit die Person auf `/app/activation`
 * landet statt still auf dem Dashboard.
 */
export function welcomeOnboardingState(input: WelcomeOnboardingInput): boolean | null {
  if (claimNeedsAttention(input.claimOutcome)) return false;
  return input.tenantOnboarded;
}
