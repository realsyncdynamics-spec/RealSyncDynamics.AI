/**
 * Domain Manager — eigene Domain für SYNC-Pages-Kundenseiten (P1-03).
 *
 * Schreibt ausschließlich über die Edge Function `website-domain-manager`
 * (JWT, Mandant aus dem Projekt, nur Owner/Admin). Die Liste liest
 * `website_domains` per RLS; Status und Verifikation setzt allein der Server
 * aus der Cloudflare-Antwort (Migration 20261207170000 sperrt direkte
 * Schreibzugriffe). Nie ein vorgetäuschtes „verifiziert“.
 */

import { useState, useEffect, useCallback } from 'react';
import { Card } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { getSupabase } from '../../lib/supabase';
import { getSupabaseUrl } from '../../lib/supabaseUrl';
import { domainStatusLabel } from './domainStatus';
import './DomainManager.css';

interface Domain {
  id: string;
  domain: string;
  domain_type: 'subdomain' | 'custom';
  cloudflare_status: string | null;
  ssl_status: string | null;
  dns_validated_at?: string | null;
  status_message?: string | null;
  last_checked_at?: string | null;
  connected_at?: string | null;
}

interface DnsRecordHint {
  type: 'CNAME' | 'TXT';
  name: string;
  value: string;
  ttl: string;
}

interface DnsInstructions {
  kind: 'subdomain' | 'apex';
  records: DnsRecordHint[];
  hints: string[];
}

interface DomainManagerProps {
  projectId: string;
  tenantId: string;
  /** Zeigt den Preview-Hinweis (Funktion noch nicht produktiv verifiziert). */
  previewMode?: boolean;
  onDomainConnected?: (domain: Domain) => void;
}

interface DomainResponse {
  ok?: boolean;
  data?: { domain?: Domain & { verified?: boolean }; dns?: DnsInstructions | null; status?: string };
}

async function callDomainManager(body: Record<string, unknown>): Promise<DomainResponse> {
  const sb = getSupabase();
  const { data: sessionData } = await sb.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) {
    throw new Error('Nicht angemeldet — Domain-Verwaltung erfordert Check-in.');
  }

  const response = await fetch(`${getSupabaseUrl()}/functions/v1/website-domain-manager`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const msg =
      payload?.error?.message ||
      payload?.message ||
      `Domain-Operation fehlgeschlagen (${response.status})`;
    throw new Error(typeof msg === 'string' ? msg : 'Domain-Operation fehlgeschlagen');
  }
  return payload as DomainResponse;
}

export function DomainManager({
  projectId,
  tenantId,
  previewMode = true,
  onDomainConnected,
}: DomainManagerProps) {
  const [domains, setDomains] = useState<Domain[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showAddDomain, setShowAddDomain] = useState(false);
  const [newDomain, setNewDomain] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [busyDomain, setBusyDomain] = useState<string | null>(null);
  const [validationError, setValidationError] = useState('');
  const [listError, setListError] = useState<string | null>(null);
  const [dnsByDomain, setDnsByDomain] = useState<Record<string, DnsInstructions>>({});

  const loadDomains = useCallback(async () => {
    setListError(null);
    try {
      const sb = getSupabase();
      // `*`: die P1-03-Spalten (status_message …) existieren erst nach der
      // Migration — eine feste Spaltenliste würde davor die Liste brechen.
      const { data, error } = await sb
        .from('website_domains')
        .select('*')
        .eq('project_id', projectId)
        .eq('tenant_id', tenantId)
        .order('created_at', { ascending: false });

      if (error) {
        setDomains([]);
        setListError(error.message);
        return;
      }
      setDomains((data ?? []) as Domain[]);
    } catch (err) {
      setDomains([]);
      setListError(err instanceof Error ? err.message : 'Domains konnten nicht geladen werden');
    } finally {
      setIsLoading(false);
    }
  }, [projectId, tenantId]);

  useEffect(() => {
    setIsLoading(true);
    void loadDomains();
  }, [loadDomains]);

  function rememberDns(result: DomainResponse) {
    const d = result.data?.domain?.domain;
    const dns = result.data?.dns;
    if (d && dns) setDnsByDomain((prev) => ({ ...prev, [d]: dns }));
  }

  async function connectDomain(e: React.FormEvent) {
    e.preventDefault();
    setValidationError('');

    if (!newDomain.trim()) {
      setValidationError('Bitte eine Domain angeben, z. B. www.ihre-firma.de.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await callDomainManager({
        action: 'connect-domain',
        project_id: projectId,
        // Wird serverseitig ignoriert (Mandant kommt aus dem Projekt); nur
        // für den bis zum Deploy laufenden Altstand der Function mitgesendet.
        tenant_id: tenantId,
        domain: newDomain.trim().toLowerCase(),
      });
      rememberDns(result);
      await loadDomains();
      setNewDomain('');
      setShowAddDomain(false);
      if (onDomainConnected && result.data?.domain) onDomainConnected(result.data.domain);
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'Unbekannter Fehler');
    } finally {
      setIsSubmitting(false);
    }
  }

  async function refreshDomain(domain: string, retry = false) {
    setValidationError('');
    setBusyDomain(domain);
    try {
      const result = await callDomainManager({
        action: 'refresh-status',
        project_id: projectId,
        tenant_id: tenantId,
        domain,
        retry,
      });
      rememberDns(result);
      await loadDomains();
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'Statusabfrage fehlgeschlagen');
    } finally {
      setBusyDomain(null);
    }
  }

  async function disconnectDomain(domain: string) {
    if (!confirm(`${domain} entfernen? Die Domain wird auch bei Cloudflare vom Projekt gelöst.`)) return;
    setValidationError('');
    setBusyDomain(domain);
    try {
      await callDomainManager({
        action: 'disconnect-domain',
        project_id: projectId,
        tenant_id: tenantId,
        domain,
      });
      setDnsByDomain((prev) => {
        const next = { ...prev };
        delete next[domain];
        return next;
      });
      await loadDomains();
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'Entfernen fehlgeschlagen');
    } finally {
      setBusyDomain(null);
    }
  }

  return (
    <div className="domain-manager">
      <div className="domain-header">
        <h3>Eigene Domain</h3>
        <button type="button" className="btn-secondary" onClick={() => setShowAddDomain(true)}>
          + Domain verbinden
        </button>
      </div>

      {previewMode && (
        <div
          className="info-box"
          style={{ marginBottom: '1rem' }}
          data-testid="domain-bind-preview-banner"
        >
          <p>
            <strong>Preview:</strong> Die Domain wird bei Cloudflare am Pages-Projekt Ihrer Seite
            angelegt. „Verifiziert“ erscheint erst, wenn Cloudflare die Domain bestätigt —
            vorher nie.
          </p>
        </div>
      )}

      {listError && (
        <div className="error-message" role="status">
          Domains konnten nicht gelesen werden: {listError}
        </div>
      )}

      {validationError && !showAddDomain && (
        <div className="error-message" role="alert">{validationError}</div>
      )}

      {isLoading ? (
        <div className="loading">Domains werden geladen…</div>
      ) : domains.length > 0 ? (
        <div className="domains-list">
          {domains.map((domain) => {
            const status = domainStatusLabel(domain);
            const dns = dnsByDomain[domain.domain];
            const busy = busyDomain === domain.domain;
            return (
              <Card key={domain.id} className="domain-card">
                <div className="domain-info">
                  <div>
                    <h4>{domain.domain}</h4>
                    <p className="type">
                      {domain.domain_type === 'subdomain' ? 'Verwaltete Subdomain' : 'Eigene Domain'}
                    </p>
                  </div>
                </div>

                <div className="domain-status">
                  <div className="status-item">
                    <span className="label">Status</span>
                    <span className={`status status--${status.tone}`} data-testid="domain-status">
                      {status.label}
                    </span>
                  </div>
                  <div className="status-item">
                    <span className="label">SSL</span>
                    <span className={`status status--${domain.ssl_status === 'active' ? 'active' : domain.ssl_status === 'failed' ? 'failed' : 'pending'}`}>
                      {domain.ssl_status === 'active' ? 'aktiv' : domain.ssl_status === 'failed' ? 'Fehler' : 'ausstehend'}
                    </span>
                  </div>
                </div>

                {domain.status_message && (
                  <p className="error-message" style={{ marginTop: '0.5rem' }}>
                    Cloudflare: {domain.status_message}
                  </p>
                )}

                {dns && (
                  <div className="info-box" style={{ marginTop: '0.75rem' }} data-testid="domain-dns-instructions">
                    <p><strong>DNS-Eintrag beim Domain-Anbieter:</strong></p>
                    {dns.records.map((r) => (
                      <p key={`${r.type}-${r.name}`} className="font-mono text-xs">
                        {r.type} · {r.name} → {r.value}
                      </p>
                    ))}
                    {dns.hints.map((h) => (
                      <p key={h} className="text-xs">{h}</p>
                    ))}
                  </div>
                )}

                <div className="domain-actions">
                  <button
                    type="button"
                    className="btn-small"
                    disabled={busy}
                    onClick={() => void refreshDomain(domain.domain)}
                  >
                    {busy ? 'Prüfe…' : 'Status prüfen'}
                  </button>
                  {status.tone !== 'active' && (
                    <button
                      type="button"
                      className="btn-small"
                      disabled={busy}
                      onClick={() => void refreshDomain(domain.domain, true)}
                    >
                      Prüfung neu anstoßen
                    </button>
                  )}
                  {status.tone === 'active' && (
                    <a
                      href={`https://${domain.domain}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-small"
                    >
                      Seite öffnen
                    </a>
                  )}
                  <button
                    type="button"
                    className="btn-small btn-small--danger"
                    disabled={busy}
                    onClick={() => void disconnectDomain(domain.domain)}
                  >
                    Entfernen
                  </button>
                </div>

                {domain.last_checked_at && (
                  <small className="connected-date">
                    Zuletzt geprüft {new Date(domain.last_checked_at).toLocaleString('de-DE')}
                  </small>
                )}
              </Card>
            );
          })}
        </div>
      ) : (
        <Card className="empty-state">
          <p>Noch keine eigene Domain verbunden</p>
          <button type="button" className="btn-primary" onClick={() => setShowAddDomain(true)}>
            Domain verbinden
          </button>
        </Card>
      )}

      {showAddDomain && (
        <div className="modal-overlay" onClick={() => setShowAddDomain(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Domain verbinden</h3>

            <form onSubmit={(e) => void connectDomain(e)}>
              <div className="input-group">
                <Input
                  label="Domain"
                  placeholder="www.ihre-firma.de"
                  value={newDomain}
                  onChange={(e) => setNewDomain(e.target.value)}
                />
              </div>

              {validationError && <div className="error-message">{validationError}</div>}

              <div className="info-box">
                <p>
                  Voraussetzung: Die Seite wurde mindestens als Vorschau veröffentlicht. Nur Owner
                  und Admins können Domains verbinden.
                </p>
                <p>
                  Danach zeigen wir den DNS-Eintrag (CNAME auf die Pages-Adresse Ihrer Seite).
                  Empfohlen ist eine Subdomain wie <strong>www.</strong>; Domains ohne „www“
                  funktionieren nur, wenn die DNS-Zone bei Cloudflare liegt.
                </p>
              </div>

              <div className="modal-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setShowAddDomain(false)}
                >
                  Abbrechen
                </button>
                <button type="submit" className="btn-primary" disabled={isSubmitting}>
                  {isSubmitting ? 'Verbinden…' : 'Domain verbinden'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
