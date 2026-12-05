/**
 * Register der Studio-Apps. Jede App kommt in einem eigenen PR dazu
 * (ADR 0012, Phase 3) — mit echter Engine, statt als leere Kachel.
 */

import type { StudioAppManifest } from './contract';

export const LANDING_BUILDER_APP: StudioAppManifest = {
  id: 'landing-builder',
  name: 'Landingpage Builder',
  summary: 'Website aus einer Beschreibung bauen und per Anweisung anpassen.',
  statusRef: 'web-builder',
  assistant: {
    engine: { kind: 'siteos-refine' },
    modes: ['build'],
    // Beschreibungen und Seiteninhalte, keine Personendaten-Verarbeitung.
    dataClass: 'public',
  },
  preview: { kind: 'site', buildKind: 'website' },
  entitlements: ['siteos.builder'],
  approvals: [
    { label: 'Übernehmen in den Workspace', by: 'none' },
    { label: 'Veröffentlichen (Publish-Gate)', by: 'owner_admin' },
  ],
  fullViewHref: '/build?kind=website',
};

export const APP_BUILDER_APP: StudioAppManifest = {
  id: 'app-builder',
  name: 'App Builder',
  summary: 'Web-App per Auftrag erzeugen; jede Datei-Aktion läuft durch das Governance-Gate.',
  statusRef: 'web-builder',
  assistant: {
    // System-Prompt liegt heute in `features/app-builder/bolt/system-prompt.ts`,
    // nicht in der Prompt-Registry (Übernahme: ADR 0012 d). Gateway-Profil `local`.
    engine: { kind: 'ai-gateway', promptKey: 'app-builder/system-prompt', defaultProfile: 'local' },
    modes: ['build'],
    // Aufträge beschreiben Betrieb und Inhalte; keine gezielte Personendaten-Verarbeitung.
    dataClass: 'internal',
  },
  preview: { kind: 'code', buildKind: 'web_app' },
  entitlements: ['siteos.builder'],
  approvals: [
    { label: 'Riskante Aufträge (Governance-Gate)', by: 'policy' },
    { label: 'Speichern und Versionen (Vollansicht)', by: 'none' },
  ],
  fullViewHref: '/build?kind=web_app',
};

export const WHATSAPP_BOT_APP: StudioAppManifest = {
  id: 'whatsapp-bot',
  name: 'WhatsApp Bot',
  summary: 'Bot einstellen und mit der echten Bot-Laufzeit testen, bevor Kunden schreiben.',
  statusRef: 'channel-bots',
  assistant: {
    engine: { kind: 'bot-runtime' },
    modes: ['chat'],
    // Kundennachrichten können Personendaten enthalten (Name, Telefon, Anliegen).
    dataClass: 'personal',
  },
  preview: { kind: 'bot-chat' },
  // bots.enabled: Voraussetzung von bot-chat; bots.whatsapp: Kanal (wie /app/bots/whatsapp).
  entitlements: ['bots.enabled', 'bots.whatsapp'],
  approvals: [
    { label: 'Antworten (Regelprüfung vor jeder Antwort)', by: 'policy' },
    { label: 'Nummer verbinden (Meta-Konto)', by: 'owner_admin' },
  ],
  fullViewHref: '/app/bots/whatsapp',
};

export const AGENTS_APP: StudioAppManifest = {
  id: 'agents',
  name: 'Agenten',
  summary: 'Governance-Agenten starten und ihre Befunde und Empfehlungen prüfen.',
  statusRef: 'agent-governance',
  assistant: {
    engine: { kind: 'agent-runtime' },
    modes: ['agent'],
    // Eingaben beschreiben Systeme und Vorgänge des Betriebs.
    dataClass: 'internal',
  },
  preview: { kind: 'agent-result' },
  // Wie /app/agents: kein eigenes Freigabe-Gate; Läufe zählen zu
  // limit.agent_runs_monthly und werden serverseitig gemessen.
  entitlements: [],
  approvals: [
    { label: 'Agenten mit Freigabepflicht', by: 'owner_admin' },
    { label: 'Regelverstöße (Status „blockiert“)', by: 'policy' },
  ],
  fullViewHref: '/app/agents',
};

export const COMPLIANCE_APP: StudioAppManifest = {
  id: 'compliance',
  name: 'Compliance',
  summary: 'Hash-versiegelten Snapshot des Workspace erzeugen, prüfen und herunterladen.',
  // Kein eigener Status-Eintrag für den Bericht; er ist ein Nachweis-Export.
  statusRef: 'evidence-surfaces',
  assistant: {
    engine: { kind: 'report' },
    modes: ['build'],
    // Der Snapshot kann Ereignisse mit Personenbezug enthalten.
    dataClass: 'personal',
  },
  preview: { kind: 'report-preview' },
  // Wie der SubscriptionLimitGuard auf /app/compliance.
  entitlements: ['reports.export'],
  approvals: [{ label: 'Weitergabe an Auditoren (Übergabe-Protokoll)', by: 'owner_admin' }],
  fullViewHref: '/app/compliance',
};

export const EVIDENCE_VAULT_APP: StudioAppManifest = {
  id: 'evidence-vault',
  name: 'Evidence Vault',
  summary: 'Nachweise versioniert ablegen und die Hash-Ketten unabhängig prüfen.',
  // Kein eigener Status-Eintrag für den Vault; er ist eine Nachweisfläche.
  statusRef: 'evidence-surfaces',
  assistant: {
    engine: { kind: 'evidence-chain' },
    modes: ['build'],
    // Gespeichert wird nur der Hash; Gegenstand und Bezeichnung sind Freitext.
    dataClass: 'internal',
  },
  preview: { kind: 'evidence-timeline' },
  // Wie die Route /app/evidence-vault (featureAccess).
  entitlements: ['evidence.advanced'],
  approvals: [{ label: 'Legal Hold und Behörden-Export (Vollansicht)', by: 'owner_admin' }],
  fullViewHref: '/app/evidence-vault',
};

export const STUDIO_APPS: readonly StudioAppManifest[] = [
  LANDING_BUILDER_APP,
  APP_BUILDER_APP,
  WHATSAPP_BOT_APP,
  AGENTS_APP,
  COMPLIANCE_APP,
  EVIDENCE_VAULT_APP,
];

export function getStudioApp(id: string): StudioAppManifest | undefined {
  return STUDIO_APPS.find((app) => app.id === id);
}

export function isStudioApp(id: string): boolean {
  return getStudioApp(id) !== undefined;
}

export const DEFAULT_STUDIO_APP_ID = LANDING_BUILDER_APP.id;
