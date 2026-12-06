/**
 * Ziel nach `/welcome` für angemeldete Rückkehrer ohne `?next=` und ohne
 * Post-Checkout-Assistent (#1865).
 *
 * `/app/dashboard` übernimmt einen offenen Scanbericht nur bei genau einem
 * Arbeitsbereich und zeigt bei einem Fehlschlag nichts an. Bleibt die
 * Übernahme auf `/welcome` offen (z. B. mehrere Arbeitsbereiche, E-Mail noch
 * nicht bestätigt), muss die Person auf `/app/activation`: Nur dort gibt es
 * die bewusste Auswahl des Arbeitsbereichs und eine sichtbare Meldung.
 */

import type { ClaimOutcome } from '../../features/audit/pendingAudit';

export type WelcomeReturnTarget = '/app/activation' | '/app/dashboard';

export interface WelcomeReturnInput {
  /** `tenants.onboarded_at` ist gesetzt. */
  onboarded: boolean;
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

export function welcomeReturnTarget(input: WelcomeReturnInput): WelcomeReturnTarget {
  if (!input.onboarded) return '/app/activation';
  if (claimNeedsAttention(input.claimOutcome)) return '/app/activation';
  return '/app/dashboard';
}
