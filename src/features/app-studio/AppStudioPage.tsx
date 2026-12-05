/**
 * `/app/studio/:appId` — App Studio in der GovernanceBrowserShell.
 *
 * Bis zu drei Apps nebeneinander über `?with=a,b`. Jede Spalte prüft ihre
 * Entitlements selbst und zeigt bei fehlendem Recht die bestehende
 * Sperransicht (`LockedFeature`) — die Durchsetzung bleibt serverseitig.
 *
 * Mandant: ausschließlich `useTenant().activeTenantId`. Ein `?tenant=` im
 * Link wird nicht gelesen.
 *
 * Der globale Shell-Chat rechts bleibt unverändert; ihn auf Studio-Routen
 * einzuklappen ist eine Funktionsänderung und wartet auf Freigabe
 * (ADR 0012, Frage F2).
 */
import type { ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useTenant } from '../../core/access/TenantProvider';
import { LockedFeature } from '../../core/access/RouteEntitlementGate';
import { decideAccess } from '../../core/access/featureAccess';
import {
  resolveStudioColumns,
  studioHref,
  studioTenantFromSession,
  type StudioAppManifest,
} from './contract';
import { DEFAULT_STUDIO_APP_ID, STUDIO_APPS, getStudioApp, isStudioApp } from './registry';
import { StudioHeader } from './StudioHeader';
import { LandingBuilderStudio } from './apps/LandingBuilderStudio';
import { AppBuilderStudio } from './apps/AppBuilderStudio';
import { WhatsAppBotStudio } from './apps/WhatsAppBotStudio';
import { AgentsStudio } from './apps/AgentsStudio';
import { ComplianceStudio } from './apps/ComplianceStudio';
import { EvidenceVaultStudio } from './apps/EvidenceVaultStudio';

/**
 * Weiß/Carbon nur im Studio (Owner-Freigabe 2026-12-05): `.eos-light` legt
 * die Palette auf weiße Flächen um, `.studio-carbon` setzt die Schrift auf
 * Carbon. Beide Klassen stehen in `src/index.css`.
 */
export const STUDIO_THEME = 'eos-light studio-carbon';

export default function AppStudioPage() {
  const { appId = DEFAULT_STUDIO_APP_ID } = useParams<{ appId: string }>();
  const [params] = useSearchParams();
  const tenant = useTenant();
  const tenantId = studioTenantFromSession(tenant);

  if (!isStudioApp(appId)) {
    return (
      <Notice testId="studio-unknown-app">
        Diese App gibt es im Studio nicht.{' '}
        <Link to={studioHref(DEFAULT_STUDIO_APP_ID)} className="underline underline-offset-4">
          Zum Studio
        </Link>
      </Notice>
    );
  }

  if (tenant.loading) {
    return <Notice testId="studio-loading">Workspace wird geladen …</Notice>;
  }

  if (!tenantId) {
    return (
      <Notice testId="studio-no-tenant">
        Kein Workspace aktiv. Das Studio arbeitet immer im Workspace Ihrer Sitzung.
      </Notice>
    );
  }

  if (tenant.entitlements === null) {
    return (
      <Notice testId="studio-entitlements-unavailable">
        Die Berechtigungen für diesen Workspace sind nicht verfügbar. Bitte laden Sie die Seite erneut.
      </Notice>
    );
  }

  const columns = resolveStudioColumns(appId, params.get('with'), isStudioApp);
  const workspaceName = tenant.tenants.find((t) => t.tenantId === tenantId)?.name ?? null;
  const compact = columns.length > 1;

  return (
    <div className={`flex min-h-0 flex-1 flex-col gap-3 bg-obsidian-950 p-3 ${STUDIO_THEME}`} data-testid="app-studio">
      <StudioAppSwitcher activeIds={columns} />
      <div
        className={`grid min-h-0 flex-1 gap-3 ${compact ? (columns.length === 2 ? 'xl:grid-cols-2' : 'xl:grid-cols-3') : ''}`}
        data-testid="studio-columns"
        data-count={columns.length}
      >
        {columns.map((id) => {
          const app = getStudioApp(id);
          if (!app) return null;
          return (
            <StudioColumn
              key={`${tenantId}:${id}`}
              app={app}
              tenantId={tenantId}
              workspaceName={workspaceName}
              compact={compact}
              hasFeature={tenant.hasFeature}
            />
          );
        })}
      </div>
    </div>
  );
}

function StudioColumn({
  app,
  tenantId,
  workspaceName,
  compact,
  hasFeature,
}: {
  app: StudioAppManifest;
  tenantId: string;
  workspaceName: string | null;
  compact: boolean;
  hasFeature: (key: string) => boolean;
}) {
  const requirement = { route: studioHref(app.id), label: app.name, allOf: app.entitlements };
  // Ohne bekannte Berechtigungen wird oben keine Studio-App eingehängt.
  // Jeder Workspace bekommt außerdem eine neue Instanz mit leerem lokalem Zustand.
  const decision = decideAccess(requirement, hasFeature);
  if (!decision.allowed) {
    return (
      <div className="flex border border-titanium-800" data-testid={`studio-locked-${app.id}`}>
        <LockedFeature requirement={requirement} missing={decision.missing} />
      </div>
    );
  }

  const header = <StudioHeader app={app} tenantId={tenantId} workspaceName={workspaceName} />;
  switch (app.id) {
    case 'landing-builder':
      return <LandingBuilderStudio header={header} compact={compact} />;
    case 'app-builder':
      // Hier ist die Spalte freigegeben; die Engine prüft es trotzdem selbst
      // (Governance-Gate), und das Gateway setzt `siteos.builder` serverseitig durch.
      return <AppBuilderStudio header={header} tenantId={tenantId} entitled={decision.allowed} compact={compact} />;
    case 'whatsapp-bot':
      return <WhatsAppBotStudio header={header} tenantId={tenantId} compact={compact} />;
    case 'agents':
      return <AgentsStudio header={header} tenantId={tenantId} compact={compact} />;
    case 'compliance':
      return <ComplianceStudio header={header} tenantId={tenantId} compact={compact} />;
    case 'evidence-vault':
      return <EvidenceVaultStudio header={header} tenantId={tenantId} compact={compact} />;
    default:
      return <Notice testId={`studio-planned-${app.id}`}>{app.name}: im Studio geplant.</Notice>;
  }
}

/** Apps öffnen oder neben die aktuelle stellen — nur registrierte Apps. */
function StudioAppSwitcher({ activeIds }: { activeIds: readonly string[] }) {
  const [primary, ...rest] = activeIds;
  return (
    <nav className="flex flex-wrap items-center gap-2" aria-label="Studio-Apps" data-testid="studio-switcher">
      {STUDIO_APPS.map((app) => {
        const active = activeIds.includes(app.id);
        return (
          <Link
            key={app.id}
            to={studioHref(app.id)}
            aria-current={app.id === primary ? 'page' : undefined}
            className={`border px-2.5 py-1 text-[11px] ${
              active
                ? 'border-carbon bg-carbon/10 text-titanium-50'
                : 'border-titanium-800 text-titanium-400 hover:border-titanium-600'
            }`}
          >
            {app.name}
          </Link>
        );
      })}
      {rest.length > 0 && (
        <Link
          to={studioHref(primary)}
          className="text-[11px] text-titanium-500 underline underline-offset-4 hover:text-titanium-200"
        >
          Nebeneinander schließen
        </Link>
      )}
    </nav>
  );
}

function Notice({ children, testId }: { children: ReactNode; testId: string }) {
  return (
    <div
      className={`flex flex-1 items-center justify-center bg-obsidian-950 p-8 text-sm text-titanium-400 ${STUDIO_THEME}`}
      data-testid={testId}
    >
      <p className="max-w-md text-center">{children}</p>
    </div>
  );
}
