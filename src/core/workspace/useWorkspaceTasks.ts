import { useCallback, useEffect, useState } from 'react';
import { getSupabase, isSupabaseConfigured } from '../../lib/supabase';
import { useOptionalTenant } from '../access/TenantProvider';
import { WORKSPACE_TASKS_CHANGED, listOpenTasks, type WorkspaceTask } from './tasks';

export interface WorkspaceTasksState {
  tasks: WorkspaceTask[];
  /** false, solange die Migration fehlt oder kein Mandant gewählt ist. */
  available: boolean;
  loading: boolean;
  reload: () => void;
}

/** Offene Aufgaben-Tabs des angemeldeten Nutzers im aktiven Mandanten. */
export function useWorkspaceTasks(): WorkspaceTasksState {
  // Optional: Die Shell rendert auch dort, wo (noch) kein TenantProvider liegt.
  const activeTenantId = useOptionalTenant()?.activeTenantId ?? null;
  const [tasks, setTasks] = useState<WorkspaceTask[]>([]);
  const [available, setAvailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    const onChange = () => reload();
    window.addEventListener(WORKSPACE_TASKS_CHANGED, onChange);
    return () => window.removeEventListener(WORKSPACE_TASKS_CHANGED, onChange);
  }, [reload]);

  useEffect(() => {
    let cancelled = false;
    if (!activeTenantId || !isSupabaseConfigured()) {
      setTasks([]);
      setAvailable(false);
      setLoading(false);
      return;
    }
    setLoading(true);
    void listOpenTasks(getSupabase(), activeTenantId).then((r) => {
      if (cancelled) return;
      setLoading(false);
      if (r.ok) {
        setTasks(r.data);
        setAvailable(true);
      } else {
        setTasks([]);
        setAvailable(false);
      }
    });
    return () => { cancelled = true; };
  }, [activeTenantId, tick]);

  return { tasks, available, loading, reload };
}
