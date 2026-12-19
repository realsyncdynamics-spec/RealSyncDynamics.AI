// „Zuletzt“ in der linken Leiste: offene Aufgaben, neueste zuerst — wie die
// Verlaufsliste der Claude-Oberfläche. Ergänzt die Aufgaben-Tabs oben
// (AP-WS1; Entscheidung 07.12.2026: Tabs oben. Die frühere Vorgabe
// „alles links, nichts oben“ ist überholt).
// Ohne angewendete Migration (workspace_tasks fehlt) rendert nichts.
import { Link, useSearchParams } from 'react-router-dom';
import { X } from 'lucide-react';
import { getSupabase } from '../../lib/supabase';
import { closeTask, notifyTasksChanged } from '../../core/workspace/tasks';
import { programById, programRoute } from '../../core/workspace/programs';
import { useWorkspaceTasks } from '../../core/workspace/useWorkspaceTasks';

export function RecentTasksNav() {
  const { tasks, available } = useWorkspaceTasks();
  const [params] = useSearchParams();
  if (!available || tasks.length === 0) return null;
  const activeTaskId = params.get('task');

  return (
    <div className="rs-side__section" data-testid="side-recent-tasks">
      <p className="rs-side__head" role="heading" aria-level={2}>
        <span className="rs-side__head-text">Zuletzt</span>
        <span className="rs-side__head-count">{tasks.length}</span>
      </p>
      <div className="rs-side__group">
        {tasks.map((task) => (
          <div key={task.id} className="flex items-center" data-testid={`recent-task-${task.id}`}>
            <Link
              to={`${programRoute(task.product)}?task=${task.id}`}
              aria-current={activeTaskId === task.id ? 'page' : undefined}
              className="rs-side__item rs-side__item--small flex-1 min-w-0"
              title={`${programById(task.product)?.label ?? task.product}: ${task.title}`}
            >
              <span className="rs-side__text truncate">{task.title}</span>
            </Link>
            <button
              type="button"
              aria-label={`Aufgabe „${task.title}“ schließen`}
              className="shrink-0 px-1 text-titanium-500 hover:text-titanium-100"
              onClick={async () => {
                await closeTask(getSupabase(), task.id);
                notifyTasksChanged();
              }}
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
