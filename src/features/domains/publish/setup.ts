/**
 * Konkrete Einrichtung, die ein Mensch freigeben muss.
 * Preise nur von den am 2026-12-08 gelesenen Cloudflare-Seiten.
 * Der Abrechnungszeitraum von 0,10 USD je zusätzlichem Custom Hostname
 * steht auf der Tarifseite nicht.
 */

export interface SetupStep {
  provider: string;
  url: string;
  menu: string;
  setting: string;
  expected: string;
  cost: string;
}

export const PLATFORM_HOST_SETUP: readonly SetupStep[] = [
  {
    provider: 'GitHub',
    url: 'https://github.com/settings/installations',
    menu: 'Settings → Applications → Installed GitHub Apps → grok-by-xai → Configure',
    setting: 'Repository access: All repositories. Contents: Read and write. Danach die Verbindungsanfrage in diesem Chat erneut bestätigen.',
    expected: 'Anlegen von refs/heads/prep/sync-pages-host-migration antwortet mit 201, nicht mit 403.',
    cost: 'Keine.',
  },
  {
    provider: 'Cloudflare',
    url: 'https://dash.cloudflare.com/',
    menu: 'Websites → Add a domain',
    setting: 'sites.realsyncdynamicsai.de als eigene Zone mit vollständigem DNS anlegen. Nicht nur als Eintrag unter realsyncdynamicsai.de.',
    expected: 'Universal SSL deckt die Zone und ihre erste Ebene, also *.sites.realsyncdynamicsai.de. Ein Name wie projekt.sites… liegt unter realsyncdynamicsai.de auf der zweiten Ebene und wäre dort nicht gedeckt.',
    cost: 'Eine Free-Zone kostet 0 USD. Advanced Certificate Manager ist dafür nicht nötig. Ein Preis dafür steht auf der gelesenen Produktseite nicht.',
  },
  {
    provider: 'Registrar der Elternzone',
    url: 'https://dash.cloudflare.com/',
    menu: 'DNS der Zone realsyncdynamicsai.de',
    setting: 'NS-Einträge, die Cloudflare für sites.realsyncdynamicsai.de anzeigt, eintragen. Das ist die produktive DNS-Änderung und erst nach Abnahme auszuführen.',
    expected: 'Die neue Zone wird autoritativ. Vorher existiert keine Kundenadresse.',
    cost: 'Keine zusätzliche Cloudflare-Gebühr für die Delegation selbst.',
  },
  {
    provider: 'Cloudflare',
    url: 'https://dash.cloudflare.com/',
    menu: 'Zone sites.realsyncdynamicsai.de → DNS → Records',
    setting: 'Ein proxied Wildcard-Eintrag *. Kein eigenes Custom-Domain je Kundenprojekt. Die Grenze liegt bei 100 Custom Domains pro Zone.',
    expected: 'Ein Worker beantwortet alle Namen. Unbekannte Namen liefern 404 und keinen fremden Mandanten.',
    cost: 'Workers Free: 100.000 Anfragen pro Tag. Workers Paid: 5 USD pro Monat und Konto, darin 10 Millionen Anfragen, danach 0,30 USD je weitere Million.',
  },
  {
    provider: 'Cloudflare',
    url: 'https://dash.cloudflare.com/',
    menu: 'R2 → Create bucket',
    setting: 'Ein Bucket für alle statischen Seiten, Schlüssel tenant/projekt/version. Kein Pages-Projekt je Kunde.',
    expected: 'Seiten liegen als HTML. Auslieferung an das Internet ist bei R2 ohne Egress-Preis.',
    cost: 'Frei bis 10 GB-Monat, 1 Million Class A und 10 Millionen Class B. Danach Standard-Speicher 0,0185 USD je GB-Monat, Class A 4,50 USD je Million, Class B 0,36 USD je Million.',
  },
  {
    provider: 'Openprovider',
    url: 'https://cp.sandbox.openprovider.nl',
    menu: 'Sandbox-Konto neu anlegen, nicht das Produktionskonto',
    setting: 'API-Zugang der Kontaktperson aktivieren. Aufrufe nur gegen https://api.sandbox.openprovider.nl/v1beta/',
    expected: 'Check und Registrierung antworten, ohne eine echte Domain zu kaufen und ohne das Guthaben zu belasten.',
    cost: 'Die Sandbox-Beschreibung nennt keine Käufe und keine Registry-Aufrufe. Ein Produktionsvertrag ist nicht freigegeben.',
  },
];

/** Nur Cloudflare for SaaS, spätere Kundendomains. Nicht die Plattform-Subdomain. */
export function saasHostnameFeeUsd(count: number): number | null {
  if (!Number.isInteger(count) || count < 0) return null;
  if (count <= 100) return 0;
  if (count > 50_000) return null;
  return (count - 100) * 0.1;
}
