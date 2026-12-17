// Linke Leiste „Programme“: alle Programme in EINER Liste (Festlegung
// 07.12.2026, Vorbild Claude-Oberfläche). Governance OS ist ein Programm
// wie die anderen; seine Bereiche (Erfassen, Bewerten, Durchsetzen …)
// klappen darunter auf, statt als eigene Gruppen neben den Programmen zu stehen.
//
// Klick auf ein freigeschaltetes Programm öffnet es direkt und setzt dabei
// seine Aufgabe fort (workspace_tasks). Gesperrte oder geplante Programme
// öffnen ihre Programmseite mit Freischalt- bzw. Planungshinweis.
// Schloss: useNavLock (tenant_entitlements). Status: implementation-status.ts.
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Boxes, Receipt, Server, AppWindow, BadgeCheck, BarChart3, ChevronDown, Code2, FileCheck2, Globe, Lock, Megaphone, Mic,
  ShieldCheck, Terminal, UserRound, Workflow,
  type LucideIcon,
} from 'lucide-react';
import { getSupabase, isSupabaseConfigured } from '../../lib/supabase';
import { useOptionalTenant } from '../../core/access/TenantProvider';
import { notifyTasksChanged, openOrContinueTask } from '../../core/workspace/tasks';
import {
  WORKSPACE_PROGRAMS,
  activeProgramFor,
  isTaskProduct,
  programIsAvailable,
  programRoute,
  programStatus,
  type ProgramId,
  type WorkspaceProgram,
} from '../../core/workspace/programs';
import { useNavLock } from './useNavLock';
import { ProgramStatusBadge } from './ProgramStatusBadge';

const ICONS: Record<ProgramId, LucideIcon> = {
  pages: Globe,
  app_builder: AppWindow,
  voice: Mic,
  governance_os: ShieldCheck,
  code_optimizer: Code2,
  compliance: FileCheck2,
  creatorseal: BadgeCheck,
  workflow: Workflow,
  agent_os_api: Terminal,
  digital_clone: UserRound,
  ads: Megaphone,
  insights: BarChart3,
  operations: Boxes,
  finance: Receipt,
  kodee: Server,
};

export function WorkspaceProgramsNav({
  collapsed = false,
  governanceSections,
}: {
  collapsed?: boolean;
  /** Bereiche des Governance OS, aufklappbar unter seinem Eintrag. */
  governanceSections?: ReactNode;
}) {
  const { pathname } = useLocation();
  const lockFor = useNavLock();
  const tenant = useOptionalTenant();
  const direct = activeProgramFor(pathname);
  const active: ProgramId | null = direct ?? (pathname.startsWith('/app/') ? 'governance_os' : null);
  const [govOpen, setGovOpen] = useState(active === 'governance_os');
  useEffect(() => { if (active === 'governance_os') setGovOpen(true); }, [active]);

  function targetOf(program: WorkspaceProgram, locked: boolean): string {
    return programIsAvailable(program) && !locked && program.appRoute ? program.appRoute : programRoute(program.id);
  }

  function onOpen(program: WorkspaceProgram, locked: boolean) {
    // Aufgabe fortsetzen oder anlegen; scheitert still, wenn die Tabelle fehlt.
    const tenantId = tenant?.activeTenantId;
    if (!tenantId || locked || !programIsAvailable(program) || !isTaskProduct(program.id) || !isSupabaseConfigured()) return;
    void openOrContinueTask(getSupabase(), tenantId, program.id, program.label).then((r) => { if (r.ok) notifyTasksChanged(); });
  }

  return (
    <div className="rs-side__section" data-testid="side-group-programs">
      {!collapsed && (
        <p className="rs-side__head" role="heading" aria-level={2}>
          <span className="rs-side__head-text">Programme</span>
          <span className="rs-side__head-count">{WORKSPACE_PROGRAMS.length}</span>
        </p>
      )}
      <div className="rs-side__group">
        {WORKSPACE_PROGRAMS.map((program) => {
          const Icon = ICONS[program.id];
          const status = programStatus(program);
          const lock = program.entitlementKey
            ? lockFor({ route: programRoute(program.id), keys: [program.entitlementKey] })
            : { locked: false as const };
          const locked = status !== 'coming-soon' && lock.locked;
          const preview = locked && program.id === 'voice' && !tenant?.loading && tenant?.hasFeature('beta.voice_preview');
          const isGov = program.id === 'governance_os';
          return (
            <div key={program.id}>
              <div className="flex items-center">
                <Link
                  to={targetOf(program, locked)}
                  onClick={() => onOpen(program, locked)}
                  aria-current={active === program.id ? 'page' : undefined}
                  aria-label={collapsed ? program.label : undefined}
                  className={`rs-side__item flex-1 min-w-0${locked && !preview ? ' rs-side__item--locked' : ''}`}
                  data-testid={`side-program-${program.id}`}
                  data-status={status}
                  data-locked={locked && !preview ? 'true' : 'false'}
                  title={collapsed ? program.label : program.summary}
                >
                  <Icon className="rs-side__icon" aria-hidden="true" />
                  {!collapsed && <span className="rs-side__text">{program.label}</span>}
                  {!collapsed && (preview ? (
                    <span className="text-xs text-titanium-300">Hörprobe</span>
                  ) : locked ? (
                    <Lock className="h-3 w-3 shrink-0" aria-label={`${program.label} ist nicht freigeschaltet`} />
                  ) : status !== 'live' ? (
                    <ProgramStatusBadge status={status} compact />
                  ) : null)}
                </Link>
                {isGov && governanceSections && !collapsed && (
                  <button
                    type="button"
                    aria-label={govOpen ? 'Governance-Bereiche zuklappen' : 'Governance-Bereiche aufklappen'}
                    aria-expanded={govOpen}
                    aria-controls="side-governance-sections"
                    onClick={() => setGovOpen((v) => !v)}
                    className="rs-side__head shrink-0 w-auto px-1"
                    data-testid="side-governance-toggle"
                  >
                    <ChevronDown className="rs-side__chev" aria-hidden="true" />
                  </button>
                )}
              </div>
              {isGov && governanceSections && (
                <div
                  id="side-governance-sections"
                  className="pl-3 border-l border-titanium-800 ml-3"
                  hidden={collapsed || !govOpen}
                  data-testid="side-governance-sections"
                >
                  {governanceSections}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
