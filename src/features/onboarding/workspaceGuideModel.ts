/**
 * RealSync Workspace Guide — same underlying app routes, no parallel onboarding.
 * Completion is self-reported. A checked step is NOT a verified backend release.
 */
export type WorkspaceFocus =
  | 'none' | 'governance' | 'voice' | 'builder' | 'creative' | 'landing' | 'optimizer';
export type WorkspaceStepId = 'profile' | 'team' | 'focus' | 'first-result' | 'review';

export interface WorkspaceGuideStep {
  id: WorkspaceStepId;
  title: string;
  detail: string;
  href: string | null;
  cta: string;
}

export interface WorkspaceFocusOption {
  id: Exclude<WorkspaceFocus, 'none'>;
  title: string;
  detail: string;
  href: string;
  status: 'implementiert' | 'zu prüfen';
}

/**
 * Produktwahl im Onboarding. Reihenfolge und Namen wie der Produktkatalog der
 * Startseite (verbindliche Produktstruktur, Owner 06.12.2026): KI-Bots, App Builder,
 * Governance OS, Claude Code Optimizer — gleichwertig und einzeln nutzbar.
 * Die IDs bleiben unverändert, weil die gewählte Ausrichtung gespeichert ist.
 * Landingpage (Website-Modus des App Builders) und Bild & Video bleiben als
 * Erweiterungen wählbar. Ziele sind die vorhandenen Produktfunktionen.
 */
export const FOCUS_OPTIONS: WorkspaceFocusOption[] = [
  { id: 'voice', title: 'KI-Bots & Voice-Agenten', detail: 'Chat-Assistenten einrichten; Telefonie ist in Vorbereitung.', href: '/app/bots', status: 'zu prüfen' },
  { id: 'builder', title: 'App Builder', detail: 'Idee beschreiben und einen ersten Website- oder Anwendungsentwurf erstellen.', href: '/build?kind=web_app', status: 'zu prüfen' },
  { id: 'governance', title: 'Governance OS', detail: 'KI-Systeme, Risiken und Nachweise einrichten.', href: '/app/activation', status: 'implementiert' },
  { id: 'optimizer', title: 'Claude Code Optimizer', detail: 'Website-Adresse prüfen und Befunde abarbeiten.', href: '/claude-code-optimizer/scan', status: 'zu prüfen' },
  { id: 'landing', title: 'Landingpage (App Builder)', detail: 'Website-Modus des App Builders.', href: '/build?kind=landing', status: 'zu prüfen' },
  { id: 'creative', title: 'Bild & Video', detail: 'Verfügbare KI-Werkzeuge prüfen, keine automatische Freigabe.', href: '/tools', status: 'zu prüfen' },
];

export function workspaceGuideSteps(
  focus: WorkspaceFocus,
  canInvite: boolean,
): WorkspaceGuideStep[] {
  const selected = FOCUS_OPTIONS.find((x) => x.id === focus);
  const steps: WorkspaceGuideStep[] = [
    { id: 'profile', title: 'Arbeitsbereich einrichten', detail: 'Unternehmensdaten, Branche und Einstellungen prüfen.', href: '/app/company', cta: 'Firmenprofil öffnen' },
  ];
  if (canInvite) steps.push({
    id: 'team', title: 'Team einladen', detail: 'Mitglieder nur bei Bedarf einladen; Rollen über die bestehende Verwaltung vergeben.', href: '/tenant/invites', cta: 'Einladungen verwalten',
  });
  steps.push(
    { id: 'focus', title: 'Produkt auswählen', detail: 'Wähle aus, mit welchem RealSync-Modul du beginnen möchtest.', href: null, cta: 'Produkt wählen' },
    { id: 'first-result', title: 'Ersten Anwendungsfall starten', detail: selected
      ? 'Öffne den vorhandenen Einstieg für ' + selected.title + '. Funktionsbereitschaft gesondert prüfen.'
      : 'Wähle zuerst ein Produkt aus.', href: selected?.href ?? null, cta: selected ? 'Modul öffnen' : 'Produkt wählen' },
    { id: 'review', title: 'Einrichtung überprüfen', detail: 'Rechte, Datenschutz und echte Ergebnisse kontrollieren. Ein Haken ist keine technische Abnahme.', href: '/app/dashboard', cta: 'Dashboard prüfen' },
  );
  return steps;
}

export function workspaceGuideProgress(
  steps: WorkspaceGuideStep[], completed: string[],
): { done: number; total: number; percent: number } {
  const valid = new Set(steps.map((step) => step.id));
  const done = new Set(completed.filter((step) => valid.has(step as WorkspaceStepId))).size;
  return { done, total: steps.length, percent: steps.length ? Math.round(100 * done / steps.length) : 0 };
}
