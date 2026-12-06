/**
 * Sync.AI Workspace — Register der Apps auf der Startfläche nach dem Login.
 *
 * Vorlage: Claude-Design „Sync.AI Workspace – Dashboard und Module“
 * (Gruppen Erstellen · Bots · Automatisieren · Governance · Konto).
 *
 * Regeln (AGENTS.md, ADR 0012):
 *   - Status kommt ausschließlich aus `src/product/implementation-status.ts`
 *     (`statusRef`). Ohne Eintrag dort heißt es „VORHANDEN“ (Route im Code,
 *     kein Statusnachweis) — nie „LIVE“.
 *   - Eine App ohne Route ist nicht anklickbar; keine leeren Kacheln, die so
 *     tun, als gäbe es etwas.
 *   - Kein Anbietername im Voice-Eintrag, solange die Datenschutzregel offen
 *     ist (ADR 0012, Frage F4).
 *
 * Reine Datei ohne React, damit sie direkt testbar ist.
 */

import { STATUS_LABEL, getImplementation } from '../../../product/implementation-status';

export type WorkspaceGroupId = 'create' | 'bots' | 'automate' | 'governance' | 'account';

export interface WorkspaceApp {
  id: string;
  name: string;
  description: string;
  /** Bestehende Route; `null` = noch nicht gebaut. */
  route: string | null;
  /** Eintrag in `IMPLEMENTATION_ITEMS`, falls es einen gibt. */
  statusRef?: string;
}

export interface WorkspaceGroup {
  id: WorkspaceGroupId;
  label: string;
  apps: readonly WorkspaceApp[];
}

export const WORKSPACE_ROUTE = '/app/workspace';

export const WORKSPACE_GROUPS: readonly WorkspaceGroup[] = [
  {
    id: 'create',
    label: 'Erstellen',
    apps: [
      {
        id: 'landing-builder',
        name: 'Landingpage Builder',
        description: 'Webseiten und Landingpages per Anweisung erstellen und anpassen. Veröffentlichen nach Freigabe.',
        route: '/app/studio/landing-builder',
        statusRef: 'web-builder',
      },
      {
        id: 'app-builder',
        name: 'App Builder',
        description: 'Web-Apps aus einer Beschreibung bauen und als Vorschau starten.',
        route: '/build?kind=web_app',
        statusRef: 'web-builder',
      },
      {
        id: 'creative-studio',
        name: 'Bild & Video Studio',
        description: 'Werbebilder, Videos und Social-Posts erzeugen. Noch nicht gebaut.',
        route: null,
        statusRef: 'creative-studio',
      },
    ],
  },
  {
    id: 'bots',
    label: 'Bots',
    apps: [
      {
        id: 'voice',
        name: 'Voice Bot',
        description: 'Telefonassistent. Heute Sitzungsliste; Telefonie ist noch nicht angebunden.',
        route: '/app/voice',
        statusRef: 'voice-telephony',
      },
      {
        id: 'whatsapp',
        name: 'WhatsApp Bot',
        description: 'WhatsApp-Assistent einrichten und Unterhaltungen begleiten.',
        route: '/app/bots/whatsapp',
        statusRef: 'channel-bots',
      },
      {
        id: 'bot-inbox',
        name: 'Bot-Inbox',
        description: 'Alle Bot-Gespräche an einem Ort, Übergabe an Mitarbeiter.',
        route: '/app/bots/inbox',
        statusRef: 'channel-bots',
      },
    ],
  },
  {
    id: 'automate',
    label: 'Automatisieren',
    apps: [
      {
        id: 'workflows',
        name: 'Workflows',
        description: 'Abläufe mit Auslösern, Freigaben und Verlauf.',
        route: '/app/workflows',
        statusRef: 'automation-n8n',
      },
      {
        id: 'agents',
        name: 'Agenten',
        description: 'KI-Agenten starten, Aufgaben delegieren, Status und Kosten sehen.',
        route: '/app/agents',
        statusRef: 'agent-registry-command-center',
      },
    ],
  },
  {
    id: 'governance',
    label: 'Governance',
    apps: [
      {
        id: 'governance-overview',
        name: 'Governance-Übersicht',
        description: 'Bisherige Übersicht mit Einrichtung, KI-Systemen und Risiken.',
        route: '/governance/dashboard',
      },
      {
        id: 'compliance',
        name: 'Compliance',
        description: 'DSGVO- und AI-Act-Prüfungen, Risiken und Berichte.',
        route: '/app/compliance',
      },
      {
        id: 'evidence-vault',
        name: 'Evidence Vault',
        description: 'Nachweise der Agenten- und App-Aktionen.',
        route: '/app/evidence-vault',
        statusRef: 'evidence-surfaces',
      },
    ],
  },
  {
    id: 'account',
    label: 'Konto',
    apps: [
      {
        id: 'settings',
        name: 'Einstellungen',
        description: 'Profil, Team, Integrationen und API-Schlüssel.',
        route: '/app/settings',
      },
      {
        id: 'billing',
        name: 'Abrechnung',
        description: 'Abos, Verbrauch und Rechnungen.',
        route: '/app/billing',
        statusRef: 'stripe-checkout-e2e',
      },
    ],
  },
];

/** Canonical nine-product view of the RealSync platform infrastructure.
 * Statuses use the existing implementation registry; missing evidence stays
 * visible as VORHANDEN or GEPLANT instead of being promoted to LIVE.
 */
export const WORKSPACE_PRODUCTS: readonly WorkspaceApp[] = [
  {
    id: 'sync-pages',
    name: 'Sync Pages',
    description: 'Website- und Landingpage-Erstellung mit Freigabe vor Veröffentlichung.',
    route: '/app/studio/landing-builder',
    statusRef: 'web-builder',
  },
  {
    id: 'app-builder-product',
    name: 'App Builder',
    description: 'Web-Apps aus Beschreibungen erstellen und als Vorschau prüfen.',
    route: '/build?kind=web_app',
    statusRef: 'web-builder',
  },
  {
    id: 'voice-product',
    name: 'Voice',
    description: 'Telefonagenten und Gesprächsübersicht; der Telefoniekanal ist noch nicht produktiv freigegeben.',
    route: '/app/voice',
    statusRef: 'voice-telephony',
  },
  {
    id: 'ads',
    name: 'Ads',
    description: 'Kampagnenbilder und Videos; Generierung ist noch nicht bereitgestellt.',
    route: null,
    statusRef: 'creative-studio',
  },
  {
    id: 'insights',
    name: 'Insights',
    description: 'Berichte und Auswertungen im vorhandenen Workspace. Ein eigener Produktstatus ist noch nicht belegt.',
    route: '/app/reports',
  },
  {
    id: 'creator-seal',
    name: 'CreatorSeal',
    description: 'Inhaltsherkunft und Nachweisprüfung über die vorhandene Ansicht für Herkunftsnachweise.',
    route: '/app/provenance',
  },
  {
    id: 'compliance-product',
    name: 'Compliance',
    description: 'Governance-Runtime, Richtlinien, Risiken und Compliance-Nachweise.',
    route: '/governance/dashboard',
    // Kein statusRef: Der Status der Governance-Runtime (P0) belegt keine
    // eigenständige Produktreife von Compliance. Bis D-02 entschieden ist,
    // zeigt die Kachel VORHANDEN (Oberfläche existiert), nicht LIVE.
  },
  {
    id: 'workflow-product',
    name: 'Workflow',
    description: 'Automatisierungen mit Auslösern, Freigaben und Verlauf; Ausführung ist noch Preview.',
    route: '/app/workflows',
    statusRef: 'automation-n8n',
  },
  {
    id: 'agent-os-api',
    name: 'Agent OS API',
    description: 'Governed API-Einstieg für Agenten und SDKs; als Plattformprodukt noch Preview.',
    route: '/app/governance/router',
    statusRef: 'agent-governance',
  },
];

export const WORKSPACE_APPS: readonly WorkspaceApp[] = WORKSPACE_GROUPS.flatMap((g) => g.apps);

/** Anzeige-Status: aus der Status-SSoT, sonst ehrlich „VORHANDEN“ bzw. „GEPLANT“. */
export function workspaceStatusLabel(app: WorkspaceApp): string {
  const status = app.statusRef ? getImplementation(app.statusRef)?.status : undefined;
  if (status) return STATUS_LABEL[status];
  return app.route ? 'VORHANDEN' : 'GEPLANT';
}

/** Anklickbar nur mit Route. */
export function isWorkspaceAppOpenable(app: WorkspaceApp): app is WorkspaceApp & { route: string } {
  return typeof app.route === 'string' && app.route.startsWith('/');
}

export type WorkspaceMode = 'chat' | 'research' | 'agent' | 'build';

export const WORKSPACE_MODES: readonly { id: WorkspaceMode; label: string }[] = [
  { id: 'chat', label: 'Chat' },
  { id: 'research', label: 'Research' },
  { id: 'agent', label: 'Agent' },
  { id: 'build', label: 'Build' },
];

/**
 * Was die Aufgaben-Eingabe heute tatsächlich tut. Nur „Build“ hat einen
 * angebundenen Weg (Landingpage Builder im Studio). Die übrigen Modi sind
 * noch nicht an das AI Gateway angeschlossen — die Oberfläche sagt das,
 * statt eine Antwort vorzutäuschen.
 */
export function resolveWorkspaceTask(
  mode: WorkspaceMode,
  text: string,
): { kind: 'navigate'; to: string } | { kind: 'not-connected' } | { kind: 'empty' } {
  if (text.trim() === '') return { kind: 'empty' };
  if (mode === 'build') return { kind: 'navigate', to: '/app/studio/landing-builder' };
  return { kind: 'not-connected' };
}
