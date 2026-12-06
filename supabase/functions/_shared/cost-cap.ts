// P4-impl-3 — Cap-Enforcement-Middleware vor LLM-Calls
// (docs/architecture/runtime-kernel-rfc.md §P4.3 + §6 P4-impl-3)
//
// Thin TS wrappers around two SECURITY DEFINER RPCs from
// 20260604000000_economic_intelligence.sql:
//
//   cost_check_and_reserve(tenant_id, cost_kind, units, unit_price, attribution)
//     → per-tenant pg_advisory_xact_lock before reading monthly usage,
//       then inserts a reservation in the same transaction when allowed.
//       Race-safe for concurrent LLM reservations after A3 migration
//       (20261030001500_cost_ledger_atomic_reserve.sql).
//
//   cost_writer_settle(reservation_id, cost_kind, units_actual, unit_price)
//     → settles the open reservation to measured cost, or writes a
//       reversal + measured correction after an A2 estimated sweep.
//       A second settle for the same reservation is rejected.
//
// Expired reservations remain charged at the reserved estimate when
// cost_sweep_expired_reservations is invoked. A2 does not schedule that
// sweeper automatically; its operational cadence requires a separate decision.

type AdminClient = {
  rpc(
    fn: string,
    args: Record<string, unknown>
  ): Promise<{ data: unknown; error: { message: string } | null }>;
};

export type CostDecision = 'allow' | 'warn' | 'throttle';

export class CostCapError extends Error {
  decision: 'throttle';
  capRemaining: number;
  capUsed: number;
  capTotal: number;
  constructor(args: { capRemaining: number; capUsed: number; capTotal: number }) {
    super(`cost cap reached (used ${args.capUsed} of ${args.capTotal} USD)`);
    this.decision = 'throttle';
    this.capRemaining = args.capRemaining;
    this.capUsed = args.capUsed;
    this.capTotal = args.capTotal;
  }
}

export interface ReservationAttribution {
  agentRef?: string | null;
  flowRef?: string | null;
  traceId?: string | null;
  causationEvent?: string | null;
}

export interface ReserveLlmBudgetArgs extends ReservationAttribution {
  tenantId: string;
  /** Combined estimated USD for the planned call (input + output). */
  estimatedUsd: number;
}

export interface ReserveResult {
  decision: CostDecision;
  /** null when decision === 'throttle' (no row inserted). */
  reservationId: string | null;
  capRemaining: number;
  capUsed: number;
  capTotal: number;
}

export async function reserveLlmBudget(
  admin: AdminClient,
  args: ReserveLlmBudgetArgs
): Promise<ReserveResult> {
  if (!args.agentRef && !args.flowRef && !args.traceId) {
    throw new Error(
      'cost-cap: attribution required — set at least one of agentRef, flowRef, traceId'
    );
  }
  if (args.estimatedUsd < 0) {
    throw new Error('cost-cap: estimatedUsd must be non-negative');
  }

  const attribution: Record<string, string> = {};
  if (args.agentRef) attribution.agent_ref = args.agentRef;
  if (args.flowRef) attribution.flow_ref = args.flowRef;
  if (args.traceId) attribution.trace_id = args.traceId;
  if (args.causationEvent) attribution.causation_event = args.causationEvent;

  const { data, error } = await admin.rpc('cost_check_and_reserve', {
    p_tenant_id: args.tenantId,
    p_cost_kind: 'llm_input',
    p_units_estimate: 1,
    p_unit_price_usd: args.estimatedUsd,
    p_attribution: attribution,
  });

  if (error) {
    throw new Error(`cost-cap reserve failed: ${error.message}`);
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== 'object') {
    throw new Error('cost-cap reserve: empty RPC result');
  }

  const r = row as {
    decision: CostDecision;
    reservation_id: string | null;
    cap_remaining: number | string;
    cap_used: number | string;
    cap_total: number | string;
  };

  const result: ReserveResult = {
    decision: r.decision,
    reservationId: r.reservation_id,
    capRemaining: Number(r.cap_remaining),
    capUsed: Number(r.cap_used),
    capTotal: Number(r.cap_total),
  };

  if (result.decision === 'throttle') {
    throw new CostCapError({
      capRemaining: result.capRemaining,
      capUsed: result.capUsed,
      capTotal: result.capTotal,
    });
  }

  return result;
}

export interface SettleLlmBudgetArgs {
  reservationId: string;
  /** Final cost dimension for the settled row. */
  costKind: 'llm_input' | 'llm_output';
  /** Actual consumed units (tokens, GB-hours, …). */
  unitsActual: number;
  /** USD per unit (e.g. blended USD per token). */
  unitPriceUsd: number;
}

export async function settleLlmBudget(
  admin: AdminClient,
  args: SettleLlmBudgetArgs
): Promise<{ ledgerRowId: number }> {
  if (args.unitsActual < 0 || args.unitPriceUsd < 0) {
    throw new Error('cost-cap settle: unitsActual and unitPriceUsd must be non-negative');
  }
  const { data, error } = await admin.rpc('cost_writer_settle', {
    p_reservation_id: args.reservationId,
    p_cost_kind: args.costKind,
    p_units_actual: args.unitsActual,
    p_unit_price_usd: args.unitPriceUsd,
  });
  if (error) {
    throw new Error(`cost-cap settle failed: ${error.message}`);
  }
  return { ledgerRowId: Number(data) };
}

// ---------------------------------------------------------------------------
// S1 (runtime-security-plan-2026-12): eine Reservierung wird auf jedem Pfad
// genau einmal abgeschlossen. Keine neue Budgetlogik, keine Migration: die
// Freigabe ist ein Settle auf gemessen 0 über cost_writer_settle. Ein zweiter
// Abschluss derselben Reservierung lehnt die RPC ab (keine Doppelgutschrift).
// ---------------------------------------------------------------------------

export type LlmReservationOutcome =
  /** Anbieter hat geantwortet; Verbrauch gemessen (auch 0 Tokens). */
  | { kind: 'measured'; usd: number; units: number }
  /** Nachweislich nicht an den Anbieter gesendet → vollständig freigeben. */
  | { kind: 'not_sent'; reason: string }
  /**
   * Verbrauch unbekannt (z. B. Timeout nach dem Senden). Nicht pauschal
   * stornieren: die Reservierung bleibt offen und zählt im laufenden Monat
   * zum Schätzwert gegen den Deckel (fail-closed). Erst ein Aufruf von
   * cost_sweep_expired_reservations verbucht sie als llm_estimate; ein
   * späterer gemessener Settle korrigiert per Storno (corrects_id).
   * ACHTUNG: Der Sweep ist im Repo NICHT zeitgesteuert (kein cron.schedule,
   * siehe 20261028170000_cost_ledger_fail_closed.sql). Ohne Einplanung fällt
   * eine offene Reservierung zum Monatswechsel aus der Deckelsumme und wird
   * nie als Kosten verbucht. Einplanung = eigene, freizugebende Migration.
   */
  | { kind: 'unknown'; reason: string };

export type LlmReservationFinalization = 'settled' | 'released' | 'left_for_sweep' | 'failed';

export async function finalizeLlmReservation(
  admin: AdminClient,
  reservationId: string,
  outcome: LlmReservationOutcome,
  context: { toolKey?: string | null } = {},
): Promise<LlmReservationFinalization> {
  if (outcome.kind === 'unknown') {
    console.warn(JSON.stringify({
      level: 'warn', scope: 'cost_cap_reservation_left_for_sweep',
      reservation_id: reservationId, tool_key: context.toolKey ?? null, reason: outcome.reason,
    }));
    return 'left_for_sweep';
  }

  let unitsActual = 0;
  let unitPriceUsd = 0;
  if (outcome.kind === 'measured') {
    const usd = Number.isFinite(outcome.usd) && outcome.usd > 0 ? outcome.usd : 0;
    const units = Number.isFinite(outcome.units) && outcome.units > 0 ? outcome.units : 0;
    if (units > 0) {
      unitsActual = units;
      unitPriceUsd = usd / units;
    } else if (usd > 0) {
      unitsActual = 1;
      unitPriceUsd = usd;
    }
  }

  try {
    await settleLlmBudget(admin, {
      reservationId,
      costKind: 'llm_input',
      unitsActual,
      unitPriceUsd,
    });
    return outcome.kind === 'measured' ? 'settled' : 'released';
  } catch (e) {
    // Nachvollziehbares Event ohne Prompt/Eingabe. Die Reservierung bleibt
    // offen und zählt im laufenden Monat zum Schätzwert gegen den Deckel
    // (fail-closed: eher zu viel als zu wenig). Verbucht wird sie erst durch
    // einen Sweep-Aufruf; der Sweep ist nicht zeitgesteuert (siehe oben).
    console.error(JSON.stringify({
      level: 'error', scope: 'cost_cap_settle_failed',
      reservation_id: reservationId, tool_key: context.toolKey ?? null,
      outcome: outcome.kind, message: (e as Error)?.message ?? String(e),
    }));
    return 'failed';
  }
}
