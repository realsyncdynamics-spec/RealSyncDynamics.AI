// Budget-Ledger für Provider-Läufe: Reservierung VOR dem Aufruf, Abrechnung danach.
//
// Eine Instanz gilt für genau einen Lauf. Reservierung ist synchron, damit
// parallele Aufrufe innerhalb eines Laufs das Budget nicht doppelt verplanen.
// Persistenz (analog `ai_quota_reservations`) folgt in S-3.

import type { ProviderBudget } from './types.ts';

export interface BudgetReservation {
  readonly id: number;
  readonly amountUsd: number;
}

export type ReserveResult =
  | { ok: true; reservation: BudgetReservation }
  | { ok: false; scope: 'run' | 'month'; limitUsd: number; remainingUsd: number; requiredUsd: number };

/** Gültig = beide Obergrenzen > 0 und Monatsverbrauch eine endliche Zahl ≥ 0. */
export function isBudgetConfigured(budget: ProviderBudget | null | undefined): budget is ProviderBudget {
  return (
    !!budget &&
    Number.isFinite(budget.maxUsdPerRun) &&
    budget.maxUsdPerRun > 0 &&
    Number.isFinite(budget.maxUsdPerMonth) &&
    budget.maxUsdPerMonth > 0 &&
    Number.isFinite(budget.spentUsdThisMonth) &&
    budget.spentUsdThisMonth >= 0
  );
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;

export class BudgetLedger {
  private reservedUsd = 0;
  private chargedUsd = 0;
  private nextId = 1;
  private readonly open = new Map<number, number>();

  constructor(private readonly budget: ProviderBudget) {}

  /** Verbrauch dieses Laufs (abgerechnet + offen reserviert). */
  get committedUsd(): number {
    return round(this.chargedUsd + this.reservedUsd);
  }

  /** Abgerechnete Kosten dieses Laufs. */
  get spentUsd(): number {
    return round(this.chargedUsd);
  }

  remaining(): { runUsd: number; monthUsd: number } {
    return {
      runUsd: round(this.budget.maxUsdPerRun - this.committedUsd),
      monthUsd: round(this.budget.maxUsdPerMonth - this.budget.spentUsdThisMonth - this.committedUsd),
    };
  }

  /** Prüft, ob `amountUsd` noch passt, ohne zu reservieren. */
  check(amountUsd: number): ReserveResult | { ok: true } {
    const { runUsd, monthUsd } = this.remaining();
    if (amountUsd > runUsd) {
      return { ok: false, scope: 'run', limitUsd: this.budget.maxUsdPerRun, remainingUsd: Math.max(0, runUsd), requiredUsd: round(amountUsd) };
    }
    if (amountUsd > monthUsd) {
      return { ok: false, scope: 'month', limitUsd: this.budget.maxUsdPerMonth, remainingUsd: Math.max(0, monthUsd), requiredUsd: round(amountUsd) };
    }
    return { ok: true };
  }

  reserve(amountUsd: number): ReserveResult {
    if (!Number.isFinite(amountUsd) || amountUsd < 0) throw new Error('Ungültiger Reservierungsbetrag.');
    const fits = this.check(amountUsd);
    if (!fits.ok) return fits;
    const id = this.nextId++;
    this.open.set(id, amountUsd);
    this.reservedUsd += amountUsd;
    return { ok: true, reservation: { id, amountUsd } };
  }

  /** Bucht die Reservierung aus und rechnet den tatsächlichen Betrag ab. */
  settle(reservation: BudgetReservation, actualUsd: number): void {
    const held = this.open.get(reservation.id);
    if (held === undefined) throw new Error('Reservierung unbekannt oder bereits abgerechnet.');
    this.open.delete(reservation.id);
    this.reservedUsd -= held;
    this.chargedUsd += Math.max(0, actualUsd);
  }
}
