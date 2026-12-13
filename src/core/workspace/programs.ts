// Programme des Dashboards (linke Leiste) — Festlegungen 06./07.12.2026:
// Alle Programme stehen in EINER Liste links, die Leiste lässt sich auf- und
// zuklappen (Vorbild: die Claude-Oberfläche). Die neun Zielprodukte plus die
// vorhandenen Programme Governance OS und Claude Code Optimizer sowie der
// geplante Digitale Klon.
//
// Status kommt aus src/product/implementation-status.ts (AGENTS.md: keine
// eigene Statusbehauptung); ohne Eintrag oder Oberfläche gilt `coming-soon`.
// Die Freischaltung prüft der Server — die Oberfläche zeigt nur ein Schloss.

import type { EntitlementKey } from '@/shared/pricing';
import { getImplementation, type ImplementationStatus } from '../../product/implementation-status';
import { WORKSPACE_PRODUCTS, type WorkspaceProduct } from './handoff';

export type ProgramId =
  | WorkspaceProduct
  | 'governance_os'
  | 'code_optimizer'
  | 'digital_clone'
  | 'operations'
  | 'finance'
  | 'kodee';

export interface WorkspaceProgram {
  id: ProgramId;
  label: string;
  /** Kurzbeschreibung aus Kundensicht: was man damit tut. */
  summary: string;
  /** Vorhandene Oberfläche; null = noch keine. */
  appRoute: string | null;
  /** Freischalt-Schlüssel; null = ohne eigene Freischaltung nutzbar (sofern Oberfläche vorhanden). */
  entitlementKey: EntitlementKey | null;
  /** Eintrag in implementation-status.ts, aus dem der Status kommt. */
  statusId: string | null;
}

/** Reihenfolge der Leiste: zuerst die Verkaufsprodukte nach K6. */
export const WORKSPACE_PROGRAMS: readonly WorkspaceProgram[] = [
  { id: 'pages', label: 'Landingpage-Builder', summary: 'Landingpages und Websites erstellen, ansehen und veröffentlichen.', appRoute: '/app/siteos', entitlementKey: 'siteos.builder', statusId: 'web-builder' },
  { id: 'app_builder', label: 'App Builder', summary: 'Anwendungen und Oberflächen aus vorhandenen Bausteinen bauen.', appRoute: '/build', entitlementKey: 'siteos.builder', statusId: 'web-builder' },
  { id: 'voice', label: 'Voice & KI-Bots', summary: 'Telefonassistent, WhatsApp und Website-Chat einrichten.', appRoute: '/app/voice', entitlementKey: 'bots.voice', statusId: 'voice-agent-onboarding' },
  { id: 'governance_os', label: 'Governance OS', summary: 'KI-Systeme erfassen, bewerten, Regeln durchsetzen und Nachweise führen.', appRoute: '/app/dashboard', entitlementKey: null, statusId: 'governance-activation' },
  { id: 'code_optimizer', label: 'Claude Code Optimizer', summary: 'Claude-Code-Projekte prüfen und Kosten senken.', appRoute: '/claude-code-optimizer', entitlementKey: null, statusId: 'cloud-code-optimizer' },
  { id: 'compliance', label: 'Compliance', summary: 'Prüfungen, Berichte und Nachweise für DSGVO und EU AI Act.', appRoute: '/app/compliance', entitlementKey: 'compliance.export', statusId: 'gdpr-audit-module' },
  { id: 'creatorseal', label: 'CreatorSeal', summary: 'Herkunft digitaler Inhalte nachweisen und prüfen.', appRoute: '/app/provenance', entitlementKey: 'provenance.basic', statusId: 'provenance' },
  { id: 'workflow', label: 'Workflow', summary: 'Abläufe mit Auslösern, Freigaben und Integrationen.', appRoute: '/app/workflows', entitlementKey: null, statusId: 'automation-n8n' },
  { id: 'agent_os_api', label: 'Agent OS API', summary: 'Kontrollierte Agentenausführung über die API.', appRoute: '/app/keys', entitlementKey: 'api.access', statusId: 'agent-os-api' },
  { id: 'operations', label: 'Lager', summary: 'Artikel, Bestände, Lieferanten, Lagerorte und Barcodes verwalten.', appRoute: '/operations', entitlementKey: null, statusId: 'operations-inventory' },
  { id: 'finance', label: 'Finanzen', summary: 'Steuerbelege sammeln, Fristen im Blick behalten und Nachweise exportieren.', appRoute: '/finance', entitlementKey: null, statusId: 'finance-tax-evidence' },
  { id: 'kodee', label: 'Kodee', summary: 'Server-Assistent: Zustand prüfen, Diagnosen und Empfehlungen.', appRoute: '/kodee', entitlementKey: null, statusId: 'kodee' },
  { id: 'digital_clone', label: 'Digitaler Klon', summary: 'Digitaler Klon für Content Creator mit Herkunftsnachweis.', appRoute: null, entitlementKey: null, statusId: null },
  { id: 'ads', label: 'Ads', summary: 'Werbeabläufe und Werbeinhalte vorbereiten.', appRoute: null, entitlementKey: null, statusId: null },
  { id: 'insights', label: 'Insights', summary: 'Auswertungen und Berichte aus freigegebenen Datenquellen.', appRoute: null, entitlementKey: null, statusId: null },
];

export function programById(id: string | undefined | null): WorkspaceProgram | undefined {
  return WORKSPACE_PROGRAMS.find((p) => p.id === id);
}

export function programRoute(id: ProgramId): string {
  return `/app/programme/${id}`;
}

/** Programme mit Aufgaben (workspace_tasks) — die neun Zielprodukte. */
export function isTaskProduct(id: ProgramId): id is WorkspaceProduct {
  return (WORKSPACE_PRODUCTS as readonly string[]).includes(id);
}

/** Status aus implementation-status.ts; ohne Oberfläche oder Eintrag: coming-soon. */
export function programStatus(program: WorkspaceProgram): ImplementationStatus {
  if (!program.appRoute || !program.statusId) return 'coming-soon';
  return getImplementation(program.statusId)?.status ?? 'coming-soon';
}

/** Hat das Programm eine nutzbare Oberfläche? (Freischaltung prüft der Server.) */
export function programIsAvailable(program: WorkspaceProgram): boolean {
  return programStatus(program) !== 'coming-soon' && program.appRoute !== null;
}

/** Aktives Programm zu einem Pfad (für die Seitenleiste). */
export function activeProgramFor(pathname: string): ProgramId | null {
  const m = pathname.match(/^\/app\/programme\/([a-z_]+)/);
  if (m && programById(m[1])) return m[1] as ProgramId;
  for (const p of WORKSPACE_PROGRAMS) {
    if (p.appRoute && p.id !== 'app_builder' && (pathname === p.appRoute || pathname.startsWith(`${p.appRoute}/`))) return p.id;
  }
  return null;
}
