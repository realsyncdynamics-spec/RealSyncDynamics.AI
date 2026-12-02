import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import {
  LAUNCHER_APPS,
  LAUNCHER_STATUS_SHORT,
  launcherPath,
  launcherStatus,
  type LauncherApp,
} from './appLauncher';

/**
 * Bereich „Apps" ganz oben in der Seitenleiste: die Produkte des Kunden.
 * Standardmäßig aufgeklappt; Governance-Gruppen folgen darunter.
 * Gleiche Klassen wie die übrigen Gruppen (governance-os-app.css).
 */
function isActive(app: LauncherApp, pathname: string, search: string): boolean {
  const path = launcherPath(app);
  if (!(pathname === path || pathname.startsWith(`${path}/`))) return false;
  const query = app.route.split('?')[1];
  if (!query) return true;
  const want = new URLSearchParams(query);
  const have = new URLSearchParams(search);
  for (const [key, value] of want) {
    if (have.get(key) !== value) return false;
  }
  return true;
}

export function GovernanceAppsNav() {
  const { pathname, search } = useLocation();
  const [open, setOpen] = useState(true);
  const listId = 'side-group-apps';

  return (
    <div className="rs-side__section" data-testid="side-group-apps">
      <button
        type="button"
        className="rs-side__head"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="rs-side__head-text">Apps</span>
        <span className="rs-side__head-count">{LAUNCHER_APPS.length}</span>
        <ChevronDown className="rs-side__chev" aria-hidden="true" />
      </button>
      <div id={listId} className="rs-side__group" hidden={!open}>
        {LAUNCHER_APPS.map((app) => {
          const Icon = app.icon;
          const status = launcherStatus(app);
          const short = LAUNCHER_STATUS_SHORT[status];
          const active = isActive(app, pathname, search);
          return (
            <Link
              key={app.id}
              to={app.route}
              aria-current={active ? 'page' : undefined}
              title={app.description}
              className="rs-side__item"
              data-testid={`side-app-${app.id}`}
              data-status={status}
            >
              <Icon className="rs-side__icon" aria-hidden="true" />
              <span className="rs-side__text">{app.label}</span>
              {short && (
                <span className="rs-side__badge font-mono uppercase" data-testid={`side-app-status-${app.id}`}>
                  {short}
                </span>
              )}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
