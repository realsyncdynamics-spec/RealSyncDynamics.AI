import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTenant } from '../../core/access/TenantProvider';
import { getSupabase } from '../../lib/supabase';
import { loadErpOverview } from './overviewApi';
import { OVERVIEW_SOURCES, visibleOverview, type Overview } from './overviewModel';
import './erp-overview.css';

type LoadStatus = 'idle' | 'loading' | 'ready' | 'error';

/** Intentionally unmounted: enable only via the approved workspace route and canonical feature access. */
export function ErpOverview() {
  const { activeTenantId, tenants, loading: tenantLoading, error: tenantError } = useTenant();
  const tenantValid = Boolean(activeTenantId && tenants.some(t => t.tenantId === activeTenantId));
  const [userId, setUserId] = useState<string | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [status, setStatus] = useState<LoadStatus>('idle');
  const [refresh, setRefresh] = useState(0);
  const authGeneration = useRef(0);

  useEffect(() => {
    let alive = true;
    const generation = authGeneration.current;
    let subscription: { unsubscribe: () => void } | undefined;
    try {
      const sb = getSupabase();
      const { data } = sb.auth.onAuthStateChange((_event, session) => {
        if (!alive) return;
        authGeneration.current += 1;
        setUserId(session?.user.id ?? null);
        setOverview(null);
        setRefresh(n => n + 1);
      });
      subscription = data.subscription;
      void sb.auth.getUser().then(({ data, error }) => {
        if (alive && generation === authGeneration.current) setUserId(error ? null : data.user?.id ?? null);
      }).catch(() => {
        if (alive && generation === authGeneration.current) setUserId(null);
      });
    } catch { setUserId(null); }
    return () => { alive = false; subscription?.unsubscribe(); };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const generation = authGeneration.current;
    setOverview(null);
    setStatus('idle');
    if (!activeTenantId || !userId || !tenantValid || tenantLoading || tenantError) return;
    setStatus('loading');
    void loadErpOverview(activeTenantId).then(result => {
      if (cancelled || generation !== authGeneration.current) return;
      if (result.userId !== userId || result.tenantId !== activeTenantId) {
        setStatus('error');
        return;
      }
      setOverview(result);
      setStatus('ready');
    }).catch(() => {
      if (!cancelled && generation === authGeneration.current) { setOverview(null); setStatus('error'); }
    });
    return () => { cancelled = true; };
  }, [activeTenantId, userId, tenantValid, tenantLoading, tenantError, refresh]);

  const visible = tenantValid && !tenantLoading && !tenantError ? visibleOverview(overview, activeTenantId, userId) : null;
  if (!tenantValid || tenantLoading || tenantError || !userId) {
    return <section className="erp-overview"><h2>Agentur-ERP</h2><p role="status">Mandantenkontext wird geprüft oder ist nicht verfügbar.</p></section>;
  }
  return (
    <section className="erp-overview" aria-label="Agentur-ERP Übersicht">
      <header className="erp-overview__header">
        <div><h2>Agentur-ERP</h2><p>Vorhandene Geschäftsdaten</p></div>
        <button type="button" onClick={() => setRefresh(n => n + 1)} disabled={status === 'loading'}>Aktualisieren</button>
      </header>
      {status === 'error' && <p role="alert">Datenzugriff nicht bestätigt. Bitte erneut anmelden oder aktualisieren.</p>}
      {status === 'loading' && <p role="status">Quellen werden geladen …</p>}
      {visible && <>
        <div className="erp-overview__grid">
          {OVERVIEW_SOURCES.map(source => {
            const metric = visible.metrics.find(m => m.key === source.key);
            return <article className="erp-overview__card" key={source.key}>
              <h3>{source.title}</h3>
              <div className="erp-overview__value">{metric?.state === 'available' ? metric.value?.toLocaleString('de-DE') : '—'}</div>
              <p>{metric?.state === 'available' ? source.description : 'Quelle nicht verfügbar'}</p>
              {source.href && <Link to={source.href}>Öffnen</Link>}
            </article>;
          })}
        </div>
        <p className="erp-overview__time">Stand: {new Date(visible.observedAt).toLocaleString('de-DE')}</p>
      </>}
      <aside className="erp-overview__notice">
        <h3>ERP-Kern in Vorbereitung</h3>
        <p>Kundenstamm, Projekte, Teamkapazität, Zeitbuchungen und Rechnungsentwürfe sind noch nicht freigeschaltet.</p>
      </aside>
    </section>
  );
}
