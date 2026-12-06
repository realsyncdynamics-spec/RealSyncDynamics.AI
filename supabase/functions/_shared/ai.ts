// Programmatic invocation of an AI tool — same pipeline as the ai-invoke
// HTTP function, but callable directly from another edge function.
//
// Pipeline:
//   gateFeature(ai.tool.<key> | tool.required_entitlement_key)
//   kill switch (S3) · PDP (S10, aiToolPep.ts)
//   pre-check call/token quota
//   callProvider
//   ai_tool_runs INSERT (success or error)
//   recordUsage  ai_calls / ai_tokens / ai_cost_cents (non-throwing)

import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { gateFeature, EntitlementError } from './entitlements.ts';
import { recordUsage, getCurrentTotal, UsageError } from './usage.ts';
import { callProvider, ProviderError } from './providers.ts';
import { requireVerifiedAiResidency } from './residencyGuard.ts';
import { reserveLlmBudget, finalizeLlmReservation, CostCapError } from './cost-cap.ts';
import { checkAiExecutionAllowed, killSwitchErrorOf } from './ai-kill-switch.ts';
import { checkAiToolPolicy } from './aiToolPep.ts';
import { parseEnforcementMode, parsePdpTimeoutMs } from './aiGateway/pdpGuard.ts';
import { decide } from './pdp/decide.ts';
import { NO_USAGE, providerCostUsd, type TokenUsage } from './providerCost.ts';
import {
  BotBudgetError, aiFailureWasNotSent, inputTokenUpperBound, type AiBudgetGuard,
} from './bot-budget.ts';
import type { ExecutionZone, RuntimeClass } from './pricing.generated.ts';

// Deno.env in Edge Functions; in vitest fehlt Deno → undefined (= Standard).
function readEnv(name: string): string | undefined {
  // deno-lint-ignore no-explicit-any
  return (globalThis as any).Deno?.env?.get?.(name) ?? undefined;
}

export interface RunAiToolOptions {
  /** Forwarded to ai_tool_runs.metadata. Shadow fields below override collisions. */
  metadata?: Record<string, unknown>;
  /** Override the tool's input character cap (default 200000). */
  maxInputChars?: number;
  /**
   * Shadow-Rating class. runAiTool itself is a single-provider/no-tool path,
   * therefore c1_standard is the default. Higher-order callers may opt up.
   */
  runtimeClass?: RuntimeClass;
  /** Orchestrator-level tool calls outside the provider SDK. */
  toolCalls?: number;
  /** Orchestrator-level retries; provider-internal retries are not inferred. */
  retryCount?: number;
  /** Independent verifier runs attached to this invocation. */
  verifierRuns?: number;
  /**
   * Budget der öffentlichen Bot-Kanäle (bot-budget.ts). Gesetzt → vor dem
   * Anbieteraufruf wird der Höchstbetrag (Eingabe-Obergrenze + max_tokens
   * des Tools als Ausgabelimit) atomar reserviert; danach gemessen
   * abgerechnet, bei unklarem Ausgang zum Höchstbetrag geschätzt.
   */
  budget?: AiBudgetGuard;
}

export interface RunAiToolResult {
  ok: true;
  runId: string | null;
  output: string;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  costUsd: number;
  durationMs: number;
}

export class AiInvokeError extends Error {
  code: string;
  status: number;
  details?: unknown;
  constructor(message: string, code = 'INTERNAL', status = 500, details?: unknown) {
    super(message); this.code = code; this.status = status; this.details = details;
  }
}

interface ToolRow {
  id: string;
  key: string;
  model_provider: 'anthropic' | 'google' | 'openai' | 'ollama';
  model_id: string;
  ollama_model_id: string | null;
  system_prompt: string | null;
  max_tokens: number;
  temperature: number;
  required_entitlement_key: string | null;
  enabled: boolean;
}

type Residency = 'cloud' | 'eu_local';
type ProviderClass = 'local_open' | 'managed_cloud';

function nonNegativeInt(value: number | undefined): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.trunc(value ?? 0));
}

function buildShadowRatingTelemetry(args: {
  runtimeClass: RuntimeClass;
  residency: Residency;
  provider: ToolRow['model_provider'];
  modelRef: string;
  toolCalls: number;
  retryCount: number;
  verifierRuns: number;
  durationMs: number;
  actualProviderCostUsd: number | null;
}) {
  const executionZone: ExecutionZone =
    args.residency === 'eu_local' ? 'eu_private' : 'governed_cloud';
  const providerClass: ProviderClass =
    args.provider === 'ollama' ? 'local_open' : 'managed_cloud';

  return {
    runtime_class: args.runtimeClass,
    execution_zone: executionZone,
    provider_class: providerClass,
    model_ref: args.modelRef,
    tool_calls: nonNegativeInt(args.toolCalls),
    retry_count: nonNegativeInt(args.retryCount),
    verifier_runs: nonNegativeInt(args.verifierRuns),
    duration_ms: args.durationMs,
    actual_provider_cost_usd: args.actualProviderCostUsd,
    shadow_rating_status: 'uncalibrated' as const,
    shadow_credit_estimate: 0,
    wallet_enforced: false as const,
    customer_charge: 0 as const,
  };
}

/**
 * Schreibt die ai_tool_runs-Zeile eines fehlgeschlagenen Laufs. Ein
 * abgelehnter Insert (Supabase liefert `error`) oder ein geworfener
 * (Netzwerk) wird protokolliert, aber nie weitergereicht: der Aufrufer
 * bekommt den ursprünglichen Fehler, nicht einen generischen 500.
 */
async function insertErrorRun(
  admin: SupabaseClient,
  row: Record<string, unknown>,
  ctx: { tool_key: string; provider: string; model_id: string },
): Promise<void> {
  let message: string | null;
  try {
    const { error } = await admin.from('ai_tool_runs').insert(row);
    message = error ? error.message : null;
  } catch (e) {
    message = (e as Error)?.message ?? String(e);
  }
  if (message === null) return;
  console.error(JSON.stringify({
    level: 'error', scope: 'ai_tool_runs_insert_failed', ...ctx, message,
  }));
}

/**
 * Providerkosten eines runAiTool-Laufs — ausschließlich aus der
 * Einkaufspreis-SSoT (providerCost.ts, derselbe Kern wie im governance-agent).
 *
 * Lokale Inferenz (ollama) kostet pro Aufruf nichts; sie wird über den VPS
 * bezahlt und liegt außerhalb des LLM-USD-Caps.
 *
 * Führt die SSoT für (Anbieter, Modell) keinen Preis, läuft das Tool nicht.
 * ai_tool_runs.cost_usd ist NOT NULL und speist Kontingent, Kosten-Cap und
 * Ledger — ohne Preis ließe sich weder reservieren noch abrechnen. Bis
 * Schritt D fiel runAiTool hier auf ai_tools.cost_* zurück; diese Spalten
 * liest der Code nicht mehr. Der erste Aufruf steht vor der Reservierung und
 * damit vor jedem Providercall: es entstehen keine Kosten, die sich nicht
 * verbuchen lassen.
 */
function toolCostUsd(provider: string, modelId: string, usage: TokenUsage): number {
  if (provider === 'ollama') return 0;
  const usd = providerCostUsd(provider, modelId, usage);
  if (usd === null) {
    console.warn(JSON.stringify({
      level: 'warn', scope: 'model_price_missing', provider, model_id: modelId,
    }));
    // Anbieter und Modell stehen im Log und in der ai_tool_runs-Zeile, nicht
    // in der Antwort: bot-chat reicht message und details an anonyme
    // Widget-Nutzer durch.
    throw new AiInvokeError(
      'no purchase price configured for this tool',
      'MODEL_PRICE_MISSING',
      503,
    );
  }
  return usd;
}

async function resolveResidency(
  admin: SupabaseClient,
  tenantId: string,
  userId: string | null,
): Promise<Residency> {
  try {
    const result = await admin.rpc('resolve_ai_residency', {
      p_tenant_id: tenantId,
      p_user_id: userId,
    });
    // A SQL failure, null, or unknown value must NEVER enable cloud inference.
    return requireVerifiedAiResidency(result);
  } catch {
    console.error('[runAiTool] residency unavailable; inference blocked');
    throw new AiInvokeError(
      'AI data residency could not be verified; inference blocked.',
      'RESIDENCY_UNAVAILABLE',
      503,
    );
  }
}

export async function runAiTool(
  admin: SupabaseClient,
  tenantId: string,
  userId: string | null,
  toolKey: string,
  input: string,
  opts: RunAiToolOptions = {},
): Promise<RunAiToolResult> {
  const maxInputChars = opts.maxInputChars ?? 200_000;
  const runtimeClass: RuntimeClass = opts.runtimeClass ?? 'c1_standard';
  if (typeof input !== 'string') throw new AiInvokeError('input must be a string', 'BAD_REQUEST', 400);
  if (input.length > maxInputChars) {
    throw new AiInvokeError(`input too large (>${maxInputChars} chars)`, 'BAD_REQUEST', 400);
  }

  const { data: tool, error: toolErr } = await admin
    .from('ai_tools').select('*')
    .eq('key', toolKey).maybeSingle<ToolRow>();
  if (toolErr) throw new AiInvokeError(toolErr.message, 'INTERNAL', 500);
  if (!tool || !tool.enabled) {
    throw new AiInvokeError(`tool ${toolKey} not available`, 'NOT_FOUND', 404);
  }

  // Boolean entitlement
  const requiredKey = tool.required_entitlement_key ?? `ai.tool.${tool.key}`;
  try {
    await gateFeature(admin, tenantId, requiredKey);
  } catch (e) {
    if (e instanceof EntitlementError) {
      throw new AiInvokeError(e.message, e.code, 403);
    }
    throw e;
  }

  // S3: Kill-Switch (global/Mandant) vor Kontingent, Budgetreservierung und
  // Anbieteraufruf. Fail-closed: Prüfung nicht verfügbar → blockiert.
  const killSwitch = await checkAiExecutionAllowed(admin, tenantId);
  if (!killSwitch.allowed) {
    const k = killSwitchErrorOf(killSwitch);
    console.error(JSON.stringify({
      level: 'warn', scope: 'ai_kill_switch_blocked', tool_key: tool.key,
      switch_scope: killSwitch.scope, code: k.code,
    }));
    throw new AiInvokeError(k.message, k.code, k.status);
  }

  // Pre-check token + call quotas
  const inputCharEstimate = (tool.system_prompt?.length ?? 0) + input.length;
  const estimatedInputTokens = Math.ceil(inputCharEstimate / 4);
  const projectedTokens = estimatedInputTokens + tool.max_tokens;

  const [{ data: entRows }, currentTokens, currentCalls] = await Promise.all([
    admin.rpc('tenant_entitlements', { p_tenant_id: tenantId }),
    getCurrentTotal(admin, tenantId, 'limit.ai_tokens_monthly'),
    getCurrentTotal(admin, tenantId, 'limit.ai_calls_monthly'),
  ]);

  // deno-lint-ignore no-explicit-any
  const limits = Object.fromEntries(((entRows ?? []) as any[]).map((r) => [r.key, r.value as number]));
  const tokenLimit = limits['limit.ai_tokens_monthly'];
  const callLimit  = limits['limit.ai_calls_monthly'];

  if (typeof callLimit === 'number' && callLimit !== -1 && currentCalls + 1 > callLimit) {
    throw new AiInvokeError('monthly AI call quota reached', 'QUOTA_EXCEEDED', 402, {
      current: currentCalls, limit: callLimit, source: 'plan',
    });
  }
  if (typeof tokenLimit === 'number' && tokenLimit !== -1 && currentTokens + projectedTokens > tokenLimit) {
    throw new AiInvokeError('monthly AI token quota would be exceeded', 'QUOTA_EXCEEDED', 402, {
      current: currentTokens, projected: projectedTokens, limit: tokenLimit, source: 'plan',
    });
  }

  // Resolve effective data residency (tenant policy > user pref > default 'cloud')
  // and override the tool's provider when the caller opted into eu_local routing.
  const residency = await resolveResidency(admin, tenantId, userId);
  let effectiveProvider = tool.model_provider;
  let effectiveModelId  = tool.model_id;
  if (residency === 'eu_local') {
    if (!tool.ollama_model_id) {
      throw new AiInvokeError(
        `tool ${tool.key} is not available in EU-local mode`,
        'LOCAL_UNAVAILABLE',
        503,
        { tool_key: tool.key },
      );
    }
    effectiveProvider = 'ollama';
    effectiveModelId  = tool.ollama_model_id;
  }

  // S10: PDP vor Budgetreservierung und Anbieteraufruf — derselbe
  // Kontrollvertrag wie im ai-gateway (Schalter AI_GATEWAY_ENFORCEMENT,
  // fail-closed bei Fehler, Timeout oder unklarer Antwort). Bewertet werden
  // Werkzeug, Anbieter, Modell und Residenz, nie der Eingabetext.
  const policy = await checkAiToolPolicy({
    mode: parseEnforcementMode(readEnv('AI_GATEWAY_ENFORCEMENT')),
    timeoutMs: parsePdpTimeoutMs(readEnv('AI_GATEWAY_PDP_TIMEOUT_MS')),
    decide: (request) => decide(admin, request),
  }, {
    tenantId,
    userId,
    toolKey: tool.key,
    provider: effectiveProvider,
    modelId: effectiveModelId,
    residency,
  });
  if (!policy.allowed) {
    await insertErrorRun(admin, {
      tenant_id: tenantId,
      tool_id: tool.id,
      tool_key: tool.key,
      user_id: userId,
      duration_ms: 0,
      status: 'error',
      error_code: policy.code,
      error_message: 'policy check denied; provider not called',
      metadata: {
        ...(opts.metadata ?? {}),
        residency,
        provider: effectiveProvider,
        model_id: effectiveModelId,
        policy_decision: policy.decision?.decision ?? null,
        policy_ids: policy.decision?.matched_policy_ids ?? [],
      },
    }, { tool_key: tool.key, provider: effectiveProvider, model_id: effectiveModelId });
    throw new AiInvokeError(policy.message, policy.code, policy.status);
  }

  // P4-impl-3 — reserve budget against the monthly USD-cap BEFORE the
  // provider call. Local inference is free at the per-call level and
  // sits outside the LLM-USD cap, so reservation is skipped for ollama.
  // Vor dem Aufruf ist nicht bekannt, was aus dem Cache kommt — geschätzt
  // wird deshalb wie bisher alles zum vollen Input-Preis. Abgerechnet wird
  // beim Settle mit dem tatsächlichen Verbrauch.
  // Wirft MODEL_PRICE_MISSING, bevor Budget reserviert oder ein Provider
  // gerufen wird. Auch dieser Fehler bekommt eine ai_tool_runs-Zeile — wie
  // jeder Fehler nach dem Providercall —, sonst bliebe ein Tool ohne Preis
  // nur im Log sichtbar.
  let estimatedUsd: number;
  try {
    estimatedUsd = toolCostUsd(
      effectiveProvider,
      effectiveModelId,
      { ...NO_USAGE, input: estimatedInputTokens, output: tool.max_tokens },
    );
  } catch (e) {
    if (e instanceof AiInvokeError && e.code === 'MODEL_PRICE_MISSING') {
      await insertErrorRun(admin, {
        tenant_id: tenantId,
        tool_id: tool.id,
        tool_key: tool.key,
        user_id: userId,
        duration_ms: 0,
        status: 'error',
        error_code: e.code,
        error_message: `no purchase price for ${effectiveProvider}/${effectiveModelId}`,
        metadata: {
          ...(opts.metadata ?? {}),
          residency,
          provider: effectiveProvider,
          model_id: effectiveModelId,
        },
      }, { tool_key: tool.key, provider: effectiveProvider, model_id: effectiveModelId });
    }
    throw e;
  }
  // Bot-Budget (PR A): Höchstbetrag mit konservativer Eingabe-Obergrenze.
  // Dasselbe max_tokens geht unten als Ausgabelimit an den Anbieter.
  let botBudgetReservation: string | null = null;
  if (opts.budget) {
    const maxUsd = toolCostUsd(
      effectiveProvider,
      effectiveModelId,
      { ...NO_USAGE, input: inputTokenUpperBound(tool.system_prompt, input), output: tool.max_tokens },
    );
    try {
      botBudgetReservation = await opts.budget.reserve(maxUsd);
    } catch (e) {
      if (e instanceof BotBudgetError) {
        throw new AiInvokeError(e.message, e.code, e.status, { reason: e.reason });
      }
      throw e;
    }
  }
  const releaseBotBudget = async (reason: string) => {
    if (opts.budget && botBudgetReservation) await opts.budget.release(botBudgetReservation, reason);
  };

  let reservationId: string | null = null;
  if (effectiveProvider !== 'ollama' && estimatedUsd > 0) {
    try {
      const r = await reserveLlmBudget(admin, {
        tenantId,
        agentRef: tool.key,
        estimatedUsd,
      });
      reservationId = r.reservationId;
    } catch (e) {
      if (e instanceof CostCapError) {
        // Der Anbieter wurde nicht aufgerufen → Bot-Reservierung freigeben.
        await releaseBotBudget('cost_cap_blocked_before_call');
        throw new AiInvokeError(
          'monthly LLM USD cap reached',
          'COST_LIMIT_EXCEEDED',
          429,
          { cap_used: e.capUsed, cap_total: e.capTotal, cap_remaining: e.capRemaining },
        );
      }
      // Fail-closed: Ohne bestätigte Reservierung kein Anbieteraufruf.
      // Ein gestörtes Ledger (RPC-Fehler, leere Antwort, Netzwerk) darf den
      // Monatsdeckel nicht aushebeln — sonst laufen kostenpflichtige
      // Aufrufe ungedeckelt, genau dann, wenn niemand mitzählt.
      const message = (e as Error)?.message ?? String(e);
      console.error(JSON.stringify({
        level: 'error', scope: 'cost_cap_reserve_unavailable',
        tool_key: tool.key, provider: effectiveProvider, model_id: effectiveModelId, message,
      }));
      await releaseBotBudget('cost_cap_unavailable_before_call');
      await insertErrorRun(admin, {
        tenant_id: tenantId,
        tool_id: tool.id,
        tool_key: tool.key,
        user_id: userId,
        duration_ms: 0,
        status: 'error',
        error_code: 'COST_CAP_UNAVAILABLE',
        error_message: 'cost cap reservation unavailable; provider not called',
        metadata: {
          ...(opts.metadata ?? {}),
          residency,
          provider: effectiveProvider,
          model_id: effectiveModelId,
        },
      }, { tool_key: tool.key, provider: effectiveProvider, model_id: effectiveModelId });
      throw new AiInvokeError(
        'cost cap temporarily unavailable',
        'COST_CAP_UNAVAILABLE',
        503,
      );
    }
  }

  // Call provider
  const start = performance.now();
  // Gesetzt, sobald der Anbieter geantwortet hat: Ab dann ist der Verbrauch
  // gemessen bekannt, auch wenn danach noch etwas scheitert.
  let measuredUsd: number | null = null;
  let measuredUnits = 0;
  // S1: Ledger-Reservierung genau einmal abschließen (Erfolg oder Fehler).
  let ledgerFinalized = false;
  try {
    const result = await callProvider({
      provider: effectiveProvider,
      modelId: effectiveModelId,
      systemPrompt: tool.system_prompt,
      userPrompt: input,
      maxTokens: tool.max_tokens,
      temperature: tool.temperature,
    });
    const durationMs = Math.round(performance.now() - start);

    // Derselbe Anbieter und dasselbe Modell wie bei der Schätzung — der Preis
    // ist also vorhanden. Abgerechnet wird der tatsächliche Verbrauch.
    const costUsd = toolCostUsd(effectiveProvider, effectiveModelId, result.pricedUsage);
    measuredUsd = costUsd;
    measuredUnits = result.inputTokens + result.outputTokens;

    const shadowRating = buildShadowRatingTelemetry({
      runtimeClass,
      residency,
      provider: effectiveProvider,
      modelRef: effectiveModelId,
      toolCalls: opts.toolCalls ?? 0,
      retryCount: opts.retryCount ?? 0,
      verifierRuns: opts.verifierRuns ?? 0,
      durationMs,
      actualProviderCostUsd: Number(costUsd.toFixed(6)),
    });

    const { data: run } = await admin.from('ai_tool_runs').insert({
      tenant_id: tenantId,
      tool_id: tool.id,
      tool_key: tool.key,
      user_id: userId,
      input_tokens: result.inputTokens,
      output_tokens: result.outputTokens,
      cached_tokens: result.cachedTokens,
      cost_usd: costUsd,
      duration_ms: durationMs,
      status: 'success',
      metadata: {
        ...(opts.metadata ?? {}),
        residency,
        provider: effectiveProvider,
        cost_source: effectiveProvider === 'ollama' ? 'local' : 'ssot',
        policy_mode: policy.mode,
        policy_decision: policy.decision?.decision ?? null,
        policy_ids: policy.decision?.matched_policy_ids ?? [],
        ...shadowRating,
      },
    }).select('id').single();

    const totalTokens = result.inputTokens + result.outputTokens;
    const meta = { tool_key: tool.key, run_id: run?.id };
    try {
      await Promise.all([
        recordUsage(admin, tenantId, 'limit.ai_calls_monthly', 1, meta),
        recordUsage(admin, tenantId, 'limit.ai_tokens_monthly', totalTokens, meta),
        recordUsage(admin, tenantId, 'limit.ai_cost_monthly_cents', Math.round(costUsd * 100), meta),
      ]);
    } catch (e) {
      console.error('usage recordUsage failed', (e as Error).message);
    }

    // P4-impl-3 — settle the reservation with actual consumed tokens.
    // The reservation row becomes the canonical ledger entry for this
    // call. cost_kind=llm_input is the chosen label; the SUM in
    // cost_check_and_reserve treats llm_input + llm_output as one
    // bucket, so granularity-by-direction is preserved at the cap
    // level via raw_metadata downstream, not via separate rows.
    // Auch bei 0 Tokens abschließen, sonst bliebe die Reservierung offen.
    if (reservationId) {
      ledgerFinalized = true;
      await finalizeLlmReservation(admin, reservationId,
        { kind: 'measured', usd: costUsd, units: totalTokens },
        { toolKey: tool.key });
    }

    if (opts.budget && botBudgetReservation) {
      await opts.budget.settleMeasured(botBudgetReservation, costUsd, {
        run_id: run?.id ?? null,
        input_tokens: result.inputTokens,
        output_tokens: result.outputTokens,
        provider: effectiveProvider,
        model_id: effectiveModelId,
      });
    }

    return {
      ok: true,
      runId: run?.id ?? null,
      output: result.text,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      cachedTokens: result.cachedTokens,
      costUsd: Number(costUsd.toFixed(6)),
      durationMs,
    };
  } catch (e) {
    const durationMs = Math.round(performance.now() - start);
    const code = e instanceof ProviderError ? e.code
                : e instanceof UsageError ? e.code
                : e instanceof AiInvokeError ? e.code
                : 'INTERNAL';
    const message = (e as Error).message ?? String(e);

    // S1: Ledger-Reservierung nach derselben Regel wie das Bot-Budget
    // abschließen: gemessen, freigegeben (nachweislich nicht gesendet) oder
    // offen für den Sweep (Verbrauch unbekannt, keine pauschale Storno).
    if (reservationId && !ledgerFinalized) {
      ledgerFinalized = true;
      await finalizeLlmReservation(admin, reservationId,
        measuredUsd !== null
          ? { kind: 'measured', usd: measuredUsd, units: measuredUnits }
          : aiFailureWasNotSent(code)
            ? { kind: 'not_sent', reason: code }
            : { kind: 'unknown', reason: code },
        { toolKey: tool.key });
    }

    // Bot-Budget abschließen: gemessen, freigegeben (nachweislich nicht
    // gesendet) oder zum Höchstbetrag geschätzt (alles Unklare).
    if (opts.budget && botBudgetReservation) {
      if (measuredUsd !== null) {
        await opts.budget.settleMeasured(botBudgetReservation, measuredUsd, { error_code: code, after_provider: true });
      } else if (aiFailureWasNotSent(code)) {
        await opts.budget.release(botBudgetReservation, `not_sent:${code}`);
      } else {
        await opts.budget.settleUnknown(botBudgetReservation, { error_code: code, duration_ms: durationMs });
      }
    }

    const shadowRating = buildShadowRatingTelemetry({
      runtimeClass,
      residency,
      provider: effectiveProvider,
      modelRef: effectiveModelId,
      toolCalls: opts.toolCalls ?? 0,
      retryCount: opts.retryCount ?? 0,
      verifierRuns: opts.verifierRuns ?? 0,
      durationMs,
      actualProviderCostUsd: null,
    });

    await insertErrorRun(admin, {
      tenant_id: tenantId,
      tool_id: tool.id,
      tool_key: tool.key,
      user_id: userId,
      duration_ms: durationMs,
      status: 'error',
      error_code: code,
      error_message: message,
      metadata: {
        ...(opts.metadata ?? {}),
        residency,
        provider: effectiveProvider,
        ...shadowRating,
      },
    }, { tool_key: tool.key, provider: effectiveProvider, model_id: effectiveModelId });

    const status = code === 'PROVIDER_NOT_CONFIGURED' ? 503
                 : code === 'PROVIDER_NOT_IMPLEMENTED' ? 501
                 : code === 'PROVIDER_ERROR' ? 502
                 : code === 'QUOTA_EXCEEDED' ? 402
                 : code === 'LOCAL_UNAVAILABLE' ? 503
                 : 500;
    throw new AiInvokeError(message, code, status);
  }
}
