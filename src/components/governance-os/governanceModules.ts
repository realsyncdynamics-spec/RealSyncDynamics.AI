import type { GovernanceModule, ModuleGate } from './governanceBrowserTypes';
import {
  PLAN_ORDER,
  planById,
  hasModule,
  hasPermission,
  limitOf,
  planGrants,
  planRank,
  resolvePlan,
  type PlanId,
} from '@/shared/pricing';

/**
 * Navigations-Module des Governance-Workspace.
 *
 * ⚠️  Kein Modul führt eine eigene Plan-Liste. Der Zugriff wird über ein
 *     `gate` aus der Pricing-SSoT abgeleitet (`shared/pricing.ts`) — sonst
 *     driften Navigation und Pricing auseinander, was vor diesem Refactoring
 *     nachweislich passiert ist (z.B. war der Evidence Vault im Pricing ab
 *     Starter enthalten, in der Navigation aber erst ab Agency sichtbar).
 *
 * Gate-Arten:
 *   all         — für jeden Plan sichtbar (Konto-, Übersichts- und Free-Audit-Flächen)
 *   module      — Modul muss im Plan freigeschaltet sein
 *   permission  — Berechtigung muss im Plan gesetzt sein
 *   limit       — numerisches Limit muss mindestens `min` betragen
 *   entitlement — Entitlement-Key muss im Plan gewährt sein (kanonisch,
 *                 identisch mit View und Server; siehe governanceBrowserTypes)
 */
export const GOVERNANCE_MODULES: GovernanceModule[] = [
  {
    id: 'overview',
    label: 'Übersicht',
    icon: 'Home',
    // Governance remains a separate protected module alongside the new home.
    route: '/governance/dashboard',
    status: 'live',
    gate: { kind: 'all' },
    description: 'Zentrale Governance-Übersicht (ComplianceStatusDashboard)',
  },
  {
    id: 'home',
    label: 'Workspace',
    icon: 'LayoutDashboard',
    // Alias redirect → /app/dashboard (no second dashboard).
    route: '/app/home',
    status: 'live',
    gate: { kind: 'all' },
    description: 'Alias auf die Sync & AI Startfläche (Auth erforderlich)',
  },
  {
    id: 'builder',
    label: 'App Builder',
    icon: 'Sparkles',
    // Kundenerlebnis-Check 07.12.2026: Der auf der Startseite beworbene
    // App Builder war in der App nur über die Chat-Schnellaktion erreichbar.
    // Zugriff prüft BuildStudioPage selbst (builder-entitlement-gate).
    route: '/build',
    status: 'beta',
    gate: { kind: 'all' },
    description: 'Website, Landingpage oder App aus einer Beschreibung entwerfen (Vorschau)',
  },
  {
    id: 'modules',
    label: 'Module',
    icon: 'Layers',
    route: '/app/modules',
    status: 'live',
    // Für jeden Plan sichtbar: Der Hub zeigt gerade auch gesperrte
    // Capabilities — mit Aktivierungspfad über das zentrale Billing.
    gate: { kind: 'all' },
    description: 'Capability-Übersicht: aktivieren, öffnen, upgraden',
  },
  {
    // Spec: docs/product/governance-activation.md. Org+Scope persist; Blueprint/Extraction Preview.
    id: 'activation',
    label: 'Activation',
    icon: 'Sparkles',
    route: '/app/activation',
    status: 'beta',
    gate: { kind: 'all' },
    description: 'Turn existing data into operational governance',
  },
  {
    id: 'websites',
    label: 'Websites',
    icon: 'Globe',
    route: '/app/websites',
    status: 'live',
    gate: { kind: 'all' },
    description: 'Website-Governance, Scans und Findings',
  },
  {
    id: 'evidence',
    label: 'Evidence',
    icon: 'FileCheck2',
    route: '/app/evidence',
    status: 'live',
    gate: { kind: 'all' },
    description: 'Hashes, Snapshots und Prüfpfade (read-only im Free Audit)',
  },
  {
    id: 'voice',
    label: 'Voice',
    icon: 'Mic',
    route: '/app/voice',
    status: 'live',
    gate: { kind: 'all' },
    description: 'Governed Voice Sessions · Tool-Verdicts · Evidenz (read-only)',
  },
  {
    id: 'ai-systems',
    label: 'KI-Systeme',
    icon: 'Cpu',
    route: '/app/ai-systems',
    status: 'beta',
    gate: { kind: 'module', module: 'eu_ai_act' },
    description: 'KI-System-Registry und EU-AI-Act-Dokumentation',
  },
  {
    id: 'risks',
    label: 'Risiken',
    icon: 'AlertTriangle',
    route: '/app/risks',
    status: 'beta',
    gate: { kind: 'module', module: 'risk_register' },
    description: 'Risikoidentifikation und Priorisierung',
  },
  {
    id: 'monitoring',
    label: 'Monitoring',
    icon: 'Activity',
    route: '/app/monitoring',
    status: 'beta',
    gate: { kind: 'module', module: 'monitoring' },
    description: 'Laufende Überwachung von Assets und Kontrollen',
  },
  {
    id: 'ambient-ai',
    label: 'Ambient AI',
    icon: 'Activity',
    route: '/app/ambient-ai',
    status: 'beta',
    gate: { kind: 'module', module: 'monitoring' },
    description: 'Governance für Wearables, Sensoren und physische KI-Runtimes',
  },
  {
    id: 'security-signals',
    label: 'Security Signals',
    icon: 'ShieldAlert',
    route: '/app/security-signals',
    status: 'beta',
    gate: { kind: 'module', module: 'monitoring' },
    description: 'Sicherheitssignale und Auffälligkeiten',
  },
  {
    id: 'vendors',
    label: 'Dienstleister',
    icon: 'Building2',
    route: '/app/vendors',
    status: 'beta',
    gate: { kind: 'module', module: 'policy_engine' },
    description: 'Auftragsverarbeiter und Drittparteienrisiko',
  },
  {
    id: 'vendor-exposure',
    label: 'Vendor Exposure',
    icon: 'ShieldAlert',
    route: '/app/vendor-exposure',
    status: 'beta',
    gate: { kind: 'module', module: 'policy_engine' },
    description: 'Executive Drittparteien-Exposure aus Risiko, DPA und Transferstatus',
  },
  {
    id: 'reports',
    label: 'Berichte',
    icon: 'BarChart3',
    route: '/app/reports',
    status: 'beta',
    gate: { kind: 'module', module: 'compliance_reports' },
    description: 'Compliance-Berichte je Rahmenwerk',
  },
  {
    id: 'dpia',
    label: 'DSFA',
    icon: 'FileSearch',
    route: '/app/dpia',
    // Die Fläche lädt echte DSFA-Datensätze (DpiasView). „roadmap" hat sie nur
    // im Dock versteckt, obwohl moduleConfig.ts sie als live führt.
    status: 'beta',
    gate: { kind: 'module', module: 'policy_engine' },
    description: 'Datenschutz-Folgenabschätzung',
  },
  {
    id: 'alerts',
    label: 'Alerts',
    icon: 'Bell',
    route: '/app/alerts',
    status: 'beta',
    gate: { kind: 'module', module: 'alerts' },
    description: 'Benachrichtigungen bei neuen Findings',
  },
  {
    id: 'actions',
    label: 'Action Center',
    icon: 'ListChecks',
    route: '/app/actions',
    status: 'beta',
    gate: { kind: 'module', module: 'remediation' },
    description: 'Mandantenweite Maßnahmen aus Incidents, DSRs und DSFA-Reviews',
  },
  {
    id: 'remediation',
    label: 'Maßnahmen',
    icon: 'Wrench',
    route: '/app/remediation',
    status: 'roadmap',
    gate: { kind: 'module', module: 'remediation' },
    description: 'Behebungspläne und Fortschrittsverfolgung',
  },
  {
    id: 'billing',
    label: 'Abrechnung',
    icon: 'CreditCard',
    route: '/app/billing',
    status: 'live',
    gate: { kind: 'all' },
    description: 'Plan, Rechnungen und Zahlungsmittel',
  },
  {
    // Gate `all`: Der Marketplace zeigt gerade das, was **noch nicht** im
    // Plan steckt. Ihn hinter ein Modul-Gate zu legen hiesse, ihn genau
    // denen zu verbergen, für die er gedacht ist.
    id: 'marketplace',
    label: 'Marketplace',
    icon: 'Store',
    route: '/app/marketplace',
    status: 'live',
    gate: { kind: 'all' },
    description: 'Zubuchbare Dienste und ihr aktueller Zustand',
  },
  {
    id: 'team',
    label: 'Team',
    icon: 'Users',
    route: '/app/team',
    status: 'live',
    gate: { kind: 'limit', limit: 'seats', min: 2 },
    description: 'Mitglieder, Rollen und Einladungen',
  },
  {
    id: 'workflows',
    label: 'Workflows',
    icon: 'GitBranch',
    route: '/app/workflows',
    status: 'live',
    gate: { kind: 'module', module: 'workflows' },
    description: 'Mehrstufige Governance-Abläufe mit Freigaben',
  },
  {
    id: 'agents',
    label: 'Agents',
    icon: 'Bot',
    route: '/app/agents',
    status: 'live',
    gate: { kind: 'all' },
    description: 'Governance-Agents und ihre Läufe',
  },
  {
    // M1 Agent Command Center — Agentenregister; Decision Inbox folgt (M2–M4).
    id: 'agent-command-center',
    label: 'Agent Command Center',
    icon: 'Bot',
    route: '/app/command-center',
    status: 'beta',
    gate: { kind: 'all' },
    description: 'Alle Agenten, Status nur aus belegten Quellen',
  },
  {
    // Geräte-lokales Setup: Verbindung, Rolle, Governance-Test, Profil. Kein Server-Speicher.
    id: 'local-ai',
    label: 'Local AI',
    icon: 'Cpu',
    route: '/app/local-ai/onboarding',
    status: 'beta',
    gate: { kind: 'all' },
    description: 'Lokale KI (Ollama) prüfen, testen und kontrolliert freischalten',
  },
  {
    id: 'bots',
    label: 'Bots',
    icon: 'MessageSquare',
    route: '/app/bots',
    status: 'live',
    gate: { kind: 'module', module: 'ai_bots' },
    description: 'Governance-Bots über alle Kanäle',
  },
  {
    id: 'digital-employees',
    label: 'Mitarbeiter',
    icon: 'Users',
    route: '/app/mitarbeiter',
    status: 'beta',
    gate: { kind: 'module', module: 'ai_bots' },
    description: 'Digitale Mitarbeiter: Kanäle, Stimme, Avatar & Governance',
  },
  {
    id: 'automations',
    label: 'Automationen',
    icon: 'Zap',
    route: '/app/automations',
    status: 'live',
    gate: { kind: 'module', module: 'automation_engine' },
    description: 'Automationsläufe und Skills',
  },
  {
    id: 'governance-router',
    label: 'Router',
    icon: 'Share2',
    route: '/app/governance/router',
    status: 'live',
    gate: { kind: 'entitlement', key: 'ai.tool.automations' },
    description: 'OpenAI-kompatibler Governance-Eingang für Cursor und SDKs',
  },
  {
    id: 'kodee',
    label: 'Kodee',
    icon: 'Terminal',
    route: '/kodee',
    status: 'live',
    // Chat offen (Gateway-Kontingent je Plan); SSH-Aktionen und Diagnose
    // verlangen ai.tool.vps_status (ActionRunner, KodeeView, functions/kodee).
    gate: { kind: 'all' },
    description: 'Server-Operations-Assistent · SSH-Aktionen ab Agency',
  },
  {
    id: 'provenance',
    label: 'Herkunftsnachweis',
    icon: 'BadgeCheck',
    route: '/app/provenance',
    status: 'live',
    gate: { kind: 'permission', permission: 'provenanceSigning' },
    description: 'Signatur, Chain-of-Custody und Trust-Score',
  },
  {
    id: 'bulk',
    label: 'Bulk Jobs',
    icon: 'Layers',
    route: '/app/bulk',
    status: 'live',
    gate: { kind: 'permission', permission: 'bulkOperations' },
    description: 'Massenläufe über viele Domains',
  },
  {
    id: 'scheduler',
    label: 'Scheduler',
    icon: 'CalendarClock',
    route: '/app/scheduler',
    status: 'live',
    gate: { kind: 'permission', permission: 'scheduler' },
    description: 'Geplante Läufe und Alarmierung',
  },
  {
    id: 'evidence-vault',
    label: 'Evidence Vault',
    icon: 'Archive',
    route: '/app/evidence-vault',
    status: 'live',
    // Die Route ist der *erweiterte* Vault (EvidenceVaultAdvancedView, gated
    // auf `evidence.advanced`, ab Growth). `permissions.evidenceVault` liegt
    // schon auf Starter — die Kachel stand offen, die Fläche sperrte.
    gate: { kind: 'entitlement', key: 'evidence.advanced' },
    description: 'Unveränderliche Snapshots, Retention und Legal Hold',
  },
  {
    id: 'policy-packs',
    label: 'Policy Packs',
    icon: 'Scale',
    route: '/app/policy-packs',
    status: 'live',
    // PolicyPacksView und `policy-packs` (Server) prüfen `policy.packs`, das
    // ab Starter liegt. Das Modul `dsgvo` hat auch Free — die Kachel zeigte
    // dem Free-Nutzer offen, was die Fläche ihm dann verweigerte.
    gate: { kind: 'entitlement', key: 'policy.packs' },
    description: 'Aktive Rahmenwerke des Plans verwalten',
  },
  {
    id: 'documents',
    label: 'Dokumente',
    icon: 'FileText',
    route: '/app/documents',
    status: 'live',
    gate: { kind: 'all' },
    description: 'Erzeugte Dokumente und Nachweise',
  },
  {
    id: 'audit',
    label: 'Audit Center',
    icon: 'ClipboardCheck',
    route: '/app/audit',
    status: 'live',
    gate: { kind: 'module', module: 'audit_center' },
    description: 'Prüfpfad, Audit-Läufe und Exporte',
  },
  {
    id: 'settings',
    label: 'Einstellungen',
    icon: 'Settings',
    route: '/app/settings',
    status: 'live',
    gate: { kind: 'all' },
    description: 'Konto, Sicherheit und Integrationen',
  },
  // Flächen mit echter Mandanten-API, die bisher nur per Direkt-URL erreichbar
  // waren (moduleConfig.ts bzw. öffentliche Nav). Keine zweite Registry:
  // dieselbe Liste speist Seitenleiste und Tab-Leiste. Mock- und Demo-Flächen
  // (Prüfpfad-Attrappe, Runtime-VVT) bleiben draußen.
  {
    id: 'scans',
    label: 'Scans',
    icon: 'Activity',
    route: '/app/scans',
    status: 'beta',
    gate: { kind: 'all' },
    description: 'Scan-Läufe des Mandanten',
  },
  {
    id: 'risk-inventory',
    label: 'Risikoinventar',
    icon: 'ShieldAlert',
    route: '/app/risk-inventory',
    status: 'beta',
    gate: { kind: 'entitlement', key: 'governance.risk_register' },
    description: 'AI-Act-Risikoinventar',
  },
  {
    id: 'incidents',
    label: 'Vorfälle',
    icon: 'AlertTriangle',
    route: '/app/incidents',
    status: 'live',
    gate: { kind: 'all' },
    description: 'Sicherheitsvorfälle und Meldestatus',
  },
  {
    id: 'dsr',
    label: 'Betroffenenrechte',
    icon: 'ClipboardList',
    route: '/app/dsr',
    status: 'live',
    gate: { kind: 'all' },
    description: 'Auskunft, Löschung und weitere Betroffenenanfragen',
  },
  {
    id: 'analytics',
    label: 'Analytics',
    icon: 'BarChart3',
    route: '/app/analytics',
    status: 'beta',
    gate: { kind: 'all' },
    description: 'KPI-Verlauf aus gespeicherten Snapshots',
  },
  {
    id: 'approvals',
    label: 'Freigaben',
    icon: 'ShieldCheck',
    route: '/app/approvals',
    status: 'live',
    gate: { kind: 'all' },
    description: 'Warteschlange für entscheidungspflichtige Ereignisse',
  },
  {
    id: 'gates',
    label: 'Policy-Gates',
    icon: 'ClipboardCheck',
    route: '/app/governance/gates',
    status: 'live',
    gate: { kind: 'all' },
    description: 'Vom Policy Decision Point angehaltene Aktionen',
  },
  {
    id: 'mappings',
    label: 'Zuordnung',
    icon: 'GitMerge',
    route: '/app/mappings',
    status: 'live',
    gate: { kind: 'all' },
    description: 'Assets auf Framework-Kontrollen abbilden',
  },
  {
    id: 'webhooks',
    label: 'Webhooks',
    icon: 'Zap',
    route: '/app/webhooks',
    status: 'beta',
    gate: { kind: 'entitlement', key: 'webhooks.enabled' },
    description: 'Ausgehende Ereignis-Endpunkte',
  },
  {
    id: 'connectors',
    label: 'Anbindungen',
    icon: 'Share2',
    route: '/app/connectors',
    status: 'beta',
    gate: { kind: 'all' },
    description: 'Externe Systeme anbinden',
  },
  {
    id: 'keys',
    label: 'Ingest-Keys',
    icon: 'Server',
    route: '/app/keys',
    status: 'live',
    gate: { kind: 'all' },
    description: 'Schlüssel für die Governance-Ingest-API',
  },
  {
    id: 'costs',
    label: 'Kosten',
    icon: 'CreditCard',
    route: '/app/costs',
    status: 'beta',
    gate: { kind: 'all' },
    description: 'Token-Verbrauch des Mandanten',
  },
  {
    // ADR 0012: gemeinsames Studio. Freischaltung je App im Studio selbst
    // (Spalten-Sperre), deshalb hier kein Gate.
    id: 'app-studio',
    label: 'App Studio',
    icon: 'Sparkles',
    route: '/app/studio/landing-builder',
    status: 'beta',
    gate: { kind: 'all' },
    description: 'Apps bauen und bearbeiten: Assistent links, Vorschau rechts',
  },
  {
    // Startfläche „Sync.AI Workspace“: alle Apps in Gruppen, Aufgaben-Eingabe.
    // Status je App aus implementation-status.ts; Sperren in den Apps selbst.
    id: 'workspace',
    label: 'Workspace',
    icon: 'Home',
    route: '/app/workspace',
    status: 'beta',
    gate: { kind: 'all' },
    description: 'Alle Apps auf einen Blick, Aufgabe starten',
  },
  {
    id: 'evidence-integrity',
    label: 'Beweiskette',
    icon: 'FileCheck2',
    route: '/app/governance/evidence',
    status: 'live',
    gate: { kind: 'all' },
    description: 'Unversehrtheit der Evidence-Kette prüfen',
  },
];

/** Alle nicht-Roadmap-Module für die Tab-Leiste. */
export const TAB_MODULES = GOVERNANCE_MODULES.filter(
  (m) => m.status === 'live' || m.status === 'beta',
);

/** Roadmap-Module für den More-Dock. */
export const DOCK_MODULES = GOVERNANCE_MODULES.filter(
  (m) => m.status === 'roadmap',
);

/** Wertet ein Gate gegen einen konkreten Plan aus. */
function gateAllows(gate: ModuleGate, planId: PlanId): boolean {
  switch (gate.kind) {
    case 'all':
      return true;
    case 'module':
      return hasModule(planId, gate.module);
    case 'permission':
      return hasPermission(planId, gate.permission);
    case 'limit': {
      const value = limitOf(planId, gate.limit);
      return value === -1 || value >= gate.min;
    }
    case 'entitlement':
      return planGrants(planId, gate.key);
  }
}

/**
 * Die Pläne, die auf ein Modul zugreifen dürfen — abgeleitet, nicht gepflegt.
 */
export function plansForModule(module: GovernanceModule): PlanId[] {
  return PLAN_ORDER.filter((planId) => gateAllows(module.gate, planId));
}

/**
 * Hat `userPlan` Zugriff auf das Modul?
 * Akzeptiert PlanId, Plan-Key und Altdaten (`scale` → `partner`).
 * Unbekannte Pläne erhalten keinen Zugriff — defensiver Default.
 */
export function canAccessModule(module: GovernanceModule, userPlan: string | null | undefined): boolean {
  const plan = resolvePlan(userPlan);
  if (!plan) return false;
  return gateAllows(module.gate, plan.id);
}

/**
 * Mindest-Plan für ein Modul (niedrigster Plan nach kanonischer Reihenfolge,
 * der das Gate erfüllt). Liefert `enterprise`, wenn kein Plan es erfüllt —
 * dieser Fall sollte durch den Konsistenztest ausgeschlossen sein.
 */
export function minimumPlanForModule(module: GovernanceModule): PlanId {
  const allowed = plansForModule(module);
  return allowed.length > 0 ? allowed[0] : 'enterprise';
}

/** Anzeigename des Mindest-Plans, z.B. für Upgrade-Hinweise. */
export function minimumPlanLabelForModule(module: GovernanceModule): string {
  return planById(minimumPlanForModule(module)).name;
}

/** Sortierrang eines Plans — Re-Export für Navigations-Logik. */
export { planRank };
