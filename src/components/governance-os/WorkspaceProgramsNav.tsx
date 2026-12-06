// Seitenleiste „Programme“ — die neun Programme des Arbeitsbereichs oben in
// der Leiste, darunter wie bisher die Governance-Bereiche.
//
// Schloss: gleiche Prüfung wie alle Nav-Punkte (useNavLock → tenant_entitlements).
// Status: aus implementation-status.ts (programStatus). Nicht gebuchte oder noch
// nicht verfügbare Programme bleiben sichtbar und öffnen ihre Programmseite
// mit Freischalt- bzw. Planungshinweis, nie eine Fehlermeldung.
import { Link, useLocation } from 'react-router-dom';
import {
  AppWindow, BadgeCheck, BarChart3, FileCheck2, Globe, Lock, Megaphone, Mic, Terminal, Workflow,
  type LucideIcon,
} from 'lucide-react';
import type { WorkspaceProduct } from '../../core/workspace/handoff';
import {
  WORKSPACE_PROGRAMS,
  activeProgramFor,
  programRoute,
  programStatus,
} from '../../core/workspace/programs';
import { useNavLock } from './useNavLock';
import { ProgramStatusBadge } from './ProgramStatusBadge';

const ICONS: Record<WorkspaceProduct, LucideIcon> = {
  pages: Globe,
  app_builder: AppWindow,
  voice: Mic,
  ads: Megaphone,
  insights: BarChart3,
  creatorseal: BadgeCheck,
  compliance: FileCheck2,
  workflow: Workflow,
  agent_os_api: Terminal,
};

export function WorkspaceProgramsNav() {
  const { pathname } = useLocation();
  const lockFor = useNavLock();
  const active = activeProgramFor(pathname);

  return (
    <div className="rs-side__section" data-testid="side-group-programs">
      <p className="rs-side__head" role="heading" aria-level={2}>
        <span className="rs-side__head-text">Programme</span>
        <span className="rs-side__head-count">{WORKSPACE_PROGRAMS.length}</span>
      </p>
      <div className="rs-side__group">
        {WORKSPACE_PROGRAMS.map((program) => {
          const Icon = ICONS[program.id];
          const status = programStatus(program);
          const route = programRoute(program.id);
          const lock = program.entitlementKey
            ? lockFor({ route, keys: [program.entitlementKey] })
            : { locked: false as const };
          const locked = status !== 'coming-soon' && lock.locked;
          return (
            <Link
              key={program.id}
              to={route}
              aria-current={active === program.id ? 'page' : undefined}
              className={`rs-side__item${locked ? ' rs-side__item--locked' : ''}`}
              data-testid={`side-program-${program.id}`}
              data-status={status}
              data-locked={locked ? 'true' : 'false'}
              title={program.summary}
            >
              <Icon className="rs-side__icon" aria-hidden="true" />
              <span className="rs-side__text">{program.label}</span>
              {locked ? (
                <Lock className="h-3 w-3 shrink-0" aria-label={`${program.label} ist nicht freigeschaltet`} />
              ) : (
                <ProgramStatusBadge status={status} compact />
              )}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
