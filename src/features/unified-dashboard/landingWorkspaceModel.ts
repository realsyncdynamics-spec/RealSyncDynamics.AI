import type { DashboardProductId } from '../../product/dashboardProductEntry';

export type WorkspaceTool = {
  label: string;
  detail: string;
} & (
  | { kind: 'route'; to: string }
  | { kind: 'action'; action: 'build' | 'scan' }
  | { kind: 'planned' }
);

// Every advertised landing tool has an explicit destination or an honest gap.
// A route means an existing surface, not a claim that its provider is configured.
export const LANDING_WORKSPACE_TOOLS: Record<DashboardProductId, readonly WorkspaceTool[]> = {
  pages: [
    { label: 'KI-Website-Generator', kind: 'action', action: 'build', detail: 'Beschreibung eingeben, Entwurf im Arbeitsbereich speichern und im Editor öffnen.' },
    { label: 'Landingpage-Builder', kind: 'route', to: '/build?kind=landing', detail: 'Neue Landingpage im vorhandenen Build Studio entwerfen.' },
    { label: 'Visueller Editor', kind: 'route', to: '/app/siteos', detail: 'Gespeichertes Projekt wählen und bearbeiten.' },
    { label: 'Branchenvorlagen', kind: 'route', to: '/build?kind=website', detail: 'Branchenbeschreibung und Beispiele im Build Studio verwenden.' },
    { label: 'Formulare', kind: 'route', to: '/app/betrieb', detail: 'Website-Projekte und ihre eingegangenen Anfragen verwalten.' },
    { label: 'Domain und Veröffentlichung', kind: 'route', to: '/app/siteos', detail: 'Projekt öffnen; Veröffentlichung und Domain im Projekt prüfen und freigeben.' },
  ],
  'app-builder': [
    { label: 'KI-Code-Generator', kind: 'route', to: '/build?kind=web_app', detail: 'Anwendungsbeschreibung an die vorhandene Code-Workbench übergeben.' },
    { label: 'Visueller App-Builder', kind: 'route', to: '/build?kind=website', detail: 'Oberflächen im vorhandenen visuellen Website-Editor gestalten; Datenanwendungen separat im Code-Editor.' },
    { label: 'Code-Editor', kind: 'route', to: '/build?kind=web_app', detail: 'App-Projekt anlegen und den projektspezifischen Code-Editor öffnen.' },
    { label: 'Datenbank-Designer', kind: 'planned', detail: 'Ein eigenständiger visueller Datenbank-Designer ist noch nicht angebunden.' },
    { label: 'Vorschau-Umgebung', kind: 'route', to: '/build?kind=web_app', detail: 'Vorschau innerhalb des Anwendungsprojekts verwenden.' },
    { label: 'GitHub-Anbindung', kind: 'planned', detail: 'Kundenbezogener Repository-Export ist hier noch nicht nachgewiesen.' },
  ],
  bots: [
    { label: 'Telefonassistent', kind: 'route', to: '/app/bots', detail: 'Voice-Konfiguration am Bot bearbeiten. Die Telefonie-Verfügbarkeit zeigt der Produktstatus.' },
    { label: 'Chat-Assistent', kind: 'route', to: '/app/bots', detail: 'Bot erstellen, konfigurieren und testen.' },
    { label: 'Wissensbasis', kind: 'route', to: '/app/bots', detail: 'Bot wählen und Wissen sowie Gesprächsvorgaben bearbeiten.' },
    { label: 'Rückrufliste', kind: 'route', to: '/app/bots/inbox', detail: 'Erfasste Rückrufwünsche in den vorhandenen Gesprächen prüfen.' },
    { label: 'Übergabe an Mitarbeitende', kind: 'route', to: '/app/bots/inbox', detail: 'Gespräche und Anfragen im Team-Posteingang bearbeiten.' },
    { label: 'Gesprächsauswertung', kind: 'route', to: '/app/voice', detail: 'Gespeicherte Voice-Sessions und ihren Prüfpfad öffnen.' },
  ],
  ads: [
    { label: 'KI-Bildgenerator', kind: 'planned', detail: 'Die produktive Bildgenerierung ist noch nicht an diese Arbeitsfläche angebunden.' },
    { label: 'KI-Videogenerator', kind: 'planned', detail: 'Ein produktiver Video-Job mit gespeichertem Ergebnis fehlt noch.' },
    { label: 'Werbetexter', kind: 'route', to: '/app/assistant', detail: 'Werbetexte mit dem vorhandenen KI-Assistenten erarbeiten.' },
    { label: 'Markenkit', kind: 'planned', detail: 'Ein gespeichertes Markenkit je Kunde ist noch nicht angebunden.' },
    { label: 'Kampagnenplaner', kind: 'planned', detail: 'Kampagnenfreigabe und Veröffentlichung sind noch nicht vollständig verbunden.' },
    { label: 'Inhaltskalender', kind: 'planned', detail: 'Ein Social-Inhaltskalender ist noch nicht angebunden. Der Scan-Scheduler ist kein Inhaltskalender.' },
  ],
  insights: [
    { label: 'Website-Analyse', kind: 'action', action: 'scan', detail: 'Eine reale Website-Prüfung starten und die zurückgegebenen Befunde ansehen.' },
    { label: 'SEO-Werkzeuge', kind: 'route', to: '/app/seo-marketing-dashboard', detail: 'Vorhandene SEO- und Marketingauswertungen öffnen.' },
    { label: 'Keyword-Recherche', kind: 'planned', detail: 'Ein Keyword-Datenanbieter ist noch nicht angebunden.' },
    { label: 'Wettbewerbsvergleich', kind: 'planned', detail: 'Eine belastbare Wettbewerbsdatenquelle fehlt noch.' },
    { label: 'Website-Überwachung', kind: 'route', to: '/app/monitoring', detail: 'Vorhandenes Monitoring öffnen; Freischaltung und Datenquellen dort prüfen.' },
    { label: 'Berichte', kind: 'route', to: '/app/reports', detail: 'Gespeicherte Auswertungen und Nachweise öffnen.' },
  ],
  creatorseal: [
    { label: 'Asset-Register', kind: 'route', to: '/app/provenance', detail: 'Datei mit Referenz und Prüfsumme im Herkunftsregister erfassen.' },
    { label: 'Prüfsummen', kind: 'route', to: '/app/provenance', detail: 'SHA-256 lokal für eine Datei berechnen und überprüfen.' },
    { label: 'Zeitstempel', kind: 'route', to: '/app/provenance', detail: 'Erfassungszeitpunkte der Nachweiskette prüfen; kein qualifizierter Zeitstempeldienst.' },
    { label: 'C2PA-Prüfung', kind: 'planned', detail: 'Die vorhandene Nachweiskette ersetzt keine vollständige C2PA-Prüfung.' },
    { label: 'Digitale Signatur', kind: 'route', to: '/app/provenance', detail: 'Vorhandene Signaturen prüfen; signierte Ergebnisse setzen die Serverkonfiguration voraus.' },
    { label: 'Nachweis-Export', kind: 'route', to: '/app/provenance', detail: 'Das bestehende Herkunftsnachweis-Bündel exportieren oder offline prüfen.' },
  ],
  governance: [
    { label: 'DSGVO-Website-Scan', kind: 'action', action: 'scan', detail: 'Website prüfen und tatsächliche Befunde bearbeiten.' },
    { label: 'AI-Act-Einstufung', kind: 'route', to: '/app/risk-inventory', detail: 'KI-Systeme und Risikoeinstufungen prüfen.' },
    { label: 'KI-Register', kind: 'route', to: '/app/ai-systems', detail: 'KI-Systeme erfassen und verwalten.' },
    { label: 'Risiken und Vorfälle', kind: 'route', to: '/app/risks', detail: 'Risikoregister öffnen; Vorfälle zusätzlich unter Betriebsaufgaben verwalten.' },
    { label: 'Betroffenenanfragen', kind: 'route', to: '/app/dsr', detail: 'Datenschutzanfragen erfassen und bearbeiten.' },
    { label: 'Nachweis-Ablage', kind: 'route', to: '/app/evidence', detail: 'Nachweise im vorhandenen Evidence-Bereich verwalten.' },
  ],
  workflow: [
    { label: 'Visueller Workflow-Builder', kind: 'route', to: '/app/workflows', detail: 'Workflows verwalten und den verknüpften n8n-Editor öffnen; Verbindung erforderlich.' },
    { label: 'Auslöser und Zeitpläne', kind: 'route', to: '/app/workflows', detail: 'Trigger-Konfiguration und verbundene Workflows prüfen.' },
    { label: 'Webhooks', kind: 'route', to: '/app/webhooks', detail: 'Vorhandene Webhook-Konfiguration verwenden.' },
    { label: 'Connector-Bibliothek', kind: 'route', to: '/app/connectors', detail: 'Dienste im aktiven Arbeitsbereich verbinden.' },
    { label: 'Freigabeschritte', kind: 'route', to: '/app/approvals', detail: 'Anstehende Freigaben prüfen und bearbeiten.' },
    { label: 'Ausführungsverlauf', kind: 'route', to: '/app/workflows', detail: 'Die Ansicht „Verlauf“ der Workflow-Verwaltung öffnen.' },
  ],
  'agent-api': [
    { label: 'Entwicklerkonsole', kind: 'route', to: '/app/agents', detail: 'Agenten und vorhandene Läufe verwalten.' },
    { label: 'API-Schlüssel', kind: 'route', to: '/app/keys', detail: 'API-Schlüssel im geschützten Arbeitsbereich verwalten.' },
    { label: 'Agent Execution API', kind: 'route', to: '/app/api/docs', detail: 'Vorhandene API-Dokumentation öffnen; dies führt keinen Agenten aus.' },
    { label: 'MCP-Registry', kind: 'planned', detail: 'Eine kundenbezogene MCP-Registry ist hier noch nicht angebunden.' },
    { label: 'SDK', kind: 'planned', detail: 'Ein nutzbares SDK mit Kundenkonfiguration ist hier noch nicht eingebunden.' },
    { label: 'Verbrauchsübersicht', kind: 'route', to: '/app/costs', detail: 'Gemessene Kosten und Nutzung ansehen.' },
  ],
};

export const WORKSPACE_JOURNEY = [
  { label: 'Website prüfen', detail: 'Adresse eingeben', action: 'scan' },
  { label: 'Befunde ansehen', detail: 'Gespeicherte Prüfungen', action: 'results' },
  { label: 'Website gestalten', detail: 'Entwurf und Editor', to: '/build?kind=website' },
  { label: 'Assistent einrichten', detail: 'Bots und Voice', to: '/app/bots' },
  { label: 'Abläufe verbinden', detail: 'Workflows und Dienste', to: '/app/workflows' },
  { label: 'Freigeben & nachweisen', detail: 'Ihre Kontrollschicht', to: '/app/approvals' },
] as const;

/** Input convenience only. The existing server scan remains responsible for target validation. */
export function workspaceWebsiteUrl(value: string): string | null {
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(value.trim()) ? value.trim() : 'https://' + value.trim());
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || !url.hostname.includes('.')) return null;
    return url.href;
  } catch { return null; }
}
