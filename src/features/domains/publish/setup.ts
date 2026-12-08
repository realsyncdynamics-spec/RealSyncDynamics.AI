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
    setting: 'Nur das Repository RealSyncDynamics.AI. Contents: Read and write. Danach die Verbindungsanfrage in diesem Chat erneut bestätigen.',
    expected: 'Anlegen von refs/heads/prep/sync-pages-host-migration antwortet mit 201, nicht mit 403.',
    cost: 'Keine.',
  },
  {
    provider: 'Cloudflare',
    url: 'https://developers.cloudflare.com/terraform/how-to/create-secondary-zone/',
    menu: 'Nicht ausführen: eigene Zone für die Subdomain',
    setting: 'sites.realsyncdynamicsai.de nicht als eigene Zone anlegen und keine NS-Delegation eintragen.',
    expected: 'Die Terraform-Dokumentation beschränkt Subdomain-Zonen auf Enterprise. Dieser Weg ist verworfen.',
    cost: 'Keine Enterprise-Buchung.',
  },
  {
    provider: 'Cloudflare',
    url: 'https://dash.cloudflare.com/',
    menu: 'Zone realsyncdynamicsai.de → SSL/TLS → Edge Certificates → Order Advanced Certificate',
    setting: 'Zertifikat für *.sites.realsyncdynamicsai.de. Universal SSL deckt diese zweite Ebene nicht. Vorher den Preis im Konto lesen.',
    expected: 'Das Zertifikat ist ausgestellt. Erst dann kann hostReady wahr werden.',
    cost: 'Die gelesene Produktseite nennt keinen Preis. Nicht kaufen, bevor der Kontopreis bestätigt und freigegeben ist.',
  },
  {
    provider: 'Cloudflare',
    url: 'https://dash.cloudflare.com/',
    menu: 'Zone realsyncdynamicsai.de → DNS → Records',
    setting: 'Ein proxied Eintrag *.sites. Keine NS-Records. Die Worker-Route exakt *.sites.realsyncdynamicsai.de/*.',
    expected: 'api, www, app und landingpages bleiben außerhalb der Route.',
    cost: 'Workers Free: 100.000 Anfragen pro Tag. Workers Paid: 5 USD pro Monat und Konto, darin 10 Millionen Anfragen, danach 0,30 USD je weitere Million. DNS-Änderung erst nach Abnahme.',
  },
  {
    provider: 'Cloudflare',
    url: 'https://dash.cloudflare.com/',
    menu: 'R2 → Create bucket',
    setting: 'Ein privater Bucket, Schlüssel tenant/projekt/version. Kein Pages-Projekt je Kunde.',
    expected: 'Der Worker liest nur das Objekt des aufgerufenen Hosts.',
    cost: 'Frei bis 10 GB-Monat, 1 Million Class A und 10 Millionen Class B. Danach Standard-Speicher 0,0185 USD je GB-Monat, Class A 4,50 USD je Million, Class B 0,36 USD je Million.',
  },
  {
    provider: 'Openprovider',
    url: 'https://cp.sandbox.openprovider.nl',
    menu: 'Sandbox-Konto neu anlegen, nicht das Produktionskonto',
    setting: 'API-Zugang der Kontaktperson aktivieren. Aufrufe nur gegen https://api.sandbox.openprovider.nl/v1beta/',
    expected: 'Verfügbarkeit, Preis und simulierte Registrierung bleiben getrennte Aufrufe. Nichts wird als registriert markiert.',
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
