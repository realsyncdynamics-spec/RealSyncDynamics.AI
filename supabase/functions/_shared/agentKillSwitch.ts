// Not-Aus (Kill Switch) je Mandant — M1 CP-02.
//
// Quelle: das bestehende Feld `public.agent_configuration.enabled`
// (Migration 20260706011047, tenant_id UNIQUE, Default true; seit
// 20260927120000 schreibt nur service_role). KEINE neue Tabelle/Migration.
//
// Semantik (Entscheidung CHIEF, PR #2523):
//   Zeile mit enabled = false  → Mandant gesperrt: alle KI-Aufrufe im
//                                ai-gateway und Agentenläufe in
//                                enterprise-ai-os-agents-run → 403 AGENT_DISABLED
//   keine Zeile / enabled true → aktiv (Default der Spalte ist true;
//   bzw. NULL                    NULL ist kein ausdrückliches Abschalten)
//   Lesefehler / kein Client   → wirft → Aufrufer antwortet 503
//                                KILL_SWITCH_UNAVAILABLE (fail-closed)
//
// Gelesen wird frisch pro Aufruf (kein Cache über den Request hinaus), damit
// ein gesetzter Not-Aus sofort greift. Der Mandant kommt IMMER aus dem
// verifizierten Principal (requireAuthAndTenant bzw. signierte Bestätigung),
// nie aus dem Request-Body.
//
// Ohne Deno-/jsr-Importe, damit vitest das Modul direkt prüfen kann.

import { jsonError, type CorsHeaders } from './gateway.ts';

export const AGENT_DISABLED_CODE = 'AGENT_DISABLED';
export const KILL_SWITCH_UNAVAILABLE_CODE = 'KILL_SWITCH_UNAVAILABLE';
/** Grund im Evidence-/Audit-Eintrag `ai:call_blocked`. */
export const KILL_SWITCH_REASON = 'kill_switch';

export const AGENT_DISABLED_MESSAGE =
  'Anfrage abgelehnt: KI-Funktionen sind für diesen Arbeitsbereich per Not-Aus deaktiviert.';
export const KILL_SWITCH_UNAVAILABLE_MESSAGE =
  'Anfrage abgelehnt: Der Not-Aus-Status ist nicht prüfbar.';

export type KillSwitchState = 'active' | 'disabled';

/** Minimaler Ausschnitt des Supabase-Clients (service_role), den der Leser braucht. */
export interface KillSwitchClient {
  // deno-lint-ignore no-explicit-any
  from: (table: string) => any;
}

/**
 * Liest den Not-Aus frisch aus `agent_configuration`. Wirft bei fehlendem
 * Mandanten, fehlendem Client, DB-Fehler oder unklarer Antwort.
 */
export async function readAgentKillSwitch(
  admin: KillSwitchClient | null | undefined,
  tenantId: string,
): Promise<KillSwitchState> {
  if (!tenantId) throw new Error('kill switch check without tenant');
  if (!admin || typeof admin.from !== 'function') throw new Error('kill switch admin client not configured');
  const { data, error } = await admin
    .from('agent_configuration')
    .select('enabled')
    .eq('tenant_id', tenantId)
    .maybeSingle();
  if (error) throw new Error(`kill switch read failed: ${String(error.message ?? error).slice(0, 160)}`);
  if (data === null || data === undefined) return 'active';
  if (typeof data !== 'object') throw new Error('kill switch read returned invalid row');
  return (data as { enabled?: unknown }).enabled === false ? 'disabled' : 'active';
}

export type KillSwitchDecision =
  | { ok: true }
  | { ok: false; status: 403 | 503; code: string; message: string };

/** Übersetzt Lesen → Entscheidung. Jeder Fehler und jede unklare Antwort sperrt. */
export async function decideKillSwitch(read: () => Promise<KillSwitchState>): Promise<KillSwitchDecision> {
  let state: KillSwitchState;
  try {
    state = await read();
  } catch {
    return { ok: false, status: 503, code: KILL_SWITCH_UNAVAILABLE_CODE, message: KILL_SWITCH_UNAVAILABLE_MESSAGE };
  }
  if (state === 'active') return { ok: true };
  if (state === 'disabled') return { ok: false, status: 403, code: AGENT_DISABLED_CODE, message: AGENT_DISABLED_MESSAGE };
  return { ok: false, status: 503, code: KILL_SWITCH_UNAVAILABLE_CODE, message: KILL_SWITCH_UNAVAILABLE_MESSAGE };
}

export interface AgentRunGuardInput {
  admin: KillSwitchClient | null | undefined;
  /** Geprüfter Mandant (auth.tenantId), nie der Body-Claim. */
  tenantId: string;
  /** Verifizierte Nutzer-ID aus dem JWT. */
  actor: string;
  agentId: string;
  corsHeaders: CorsHeaders;
  log?: (line: Record<string, unknown>) => void;
}

/**
 * Not-Aus für enterprise-ai-os-agents-run: VOR dem Agentenlauf. null = weiter;
 * Response = Lauf abgelehnt (403/503). Bei Ablehnung wird ein Audit-Eintrag
 * `ai:call_blocked` (Grund `kill_switch`) in `enterprise_ai_audit_events`
 * geschrieben; scheitert das, bleibt die Ablehnung bestehen (Alarm im Log).
 */
export async function guardAgentRun(input: AgentRunGuardInput): Promise<Response | null> {
  const log = input.log ?? ((line: Record<string, unknown>) => console.log(JSON.stringify(line)));
  const decision = await decideKillSwitch(() => readAgentKillSwitch(input.admin, input.tenantId));
  if (decision.ok) return null;
  log({
    scope: 'agents-run-kill-switch',
    event: decision.code === AGENT_DISABLED_CODE ? 'denied' : 'check_failed',
    severity: decision.code === AGENT_DISABLED_CODE ? 'warning' : 'critical',
    tenant_id: input.tenantId,
    agent_id: input.agentId,
    code: decision.code,
  });
  try {
    if (!input.admin || typeof input.admin.from !== 'function') throw new Error('audit client not configured');
    const { error } = await input.admin.from('enterprise_ai_audit_events').insert({
      tenant_id: input.tenantId,
      actor: input.actor,
      action: 'ai:call_blocked',
      system_name: input.agentId || null,
      risk_level: 'unknown',
      metadata: {
        source: 'enterprise-ai-os-agents-run',
        reason: KILL_SWITCH_REASON,
        reasons: [KILL_SWITCH_REASON, decision.code],
        error_code: decision.code,
        agent_id: input.agentId || null,
      },
    });
    if (error) throw new Error(String(error.message ?? error));
  } catch (e) {
    log({
      scope: 'agents-run-kill-switch',
      event: 'audit_failed',
      severity: 'critical',
      alert: true,
      tenant_id: input.tenantId,
      agent_id: input.agentId,
      error: String((e as Error)?.message ?? e).slice(0, 200),
    });
  }
  return jsonError(decision.status, decision.code, decision.message, input.corsHeaders);
}
