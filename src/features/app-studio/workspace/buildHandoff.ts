/**
 * Single-use, in-memory dashboard-to-studio draft handoff.
 * The router carries only an opaque token, never the task text.
 * The recipient must already have passed the Studio entitlement gate.
 */
const TTL_MS = 60_000;
type PendingTask = { token: string; text: string; tenantId: string; userId: string; expiresAt: number };
let pending: PendingTask | null = null;

export function createBuildHandoff(text: string, tenantId: string, userId: string): string | null {
  pending = null;
  const task = text.trim();
  if (!task || !tenantId || !userId || typeof globalThis.crypto?.randomUUID !== 'function') return null;
  const token = globalThis.crypto.randomUUID();
  pending = { token, text: task, tenantId, userId, expiresAt: Date.now() + TTL_MS };
  return token;
}

export function consumeBuildHandoff(token: string, tenantId: string, userId: string): string | null {
  const task = pending;
  pending = null;
  if (!task || task.token !== token || task.tenantId !== tenantId || task.userId !== userId ||
      task.expiresAt <= Date.now()) return null;
  return task.text;
}
