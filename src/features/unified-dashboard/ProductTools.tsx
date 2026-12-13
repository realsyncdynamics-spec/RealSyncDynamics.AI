import { Link } from 'react-router-dom';
import { PRODUCTS, productNote, productStatus } from '../../components/landing/v3/landingV3Data';
import type { UnifiedCapabilityId } from './unifiedCatalog';

type Action =
  | { to: string; detail?: string }
  | { preview: UnifiedCapabilityId; detail: string }
  | { editor: 'visual' | 'code' }
  | { pending: string };

// Key by public tool name, never by position. Missing bindings have no clickable fallback.
export const toolActions: Record<string, Record<string, Action>> = {
  pages: {
    'KI-Website-Generator': { to: '/build?kind=website' },
    'Landingpage-Builder': { to: '/build?kind=landing' },
    'Visueller Editor': { editor: 'visual' },
    Branchenvorlagen: { to: '/landingpages', detail: 'Vorlage auswählen und im Builder starten' },
    Formulare: { to: '/app/anfragen', detail: 'Eingegangene Website-Anfragen bearbeiten' },
    'Domain und Veröffentlichung': { to: '/app/siteos', detail: 'Projekt öffnen. Veröffentlichung nur nach Freigabe.' },
  },
  'app-builder': {
    'KI-Code-Generator': { to: '/build?kind=web_app', detail: 'Anwendung beschreiben' },
    'Visueller App-Builder': { to: '/build?kind=web_app' },
    'Code-Editor': { editor: 'code' },
    'Datenbank-Designer': { pending: 'Kein Datenbankeditor angebunden' },
    'Vorschau-Umgebung': { preview: 'app', detail: 'Lokalen App-Entwurf ansehen' },
    'GitHub-Anbindung': { pending: 'Kein Projektabgleich angebunden' },
  },
  bots: {
    Telefonassistent: { pending: 'Telefonie noch nicht freigegeben' },
    'Chat-Assistent': { to: '/app/bots', detail: 'Bot erstellen oder bearbeiten' },
    Wissensbasis: { to: '/app/bots', detail: 'Bot auswählen und Unternehmenskontext pflegen' },
    Rückrufliste: { to: '/app/bots/inbox?tab=callbacks', detail: 'Erfasste Rückrufwünsche ansehen' },
    'Übergabe an Mitarbeitende': { to: '/app/bots/inbox', detail: 'Anfragen im Posteingang öffnen' },
    Gesprächsauswertung: { to: '/app/voice', detail: 'Vorhandene Sitzungen ansehen' },
  },
  ads: {
    'KI-Bildgenerator': { preview: 'image', detail: 'Bildentwurf vorbereiten' },
    'KI-Videogenerator': { preview: 'video', detail: 'Lokale Animation, kein KI-Rendering' },
    Werbetexter: { preview: 'instagram', detail: 'Beitragsentwurf vorbereiten' },
    Markenkit: { pending: 'Kein Markenkit angebunden' },
    Kampagnenplaner: { pending: 'Keine Kampagnenbuchung angebunden' },
    Inhaltskalender: { pending: 'Kein Redaktionskalender angebunden' },
  },
  insights: {
    'Website-Analyse': { to: '/app/scans', detail: 'Website prüfen' },
    'SEO-Werkzeuge': { to: '/app/seo-marketing-dashboard', detail: 'Marketingkennzahlen ansehen' },
    'Keyword-Recherche': { pending: 'Keine Suchvolumendaten angebunden' },
    Wettbewerbsvergleich: { pending: 'Keine Vergleichsdaten angebunden' },
    'Website-Überwachung': { to: '/app/monitoring', detail: 'Monitoring öffnen' },
    Berichte: { to: '/app/scans', detail: 'Scanergebnisse ansehen' },
  },
  creatorseal: {
    'Asset-Register': { to: '/app/provenance', detail: 'Asset registrieren' },
    Prüfsummen: { to: '/app/provenance', detail: 'SHA-256 lokal berechnen' },
    Zeitstempel: { to: '/app/governance/evidence', detail: 'Ereignisse der Beweiskette prüfen' },
    'C2PA-Prüfung': { pending: 'Keine vollständige C2PA-Prüfung angebunden' },
    'Digitale Signatur': { to: '/app/provenance', detail: 'Signaturen prüfen' },
    'Nachweis-Export': { to: '/app/provenance', detail: 'Nachweisbündel exportieren' },
  },
  governance: {
    'DSGVO-Website-Scan': { to: '/app/scans' },
    'AI-Act-Einstufung': { to: '/app/ai-systems', detail: 'Risikoklasse im KI-Register prüfen' },
    'KI-Register': { to: '/app/ai-systems' },
    'Risiken und Vorfälle': { to: '/app/risks' },
    Betroffenenanfragen: { to: '/app/dsr' },
    'Nachweis-Ablage': { to: '/app/evidence' },
  },
  workflow: {
    'Visueller Workflow-Builder': { to: '/app/automations', detail: 'Automatisierung aus Vorlagen wählen' },
    'Auslöser und Zeitpläne': { to: '/app/scheduler' },
    Webhooks: { to: '/app/webhooks' },
    'Connector-Bibliothek': { to: '/app/connectors' },
    Freigabeschritte: { to: '/app/approvals' },
    Ausführungsverlauf: { to: '/app/workflows' },
  },
  'agent-api': {
    Entwicklerkonsole: { to: '/app/agents' },
    'API-Schlüssel': { to: '/app/keys' },
    'Agent Execution API': { to: '/app/api/docs', detail: 'API-Dokumentation öffnen' },
    'MCP-Registry': { pending: 'Keine MCP-Verwaltung angebunden' },
    SDK: { pending: 'Kein SDK-Download angebunden' },
    Verbrauchsübersicht: { to: '/app/costs' },
  },
};

export function ProductTools({ sites, onClose, onPreview }: {
  sites: readonly { slug: string; name: string }[];
  onClose: () => void;
  onPreview: (id: UnifiedCapabilityId) => void;
}) {
  return (
    <section aria-label="SYNC-Produkte">
      <p>Produkt auswählen und Werkzeug öffnen. Der Zugriff hängt von Ihrem Tarif und Ihren Rechten ab.</p>
      {PRODUCTS.map(product => {
        const status = productStatus(product);
        const note = productNote(product);
        return (
          <details key={product.key}>
            <summary>{product.name}{status && <small> · {status.label}</small>}</summary>
            {note && <p>{note}</p>}
            <div className="sync-tool-list">
              {product.tools.map(label => {
                const action = toolActions[product.key]?.[label];
                if (!action || 'pending' in action) {
                  return <p key={label}>{label}<small>{action?.pending ?? 'Noch nicht angebunden'}</small></p>;
                }
                if ('preview' in action) {
                  return <button key={label} type="button" onClick={() => onPreview(action.preview)}>
                    {label} · Vorschau<small>{action.detail}</small>
                  </button>;
                }
                if ('editor' in action) {
                  const suffix = action.editor === 'code' ? '/code' : '';
                  return <details key={label}>
                    <summary>{label} · Projekt wählen</summary>
                    <div className="sync-tool-list">
                      {sites.map(site => <Link key={site.slug} onClick={onClose}
                        to={`/builder/${encodeURIComponent(site.slug)}${suffix}`}>{site.name}</Link>)}
                      <Link onClick={onClose} to={suffix ? '/build?kind=web_app' : '/build?kind=landing'}>Neues Projekt erstellen</Link>
                    </div>
                  </details>;
                }
                return <Link key={label} to={action.to} onClick={onClose}>
                  {label}{action.detail && <small>{action.detail}</small>}
                </Link>;
              })}
              {product.key === 'governance' && <Link to="/app/incidents" onClick={onClose}>Vorfälle bearbeiten</Link>}
            </div>
          </details>
        );
      })}
    </section>
  );
}
