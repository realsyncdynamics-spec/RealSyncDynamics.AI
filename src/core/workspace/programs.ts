// Die neun Programme des Arbeitsbereichs (Festlegung 06.12.2026).
//
// Eine Quelle für Seitenleiste, Programmseite und Aufgaben-Tabs. Der Status
// kommt aus src/product/implementation-status.ts (AGENTS.md: keine eigene
// Statusbehauptung); ohne Eintrag gilt `coming-soon`. Die Freischaltung
// prüft der Server — die Oberfläche zeigt nur ein Schloss.

import type { EntitlementKey } from '@/shared/pricing';
import { getImplementation, type ImplementationStatus } from '../../product/implementation-status';
import {
  WORKSPACE_PRODUCTS,
  WORKSPACE_PRODUCT_ENTITLEMENT,
  WORKSPACE_PRODUCT_LABELS,
  type WorkspaceProduct,
} from './handoff';

export interface WorkspaceProgram {
  id: WorkspaceProduct;
  label: string;
  /** Kurzbeschreibung aus Kundensicht: was man damit tut. */
  summary: string;
  /** Vorhandene App-Route im Arbeitsbereich; null = noch keine Oberfläche. */
  appRoute: string | null;
  /** Freischalt-Schlüssel; null = noch nicht buchbar. */
  entitlementKey: EntitlementKey | null;
  /** Eintrag in implementation-status.ts, aus dem der Status kommt. */
  statusId: string | null;
}

const SUMMARIES: Record<WorkspaceProduct, string> = {
  pages: 'Landingpages und Websites erstellen, ansehen und veröffentlichen.',
  app_builder: 'Anwendungen und Oberflächen aus vorhandenen Bausteinen bauen.',
  voice: 'Telefonassistenten einrichten, Gesprächsabläufe festlegen.',
  ads: 'Werbeabläufe und Werbeinhalte vorbereiten.',
  insights: 'Auswertungen und Berichte aus freigegebenen Datenquellen.',
  creatorseal: 'Herkunft digitaler Inhalte nachweisen und prüfen.',
  compliance: 'Prüfungen, Berichte und Nachweise für DSGVO und EU AI Act.',
  workflow: 'Abläufe mit Auslösern, Freigaben und Integrationen.',
  agent_os_api: 'Kontrollierte Agentenausführung über die API.',
};

const APP_ROUTES: Record<WorkspaceProduct, string | null> = {
  pages: '/app/siteos',
  app_builder: '/app/siteos',
  voice: '/app/voice',
  ads: null,
  insights: null,
  creatorseal: '/app/provenance',
  compliance: '/app/compliance',
  workflow: '/app/workflows',
  agent_os_api: '/app/keys',
};

const STATUS_IDS: Record<WorkspaceProduct, string | null> = {
  pages: 'web-builder',
  app_builder: 'web-builder',
  voice: 'voice-agent-onboarding',
  ads: null,
  insights: null,
  creatorseal: 'provenance',
  compliance: 'gdpr-audit-module',
  workflow: 'automation-n8n',
  agent_os_api: null,
};

export const WORKSPACE_PROGRAMS: readonly WorkspaceProgram[] = WORKSPACE_PRODUCTS.map((id) => ({
  id,
  label: WORKSPACE_PRODUCT_LABELS[id],
  summary: SUMMARIES[id],
  appRoute: APP_ROUTES[id],
  entitlementKey: WORKSPACE_PRODUCT_ENTITLEMENT[id] as EntitlementKey | null,
  statusId: STATUS_IDS[id],
}));

export function programById(id: string | undefined | null): WorkspaceProgram | undefined {
  return WORKSPACE_PROGRAMS.find((p) => p.id === id);
}

export function programRoute(id: WorkspaceProduct): string {
  return `/app/programme/${id}`;
}

/** Status aus implementation-status.ts; ohne Oberfläche oder Eintrag: coming-soon. */
export function programStatus(program: WorkspaceProgram): ImplementationStatus {
  if (!program.appRoute || !program.statusId) return 'coming-soon';
  return getImplementation(program.statusId)?.status ?? 'coming-soon';
}

/** Kann der Kunde das Programm heute öffnen? (Freischaltung prüft der Server.) */
export function programIsAvailable(program: WorkspaceProgram): boolean {
  return programStatus(program) !== 'coming-soon' && program.appRoute !== null && program.entitlementKey !== null;
}

/** Aktives Programm zu einem Pfad (für die Seitenleiste). */
export function activeProgramFor(pathname: string): WorkspaceProduct | null {
  const m = pathname.match(/^\/app\/programme\/([a-z_]+)/);
  if (m && programById(m[1])) return m[1] as WorkspaceProduct;
  return null;
}
