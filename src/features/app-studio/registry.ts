/**
 * Register der Studio-Apps. Phase 2 enthält bewusst nur den Landingpage
 * Builder — weitere Apps kommen je eigenem PR (ADR 0012, Phase 3), statt als
 * leere Kacheln, die nichts tun.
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

export const STUDIO_APPS: readonly StudioAppManifest[] = [LANDING_BUILDER_APP];

export function getStudioApp(id: string): StudioAppManifest | undefined {
  return STUDIO_APPS.find((app) => app.id === id);
}

export function isStudioApp(id: string): boolean {
  return getStudioApp(id) !== undefined;
}

export const DEFAULT_STUDIO_APP_ID = LANDING_BUILDER_APP.id;
