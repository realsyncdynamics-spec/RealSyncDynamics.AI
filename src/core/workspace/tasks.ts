// Aufgaben-Tabs (workspace_tasks) — Lesen, Öffnen/Fortsetzen, Schließen.
//
// RLS in der Datenbank begrenzt auf eigene Tasks im eigenen Mandanten
// (Migration 20261207090000). Solange die Migration nicht angewendet ist,
// meldet jede Funktion `unavailable` statt eines Fehlers: Die Oberfläche
// blendet die Tabs dann aus, alles andere funktioniert wie bisher.

import type { SupabaseClient } from '@supabase/supabase-js';
import type { WorkspaceProduct } from './handoff';

export interface WorkspaceTask {
  id: string;
  tenant_id: string;
  product: WorkspaceProduct;
  title: string;
  status: 'open' | 'closed';
  context: Record<string, unknown>;
  last_opened_at: string;
}

export type TasksResult<T> =
  | { ok: true; data: T }
  | { ok: false; reason: 'unavailable' | 'error'; message: string };

export const WORKSPACE_TASKS_CHANGED = 'rsd-workspace-tasks-changed';
export const MAX_OPEN_TASKS = 12;

type Db = Pick<SupabaseClient, 'from'>;

const COLUMNS = 'id, tenant_id, product, title, status, context, last_opened_at';

/** Tabelle fehlt (Migration nicht angewendet) → nicht verfügbar, kein Fehler. */
export function isMissingTable(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === '42P01' || error.code === 'PGRST205'
    || /workspace_tasks/.test(error.message ?? '') && /does not exist|not find|schema cache/i.test(error.message ?? '');
}

function fail<T>(error: { code?: string; message?: string }): TasksResult<T> {
  return isMissingTable(error)
    ? { ok: false, reason: 'unavailable', message: 'Aufgaben-Tabs sind noch nicht eingerichtet.' }
    : { ok: false, reason: 'error', message: error.message ?? 'Unbekannter Fehler' };
}

export function notifyTasksChanged(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(WORKSPACE_TASKS_CHANGED));
}

export async function listOpenTasks(db: Db, tenantId: string): Promise<TasksResult<WorkspaceTask[]>> {
  const { data, error } = await db
    .from('workspace_tasks')
    .select(COLUMNS)
    .eq('tenant_id', tenantId)
    .eq('status', 'open')
    .order('last_opened_at', { ascending: false })
    .limit(MAX_OPEN_TASKS);
  if (error) return fail(error);
  return { ok: true, data: (data ?? []) as WorkspaceTask[] };
}

/**
 * Setzt den jüngsten offenen Task des Programms fort oder legt einen neuen an.
 * `created_by` setzt die Datenbank aus der Sitzung (nie aus dem Request).
 */
export async function openOrContinueTask(
  db: Db,
  tenantId: string,
  product: WorkspaceProduct,
  title: string,
): Promise<TasksResult<WorkspaceTask>> {
  const existing = await db
    .from('workspace_tasks')
    .select(COLUMNS)
    .eq('tenant_id', tenantId)
    .eq('product', product)
    .eq('status', 'open')
    .order('last_opened_at', { ascending: false })
    .limit(1);
  if (existing.error) return fail(existing.error);
  const found = (existing.data ?? [])[0] as WorkspaceTask | undefined;
  if (found) {
    const touched = await db
      .from('workspace_tasks')
      .update({ last_opened_at: new Date().toISOString() })
      .eq('id', found.id)
      .select(COLUMNS)
      .single();
    if (touched.error) return fail(touched.error);
    return { ok: true, data: touched.data as WorkspaceTask };
  }
  const created = await db
    .from('workspace_tasks')
    .insert({ tenant_id: tenantId, product, title: title.slice(0, 120) })
    .select(COLUMNS)
    .single();
  if (created.error) return fail(created.error);
  return { ok: true, data: created.data as WorkspaceTask };
}

export async function closeTask(db: Db, taskId: string): Promise<TasksResult<null>> {
  const { error } = await db.from('workspace_tasks').update({ status: 'closed' }).eq('id', taskId);
  if (error) return fail(error);
  return { ok: true, data: null };
}
