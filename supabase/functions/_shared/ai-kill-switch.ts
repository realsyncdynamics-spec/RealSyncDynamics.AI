// S3 (docs/architecture/runtime-security-plan-2026-12.md) — serverseitiger
// KI-Kill-Switch. Eine Prüfung für alle KI-Pfade, VOR Budgetreservierung und
// Anbieteraufruf. Fail-closed: RPC-Fehler, leere oder unklare Antwort → deny.

type RpcAdmin = {
  rpc(
    fn: string,
    args: Record<string, unknown>
  ): Promise<{ data: unknown; error: { message: string } | null }>;
};

export type AiExecutionVerdict =
  | { allowed: true }
  | { allowed: false; scope: 'global' | 'tenant'; reason: string | null }
  | { allowed: false; scope: 'unavailable'; reason: string };

/** Höchstdauer der Prüfung; danach gilt sie als nicht verfügbar (deny). */
export const KILL_SWITCH_TIMEOUT_MS = 2_000;

export async function checkAiExecutionAllowed(
  admin: RpcAdmin,
  tenantId: string | null,
  opts: { timeoutMs?: number } = {},
): Promise<AiExecutionVerdict> {
  const timeoutMs = opts.timeoutMs ?? KILL_SWITCH_TIMEOUT_MS;
  let data: unknown;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<'timeout'>((resolve) => { timer = setTimeout(() => resolve('timeout'), timeoutMs); });
    const res = await Promise.race([admin.rpc('ai_execution_allowed', { p_tenant_id: tenantId }), timeout]);
    if (res === 'timeout') return { allowed: false, scope: 'unavailable', reason: 'timeout' };
    if (res.error) return { allowed: false, scope: 'unavailable', reason: 'rpc_error' };
    data = res.data;
  } catch {
    return { allowed: false, scope: 'unavailable', reason: 'rpc_threw' };
  } finally {
    if (timer) clearTimeout(timer);
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== 'object') {
    return { allowed: false, scope: 'unavailable', reason: 'empty_result' };
  }
  const r = row as { allowed?: unknown; scope?: unknown; reason?: unknown };
  if (r.allowed === true) return { allowed: true };
  if (r.allowed === false && (r.scope === 'global' || r.scope === 'tenant')) {
    return { allowed: false, scope: r.scope, reason: typeof r.reason === 'string' ? r.reason : null };
  }
  return { allowed: false, scope: 'unavailable', reason: 'unexpected_result' };
}

/** HTTP-Abbildung: pausiert → 423, Prüfung nicht verfügbar → 503. */
export function killSwitchErrorOf(v: Exclude<AiExecutionVerdict, { allowed: true }>): {
  status: number; code: 'AI_PAUSED' | 'KILL_SWITCH_UNAVAILABLE'; message: string;
} {
  return v.scope === 'unavailable'
    ? { status: 503, code: 'KILL_SWITCH_UNAVAILABLE', message: 'AI execution control could not be verified; execution blocked.' }
    : { status: 423, code: 'AI_PAUSED', message: `AI execution paused (${v.scope}).` };
}
