import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, CalendarDays, Check, FolderOpen, Inbox, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import { ProductWheel } from '../../components/landing/v3/ProductWheel';
import { SyncHeroStage } from '../../components/landing/v3/SyncHeroStage';
import { PRODUCTS, productNote, productStatus } from '../../components/landing/v3/landingV3Data';
import { useTenant } from '../../core/access/TenantProvider';
import { parseDashboardProduct, type DashboardProductId } from '../../product/dashboardProductEntry';
import {
  buildSite, errorMessage, listScans, listSites, runScan,
  type ScanRow, type SiteOverviewRow,
} from '../siteos/siteOsApi';
import { LANDING_WORKSPACE_TOOLS, workspaceWebsiteUrl, type WorkspaceTool } from './landingWorkspaceModel';
import '../../styles/landing-v3.css';
import '../../styles/landing-workspace-dashboard.css';

type Snapshot = { tenantId: string; sites: SiteOverviewRow[] | null; scans: ScanRow[] | null; loadedAt: number };

function Tool({ tool, onAction }: { tool: WorkspaceTool; onAction: (action: 'build' | 'scan') => void }) {
  const content = <><strong>{tool.label}</strong><span>{tool.detail}</span></>;
  if (tool.kind === 'planned') return <details className="sw-tool sw-tool--planned"><summary><strong>{tool.label}</strong><small>In Vorbereitung</small></summary><p>{tool.detail}</p></details>;
  return tool.kind === 'route'
    ? <Link className="sw-tool" to={tool.to}>{content}<ArrowUpRight size={16} aria-hidden="true" /></Link>
    : <button className="sw-tool" type="button" onClick={() => onAction(tool.action)}>{content}<ArrowRight size={16} aria-hidden="true" /></button>;
}

/** Same visual language and product source as the landing, backed by existing tenant APIs. */
export function LandingWorkspaceDashboard({ tenantLabel }: { tenantLabel: string | null }) {
  const { activeTenantId, loading: tenantLoading, entitlements, hasFeature } = useTenant();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const selectedProduct = parseDashboardProduct(params.get('product'));
  const [active, setActive] = useState(0);
  const current = PRODUCTS.find(product => product.key === selectedProduct) ?? PRODUCTS[active]!;
  const showPages = selectedProduct === 'pages';
  const showScan = selectedProduct === 'insights' || selectedProduct === 'governance';
  const showSiteData = showPages || showScan;
  const [wave, setWave] = useState(0);
  const [query, setQuery] = useState('');
  const [prompt, setPrompt] = useState('');
  const [domain, setDomain] = useState('');
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [busy, setBusy] = useState<'build' | 'scan' | null>(null);
  const [buildError, setBuildError] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const alive = useRef(true);
  const operation = useRef(false);
  const refreshPending = useRef(false);
  const refreshRevision = useRef(0);
  const builderRef = useRef<HTMLTextAreaElement>(null);
  const scanRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLElement>(null);
  const activeProductRef = useRef(selectedProduct);
  useEffect(() => { activeProductRef.current = selectedProduct; }, [selectedProduct]);
  const pendingFocus = useRef<'build' | 'scan' | null>(null);
  // Parent keys this component by tenant. On unmount, late requests must not
  // navigate or render results in the newly selected workspace.
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const canUseSites = Boolean(activeTenantId && !tenantLoading && entitlements && hasFeature('siteos.builder'));

  const refresh = useCallback(async () => {
    if (!activeTenantId || !canUseSites || !showSiteData || refreshPending.current) return;
    const revision = ++refreshRevision.current;
    refreshPending.current = true;
    setRefreshing(true);
    try {
      const [sites, scans] = await Promise.allSettled([listSites(activeTenantId), listScans(activeTenantId, 8)]);
      if (!alive.current || revision !== refreshRevision.current) return;
      setSnapshot({
        tenantId: activeTenantId, loadedAt: Date.now(),
        sites: sites.status === 'fulfilled' ? sites.value : null,
        scans: scans.status === 'fulfilled' ? scans.value : null,
      });
      setRefreshFailed(sites.status === 'rejected' || scans.status === 'rejected');
    } finally {
      refreshPending.current = false;
      if (alive.current && revision === refreshRevision.current) setRefreshing(false);
    }
  }, [activeTenantId, canUseSites, showSiteData]);

  useEffect(() => {
    void refresh();
    const onFocus = () => { if (document.visibilityState !== 'hidden') void refresh(); };
    window.addEventListener('focus', onFocus);
    return () => { window.removeEventListener('focus', onFocus); };
  }, [refresh]);

  const data = canUseSites && snapshot?.tenantId === activeTenantId ? snapshot : null;
  const openProduct = (product: DashboardProductId | null) => {
    setQuery('');
    setParams(previous => {
      const next = new URLSearchParams(previous);
      if (product === null) next.delete('product');
      else next.set('product', product);
      next.delete('view');
      return next;
    });
  };
  const focusAction = (action: 'build' | 'scan') => {
    const field = action === 'build' ? builderRef.current : scanRef.current;
    if (!field) {
      pendingFocus.current = action;
      openProduct(action === 'build' ? 'pages' : 'insights');
      return;
    }
    field.scrollIntoView?.({ block: 'center', behavior: 'auto' });
    field.focus();
  };
  useEffect(() => {
    const action = pendingFocus.current;
    const field = action === 'build' ? builderRef.current : action === 'scan' ? scanRef.current : null;
    if (!field) return;
    pendingFocus.current = null;
    field.scrollIntoView?.({ block: 'center', behavior: 'auto' });
    field.focus();
  }, [selectedProduct]);

  async function createSite(event: FormEvent) {
    event.preventDefault();
    if (!activeTenantId || !canUseSites || !prompt.trim() || operation.current) return;
    operation.current = true;
    setBusy('build'); setBuildError(null); setNotice('');
    try {
      const result = await buildSite({ tenant_id: activeTenantId, prompt: prompt.trim() });
      if (!alive.current) return;
      if (result.kind !== 'ok') { setBuildError(errorMessage(result)); return; }
      // A user who switched products should not be pulled into the editor.
      if (activeProductRef.current === 'pages') navigate('/builder/' + encodeURIComponent(result.data.slug));
    } catch { if (alive.current) setBuildError('Der Entwurf konnte nicht gespeichert werden. Bitte erneut versuchen.'); }
    finally { operation.current = false; if (alive.current) setBusy(null); }
  }

  async function scanWebsite(event: FormEvent) {
    event.preventDefault();
    if (!activeTenantId || !canUseSites || operation.current) return;
    const url = workspaceWebsiteUrl(domain);
    if (!url) { setScanError('Bitte eine Website-Adresse wie ihr-betrieb.de eingeben.'); return; }
    operation.current = true;
    setBusy('scan'); setScanError(null); setNotice('');
    try {
      const result = await runScan({ tenant_id: activeTenantId, url, trigger: 'manual' });
      if (!alive.current) return;
      if (result.kind !== 'ok') { setScanError(errorMessage(result)); return; }
      const row: ScanRow = {
        id: result.data.scan_id, url: result.data.url, scope: 'live', trigger: 'manual', status: 'completed',
        finding_count: result.data.findings.length, findings: result.data.findings,
        severity_max: null, observed_at: new Date().toISOString(),
      };
      ++refreshRevision.current;
      setRefreshing(false);
      // The response is a real result. Show it even when the subsequent list
      // refresh is unavailable; never replace it with fabricated findings.
      setSnapshot(previous => ({
        tenantId: activeTenantId, loadedAt: Date.now(), sites: previous?.tenantId === activeTenantId ? previous.sites : null,
        scans: [row, ...(previous?.tenantId === activeTenantId ? previous.scans ?? [] : []).filter(scan => scan.id !== row.id)].slice(0, 8),
      }));
      setNotice(`Prüfung abgeschlossen: ${row.finding_count} Befunde. Ergebnisse stehen unter „Ihre Website-Prüfungen“.`);
      resultsRef.current?.scrollIntoView?.({ block: 'start', behavior: 'auto' });
    } catch { if (alive.current) setScanError('Die Website-Prüfung ist fehlgeschlagen. Bitte erneut versuchen.'); }
    finally { operation.current = false; if (alive.current) setBusy(null); }
  }

  const tools = selectedProduct ? LANDING_WORKSPACE_TOOLS[selectedProduct] : [];
  const primaryTools = tools.filter(tool => tool.kind !== 'planned').slice(0, 2);
  const moreTools = tools.filter(tool => !primaryTools.includes(tool));
  const searchResults = query.trim() ? PRODUCTS.flatMap(product => LANDING_WORKSPACE_TOOLS[product.key as DashboardProductId]
    .filter(tool => (product.name + ' ' + tool.label + ' ' + tool.detail).toLocaleLowerCase('de-DE').includes(query.trim().toLocaleLowerCase('de-DE')))
    .map(tool => ({ product: product.name, tool }))) : [];

  return <div className="lv3 sync-workbench" data-testid="landing-workspace-dashboard">
    <nav className="sw-topbar" aria-label="Arbeitsbereich">
      <button className="lv3-btn" type="button" onClick={() => openProduct(null)}>Produktübersicht</button>
      {selectedProduct && <label className="sw-search"><span className="sw-sr-only">Produkt wechseln</span><select className="lv3-input" value={selectedProduct} onChange={event => openProduct(parseDashboardProduct(event.target.value))}>
        {PRODUCTS.map(product => <option key={product.key} value={product.key}>{product.name}</option>)}
      </select></label>}
      <Link to="/app/dashboard?view=calendar"><CalendarDays size={15} /> Kalender</Link>
      <Link to="/app/bots/inbox"><Inbox size={15} /> Posteingang</Link>
    </nav>

    {!selectedProduct && <><section className="sw-hero" id="workspace-home" aria-labelledby="sw-heading">
      <div className="sw-hero-copy">
        <p className="lv3-eyebrow">Hallo, ich bin SYNC – Ihr KI-Assistent.</p>
        <h1 className="lv3-h1" id="sw-heading"><span>Ihre Ideen.</span><span className="lv3-h1-2">Ihre Arbeitsfläche.</span></h1>
        <p className="lv3-lead">Websites gestalten, Anfragen bearbeiten und Abläufe verbinden. Hier arbeiten Sie mit Ihren SYNC-Produkten.</p>
        <div className="sw-tenant"><span className="sw-dot" aria-hidden="true" />{tenantLabel ?? (tenantLoading ? 'Arbeitsbereich wird geladen …' : 'Arbeitsbereich auswählen')}</div>
        <div className="lv3-actions"><button className="lv3-btn lv3-btn--solid" onClick={() => focusAction('scan')} type="button">Website prüfen <ArrowRight size={16} /></button><Link className="lv3-btn" to="/app/assistant">Mit SYNC arbeiten <ArrowUpRight size={16} /></Link></div>
      </div>
      <SyncHeroStage caption={current.stageCaption} statusLabel="SYNC · KI-Assistent" waveSignal={wave} />
    </section>

    <nav className="sw-daily" aria-label="Ihr Betrieb">
      {[
        ['Meine Websites', '/app/siteos'], ['Meine Bots', '/app/bots'], ['Termine', '/app/dashboard?view=calendar'],
        ['Bestellungen', '/app/dashboard?view=orders'], ['Mein Betrieb', '/app/betrieb'], ['Nutzung & Kosten', '/app/costs'],
      ].map(([label, to]) => <Link key={to} to={to}>{label}<ArrowUpRight size={14} /></Link>)}
    </nav>

    <section className="sw-section" id="workspace-products" aria-labelledby="sw-products-heading">
      <div className="sw-section-head"><div><p className="lv3-eyebrow">Neun SYNC-Produkte · Ihr Dashboard</p><h2 className="lv3-h2" id="sw-products-heading">Was möchten Sie tun?</h2></div><label className="sw-search"><Search size={16} aria-hidden="true" /><span className="sw-sr-only">Werkzeuge suchen</span><input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Werkzeug suchen …" /></label></div>
      {query.trim() ? <div className="sw-search-results"><p role="status">{searchResults.length} passende Werkzeuge</p><div className="sw-tools">{searchResults.map(({ product, tool }) => <div key={product + tool.label}><small>{product}</small><Tool tool={tool} onAction={focusAction} /></div>)}</div></div> : <ProductWheel active={active} onSelect={index => { setActive(index); setWave(value => value + 1); }} renderDetail={product => <>
        <span className="lv3-meta">{product.section}<span className="lv3-pill">{productStatus(product)?.label ?? 'Status nicht bestätigt'}</span></span>
        <h3 className="lv3-wheel-title">{product.name}</h3><p className="lv3-wheel-short">{product.short}</p>
        {productNote(product) && <p className="lv3-fine">{productNote(product)}</p>}
        <button className="lv3-btn lv3-btn--solid" type="button" onClick={() => openProduct(parseDashboardProduct(product.key))}>Arbeitsbereich öffnen <ArrowRight size={16} /></button>
      </>} />}
    </section></>}

    {selectedProduct && <section className="sw-section" aria-labelledby="sw-active-product">
      <p className="lv3-eyebrow">{productStatus(current)?.label ?? 'Status nicht bestätigt'}</p>
      <h1 className="lv3-h2" id="sw-active-product">{current.name}</h1>
      <p>{current.short}</p>
      <div className="sw-tools" data-testid="dashboard-product-tools">{primaryTools.map(tool => <Tool key={tool.label} tool={tool} onAction={focusAction} />)}</div>
      {moreTools.length > 0 && <details key={selectedProduct}><summary>Weitere Werkzeuge</summary>
        <div className="sw-tools">{moreTools.map(tool => <Tool key={tool.label} tool={tool} onAction={focusAction} />)}</div>
      </details>}
    </section>}

    {showPages && <section className="sw-section sw-create" aria-labelledby="sw-create-heading">
      <div><p className="lv3-eyebrow">Von Ihrer Idee zum Entwurf</p><h2 className="lv3-h2" id="sw-create-heading">Eine Beschreibung.<br />Ihr nächstes Projekt.</h2><p>Beschreiben Sie Ihren Betrieb, das Ziel und die gewünschten Inhalte. Ihr Website-Entwurf wird gespeichert und im Editor geöffnet.</p><Link className="sw-text-link" to="/build?kind=web_app">Eine App statt einer Website erstellen <ArrowRight size={16} /></Link></div>
      <form className="sw-project-form" onSubmit={createSite}>
        <label htmlFor="sw-project-prompt">Was möchten Sie erstellen?</label>
        <textarea id="sw-project-prompt" ref={builderRef} value={prompt} onChange={event => setPrompt(event.target.value)} rows={5} maxLength={8000} disabled={busy !== null} placeholder="Eine Website für meine Physiotherapiepraxis mit Leistungen, Team und Kontaktformular …" />
        <div className="sw-examples">{['Handwerksbetrieb', 'Arztpraxis', 'Kanzlei'].map(label => <button key={label} type="button" disabled={busy !== null} onClick={() => setPrompt(`Eine Website für ${label} mit Leistungen, Team, Öffnungszeiten und Kontaktformular.`)}>{label}</button>)}</div>
        {buildError && <p className="lv3-error" role="alert">{buildError}</p>}
        <button className="lv3-btn lv3-btn--solid" type="submit" disabled={!canUseSites || !prompt.trim() || busy !== null}>{busy === 'build' ? 'Entwurf wird gespeichert …' : 'Entwurf erstellen & öffnen'}<ArrowRight size={16} /></button>
        <p className="lv3-fine">Verbrauch richtet sich nach Ihrem Tarif. Der Entwurf wird nicht automatisch veröffentlicht.</p>
        {!canUseSites && <p className="lv3-fine">{tenantLoading ? 'Freischaltung wird geprüft …' : 'Arbeitsbereich und Builder-Freischaltung erforderlich.'} <Link to="/app/siteos">Zugang prüfen</Link></p>}
      </form>
    </section>}

    {showScan && <><section className="sw-section sw-scan" aria-labelledby="sw-scan-heading">
      <div><p className="lv3-eyebrow">Website-Check</p><h2 className="lv3-h2" id="sw-scan-heading">Wo steht<br />Ihre Website?</h2><p>Website prüfen und mit den tatsächlichen Befunden weiterarbeiten.</p></div>
      <form className="sw-scan-form" onSubmit={scanWebsite}><label htmlFor="sw-domain">Ihre Website</label><input ref={scanRef} className="lv3-input" id="sw-domain" value={domain} onChange={event => setDomain(event.target.value)} placeholder="ihr-betrieb.de" disabled={busy !== null} required maxLength={2048} autoComplete="url" />
        <button className="lv3-btn lv3-btn--solid" type="submit" disabled={!canUseSites || busy !== null}>{busy === 'scan' ? 'Website wird geprüft …' : 'Website jetzt prüfen'}<ArrowRight size={16} /></button>
        {scanError && <p className="lv3-error" role="alert">{scanError}</p>}
        {!canUseSites && <p className="lv3-fine">{tenantLoading ? 'Freischaltung wird geprüft …' : 'Für diese gespeicherte Prüfung ist die Builder-Freischaltung erforderlich.'} <Link to="/audit">Zum öffentlichen Website-Check</Link></p>}
        <p className="lv3-fine">Die Prüfung erzeugt Befunde und ändert Ihre Website nicht.</p>
      </form>
    </section>

    {notice && <p className="sw-notice" role="status"><Check size={18} aria-hidden="true" />{notice}</p>}
    <section className="sw-section" ref={resultsRef} aria-labelledby="sw-results-heading">
      {refreshFailed && <p role="alert" className="sw-notice">Projekte oder Prüfungen konnten nicht vollständig geladen werden.</p>}
      <p className="lv3-eyebrow">Ergebnisse Ihres Website-Checks</p><h2 className="lv3-h2" id="sw-results-heading">Ihre Website-Prüfungen.</h2>
      {!canUseSites ? <p>Gespeicherte Prüfungen werden nach Auswahl eines Arbeitsbereichs mit Builder-Zugang geladen.</p>
        : !data ? <p>Prüfungen werden geladen …</p> : data.scans === null ? <p>Prüfungen konnten nicht geladen werden. Bitte erneut aktualisieren.</p>
        : !data.scans.length ? <p>Noch keine gespeicherten Prüfungen. Starten Sie oben den Website-Check.</p>
        : <div className="sw-results">{data.scans.map(scan => <details className="sw-result" key={scan.id}><summary><span><strong>{scan.url ?? 'Projektprüfung'}</strong><small>{new Date(scan.observed_at).toLocaleString('de-DE', { timeZone: 'Europe/Berlin' })} · {scan.status}</small></span><span>{scan.finding_count} Befunde</span></summary><div>{scan.findings?.length ? <ul>{scan.findings.map((finding, index) => <li key={index}><strong>{finding.title}</strong><small>{finding.code} · {finding.severity}</small><p>{finding.remediation}</p></li>)}</ul> : <p>In diesem Ergebnis sind keine einzelnen Befunde hinterlegt. Das ist keine Garantie für Fehlerfreiheit oder Rechtskonformität.</p>}</div></details>)}</div>}
    </section>

    </>}

    {showPages && <section className="sw-section" id="workspace-projects" aria-labelledby="sw-projects-heading">
      <div className="sw-section-head"><div><p className="lv3-eyebrow">Gespeichert in Ihrem Arbeitsbereich</p><h2 className="lv3-h2" id="sw-projects-heading">Ihre Projekte.</h2></div><button type="button" className="lv3-btn" onClick={() => void refresh()} disabled={!canUseSites || refreshing}><RefreshCw size={15} />{refreshing ? 'Wird geladen …' : 'Aktualisieren'}</button></div>
      {refreshFailed && <p role="alert" className="sw-notice">Projekte oder Prüfungen konnten nicht vollständig geladen werden. Fehlende Daten werden nicht als leere Ergebnisse gewertet.</p>}
      {!canUseSites ? <p>Wählen Sie einen Arbeitsbereich mit Builder-Zugang, um Ihre gespeicherten Websites zu laden. <Link to="/app/siteos">Builder-Zugang prüfen</Link></p>
        : !data ? <p role="status">Projekte werden geladen …</p> : data.sites === null ? <p>Website-Projekte konnten nicht geladen werden. Bitte erneut aktualisieren.</p>
        : !data.sites.length ? <div className="sw-empty"><FolderOpen size={24} aria-hidden="true" /><strong>Platz für Ihre erste Website.</strong><p>Erstellen Sie oben einen Entwurf oder öffnen Sie ein vorhandenes Modul.</p><button className="lv3-btn" type="button" onClick={() => focusAction('build')}>Website entwerfen <ArrowRight size={16} /></button></div>
        : <div className="sw-projects">{data.sites.map(site => <Link className="sw-project" to={'/builder/' + encodeURIComponent(site.slug)} key={site.slug}><FolderOpen size={20} /><strong>{site.name || site.slug}</strong><span>Version {site.version} · {{ draft: 'Entwurf', approved: 'Freigegeben', deployed: 'Veröffentlicht', archived: 'Archiviert' }[site.status] ?? site.status}</span><span>Im Editor öffnen <ArrowUpRight size={14} /></span></Link>)}</div>}
      {data && <p className="lv3-fine">Geladen: {new Date(data.loadedAt).toLocaleString('de-DE', { timeZone: 'Europe/Berlin' })}</p>}
    </section>}

    <footer className="sw-governance"><ShieldCheck size={23} aria-hidden="true" /><div><strong>Die Kontrollschicht läuft mit.</strong><p>Berechtigungen, Freigaben und Nachweise bleiben in Ihren bestehenden Arbeitsbereichen.</p></div><Link className="lv3-btn" to="/app/compliance">Governance OS öffnen <ArrowUpRight size={16} /></Link><Link to="/app/incidents">Vorfälle</Link><Link to="/app/connectors">Verbindungen</Link></footer>
  </div>;
}
