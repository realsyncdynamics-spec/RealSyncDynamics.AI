/**
 * Anzeige-Status einer Kundendomain (P1-03) — ausschließlich aus den
 * serverseitig gespeicherten Feldern, die website-domain-manager aus der
 * Cloudflare-Antwort setzt. „Verifiziert“ nur bei cloudflare_status=active
 * UND gesetztem dns_validated_at; alles Unbekannte bleibt „Ausstehend“.
 */
export interface DomainStatusFields {
  cloudflare_status: string | null;
  ssl_status: string | null;
  dns_validated_at?: string | null;
}

export type DomainStatusTone = 'active' | 'validating' | 'failed' | 'pending';

export function domainStatusLabel(d: DomainStatusFields): { label: string; tone: DomainStatusTone } {
  if (d.cloudflare_status === 'failed' || d.ssl_status === 'failed') return { label: 'Fehler', tone: 'failed' };
  if (d.cloudflare_status === 'active' && d.dns_validated_at) {
    return d.ssl_status === 'active'
      ? { label: 'Verifiziert · SSL aktiv', tone: 'active' }
      : { label: 'Verifiziert · SSL ausstehend', tone: 'validating' };
  }
  return { label: 'Ausstehend', tone: 'pending' };
}
