// aiToolPep — Policy-Durchsetzungspunkt (PEP) für runAiTool.
//
// Befund (Prüfbericht 06.12.2026, origin/main @ 0f1caa87): runAiTool
// (_shared/ai.ts) ruft Anbieter ohne PDP-Prüfung auf. Darüber laufen
// bot-chat, whatsapp-webhook, bot-voice-webhook, browser-execute (Planung),
// kodee-advise, kodee-diagnose und ai-invoke. Der ai-gateway prüft dieselbe
// Art Aufruf bereits über den PDP — zwei Wege, zwei Regeln.
//
// Dieses Modul legt den GLEICHEN Kontrollvertrag vor runAiTool:
//   - derselbe Schalter `AI_GATEWAY_ENFORCEMENT` (off | shadow | enforce),
//   - dieselbe Hülle `guardedDecide` (fail-closed bei Fehler, Timeout,
//     unklarer Antwort — in shadow UND enforce),
//   - dieselbe Aktionsform wie der Gateway (`invoke` / `ai_gateway` /
//     `prompt_sent`), damit Mandanten-Policies für KI-Aufrufe auf beiden
//     Wegen gleich greifen. `payload.path = 'ai_tool'` unterscheidet den Weg.
//
// Bewertet werden nur strukturierte Fakten (Werkzeug, Anbieter, Modell,
// Residenz) — nie Prompt-Text oder Modellausgabe (Selbstkritik K6,
// _shared/pdp/toolcall.ts).
//
// Rein und importfrei bis auf Typen: läuft in Deno und vitest. Die echte
// `decide`-Funktion verdrahtet _shared/ai.ts.

import { guardedDecide, type EnforcementMode } from './aiGateway/pdpGuard.ts';
import type { DecisionRequest, DecisionResult } from './pdp/core.ts';

export interface AiToolPolicyContext {
  tenantId: string;
  userId: string | null;
  toolKey: string;
  provider: string;
  modelId: string;
  residency: string;
}

export interface AiToolPepDeps {
  mode: EnforcementMode;
  timeoutMs?: number;
  decide: (request: DecisionRequest) => Promise<DecisionResult>;
  log?: (line: Record<string, unknown>) => void;
}

export type AiToolPolicyOutcome =
  | { allowed: true; decision: DecisionResult | null; mode: EnforcementMode }
  | { allowed: false; status: number; code: string; message: string; decision: DecisionResult | null };

export const AI_TOOL_PEP_SCOPE = 'ai-tool-pep';

/** Entscheidungsanfrage — nur strukturierte Felder, kein Eingabetext. */
export function buildAiToolDecisionRequest(ctx: AiToolPolicyContext): DecisionRequest {
  return {
    contract: 'v1',
    tenant_id: ctx.tenantId,
    principal: ctx.userId ? { type: 'user', id: ctx.userId } : { type: 'service' },
    action: { verb: 'invoke', channel: 'ai_gateway', event_type: 'prompt_sent' },
    target: { model: ctx.modelId, vendor: ctx.provider },
    payload: { path: 'ai_tool', residency: ctx.residency, tool_key: ctx.toolKey },
    context: { feature: `ai_tool:${ctx.toolKey}` },
  } as DecisionRequest;
}

/**
 * Prüft einen runAiTool-Aufruf vor Budgetreservierung und Anbieteraufruf.
 *
 *   off      → erlaubt, keine Prüfung (wie im Gateway; bewusster Betreiberschalter)
 *   shadow   → Entscheidung wird protokolliert, blockiert nicht;
 *              PDP-Fehler/Timeout/unklar → BLOCKIERT (fail-closed)
 *   enforce  → block / require_approval → 403, Fehler → 503
 */
export async function checkAiToolPolicy(
  deps: AiToolPepDeps,
  ctx: AiToolPolicyContext,
): Promise<AiToolPolicyOutcome> {
  const log = deps.log ?? ((l) => console.error(JSON.stringify(l)));
  if (!ctx.tenantId) {
    return {
      allowed: false, status: 403, code: 'TENANT_REQUIRED',
      message: 'Anfrage abgelehnt: Ohne Mandant keine Richtlinienprüfung.', decision: null,
    };
  }
  const guarded = await guardedDecide<DecisionResult>({
    mode: deps.mode,
    timeoutMs: deps.timeoutMs,
    scope: AI_TOOL_PEP_SCOPE,
    log,
    decide: () => deps.decide(buildAiToolDecisionRequest(ctx)),
  });

  if (guarded.kind === 'off') return { allowed: true, decision: null, mode: 'off' };

  if (guarded.kind === 'deny') {
    log({
      scope: AI_TOOL_PEP_SCOPE, event: 'denied', mode: deps.mode, code: guarded.code,
      tenant_id: ctx.tenantId, tool_key: ctx.toolKey, provider: ctx.provider,
      decision: guarded.result?.decision ?? null,
      policies: guarded.result?.matched_policy_ids ?? [],
    });
    return {
      allowed: false, status: guarded.status, code: guarded.code,
      message: guarded.message, decision: guarded.result,
    };
  }

  const result = guarded.result;
  if (result.matched_policy_ids.length > 0) {
    log({
      scope: AI_TOOL_PEP_SCOPE, event: 'decision', mode: deps.mode,
      tenant_id: ctx.tenantId, tool_key: ctx.toolKey, provider: ctx.provider,
      decision: result.decision, policies: result.matched_policy_ids,
      snapshot: result.snapshot_version,
    });
  }
  return { allowed: true, decision: result, mode: deps.mode };
}
