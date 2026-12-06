// Aufgaben-Tabs über der Arbeitsfläche: jeder offene Task ein Tab.
// Ein Programmwechsel öffnet oder setzt den passenden Task fort
// (ProgramPage → openOrContinueTask); der vorige Task bleibt offen.
// Ohne angewendete Migration (workspace_tasks fehlt) rendert die Leiste nichts.
import { Link, useLocation } from 'react-router-dom';
import { X } from 'lucide-react';
import { getSupabase } from '../../lib/supabase';
import { WORKSPACE_PRODUCT_LABELS } from '../../core/workspace/handoff';
import { closeTask, notifyTasksChanged } from '../../core/workspace/tasks';
import { programRoute } from '../../core/workspace/programs';
import { useWorkspaceTasks } from '../../core/workspace/useWorkspaceTasks';

export function WorkspaceTaskTabs() {
  const { tasks, available } = useWorkspaceTasks();
  const { pathname, search } = useLocation();
  if (!available || tasks.length === 0) return null;
  const activeTaskId = new URLSearchParams(search).get('task');

  return (
    <nav aria-label="Offene Aufgaben" className="rs-task-tabs flex items-stretch gap-px overflow-x-auto border-b border-titanium-800 bg-obsidian-950 shrink-0" data-testid="workspace-task-tabs">
      {tasks.map((task) => {
        const href = `${programRoute(task.product)}?task=${task.id}`;
        const active = activeTaskId === task.id || (!activeTaskId && pathname === programRoute(task.product));
        return (
          <div
            key={task.id}
            className={`flex items-center gap-2 px-3 py-1.5 text-xs font-mono whitespace-nowrap ${active ? 'bg-obsidian-800 text-titanium-50' : 'text-titanium-300 hover:bg-obsidian-900'}`}
            data-testid={`workspace-task-${task.id}`}
          >
            <Link to={href} aria-current={active ? 'page' : undefined} className="focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#00B8D4]">
              <span className="uppercase tracking-widest text-[9px] text-titanium-500 mr-1.5">{WORKSPACE_PRODUCT_LABELS[task.product]}</span>
              {task.title}
            </Link>
            <button
              type="button"
              aria-label={`Aufgabe „${task.title}“ schließen`}
              className="text-titanium-500 hover:text-titanium-100"
              onClick={async () => {
                await closeTask(getSupabase(), task.id);
                notifyTasksChanged();
              }}
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </nav>
  );
}
