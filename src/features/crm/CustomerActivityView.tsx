import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { loadCustomerActivity, type ActivitySnapshot } from './customerActivityApi';
import { activityHref, filterActivity, groupCustomerActivity, type ActivitySource } from './customerActivityModel';
import '../../styles/workspace-layout.css';

const LABELS: Record<ActivitySource, string> = { conversation: 'Gespräch', order: 'Bestellung', appointment: 'Terminanfrage' };
const STATUS: Record<string, string> = { open: 'Offen', closed: 'Geschlossen', new: 'Neu', confirmed: 'Intern bestätigt', fulfilled: 'Erfüllt', cancelled: 'Storniert', requested: 'Angefragt' };

export function CustomerActivityView({ tenantId }: { tenantId: string }) {
  const [snapshot, setSnapshot] = useState<ActivitySnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [source, setSource] = useState<ActivitySource | 'all'>('all');
  const [query, setQuery] = useState('');
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setSnapshot(null);
    setError(false);
    loadCustomerActivity(tenantId).then(next => { if (!cancelled) setSnapshot(next); })
      .catch(() => { if (!cancelled) setError(true); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [tenantId, revision]);
  const current = snapshot?.tenantId === tenantId ? snapshot : null;
  const groups = useMemo(() => current ? groupCustomerActivity(current.rows, tenantId) : [], [current, tenantId]);
  const filtered = filterActivity(groups, query, source);
  return <section className="sync-workspace" data-testid="dashboard-customer-activity">
    <header className="sync-page-head"><div><h1>CRM · Kundenaktivitäten</h1><p>Gespräche, Bestellungen und Terminanfragen aus vorhandenen Bot-Kanälen.</p></div><Link className="sync-button" to="/app/dashboard">Zur Übersicht</Link></header>
    <p>Lesende Vorgangshistorie, keine vollständige Kundenstammdatenbank. Nur vorhandene Gesprächsreferenzen verbinden Vorgänge; gleiche Namen werden nicht automatisch zusammengeführt.</p>
    <div className="sync-actions"><button className="sync-button" type="button" disabled={loading} onClick={() => { setLoading(true); setRevision(value => value + 1); }}>Aktualisieren</button><Link className="sync-button" to="/app/bots/inbox">Posteingang</Link></div>
    <div className="grid gap-3 sm:grid-cols-2">
      <label>Kontakt oder Vorgangs-ID suchen<input type="search" className="sync-input" value={query} onChange={event => setQuery(event.target.value)} /></label>
      <label>Vorgangsart<select className="sync-input" value={source} onChange={event => { const value = event.target.value; if (value === 'all' || value === 'conversation' || value === 'order' || value === 'appointment') setSource(value); }}><option value="all">Alle</option>{Object.entries(LABELS).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label>
    </div>
    {loading && <p role="status">Kundenaktivitäten werden geladen …</p>}
    {error && <p role="alert">Kundenaktivitäten konnten nicht geladen werden.</p>}
    {!loading && current && <>
      {current.errors.length > 0 && <p role="alert">Nicht vollständig abrufbar: {current.errors.map(item => LABELS[item]).join(', ')}.</p>}
      {current.truncated.length > 0 && <p>Anzeige begrenzt: je Quelle höchstens 100 zuletzt angelegte Vorgänge.</p>}
      <p role="status">{filtered.length} von {groups.length} Vorgangsgruppen im geladenen Ausschnitt. Keine Anzahl eindeutiger Kunden.</p>
      {filtered.length === 0 && <p>Keine passenden abrufbaren Vorgänge.</p>}
      {filtered.map(group => <details className="sync-panel" key={group.key}>
        <summary>{group.label} · {group.events.length} Vorgang/Vorgänge · {group.linked ? 'Gesprächsbezug vorhanden' : 'Nicht zugeordnet'}</summary>
        <ul>{group.events.map(event => <li className="sync-action-row" key={event.source + ':' + event.id}><div><strong>{LABELS[event.source]} · {STATUS[event.status] ?? 'Status ungeklärt'}</strong><p>{Number.isFinite(Date.parse(event.at)) ? new Date(event.at).toLocaleString('de-DE') : 'Zeit unbekannt'}</p><small className="break-all">{event.id}</small></div><Link className="sync-button" to={activityHref(event.source)}>Arbeitsbereich öffnen</Link></li>)}</ul>
      </details>)}
    </>}
    <p>Kontaktanlage, Firmen, Vertriebspipeline, Aufgaben, Zuordnungsfreigaben und CSV-Import/Export benötigen noch die gesicherte CRM-Persistenz.</p>
  </section>;
}
