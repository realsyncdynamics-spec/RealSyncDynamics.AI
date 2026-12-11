import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { loadBotOperations } from './operationsApi';
import type { OperationsSnapshot } from './operationsModel';
import { buildCalendarAgenda } from './calendarAgenda';
import type { BotAppointment } from './types';
import '../../styles/bot-operations.css';

const STATUS: Record<BotAppointment['status'], string> = {
  requested: 'Terminanfrage', confirmed: 'Intern bestätigt', cancelled: 'Abgesagt',
};
const ZONE = 'Europe/Berlin';
const timeFormat = new Intl.DateTimeFormat('de-DE', { timeZone: ZONE, hour: '2-digit', minute: '2-digit' });
const dayFormat = new Intl.DateTimeFormat('de-DE', { timeZone: 'UTC', weekday: 'long', day: '2-digit', month: '2-digit' });

/** Existing bot data, not a second booking engine. Mount keyed by tenant. */
export function DashboardCalendarView({ tenantId }: { tenantId: string }) {
  const [snapshot, setSnapshot] = useState<OperationsSnapshot | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [now, setNow] = useState(Date.now);
  const [dayCount, setDayCount] = useState<1 | 7 | 30>(7);
  const [statusFilter, setStatusFilter] = useState<'all' | BotAppointment['status']>('all');
  useEffect(() => {
    let cancelled = false;
    let pending = false;
    async function refresh() {
      if (cancelled || pending) return;
      pending = true;
      setLoading(true);
      setNow(Date.now());
      try {
        const next = await loadBotOperations(tenantId);
        if (!cancelled) {
          setNow(Date.now());
          setFailed(next.appointments === null);
          // Keep the last complete agenda and its original timestamp on a
          // partial source failure, just as on a rejected refresh.
          if (next.appointments !== null) setSnapshot(next);
        }
      } catch {
        if (!cancelled) setFailed(true);
      } finally {
        pending = false;
        if (!cancelled) setLoading(false);
      }
    }
    const visibleRefresh = () => { if (document.visibilityState !== 'hidden') void refresh(); };
    void refresh();
    const timer = window.setInterval(visibleRefresh, 60_000);
    window.addEventListener('focus', visibleRefresh);
    document.addEventListener('visibilitychange', visibleRefresh);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', visibleRefresh);
      document.removeEventListener('visibilitychange', visibleRefresh);
    };
  }, [tenantId, revision]);
  const data = snapshot?.tenantId === tenantId ? snapshot : null;
  const rows = data?.appointments?.filter(row => row.tenant_id === tenantId) ?? null;
  const filtered = rows?.filter(row => statusFilter === 'all' || row.status === statusFilter) ?? null;
  const days = filtered === null ? [] : buildCalendarAgenda(filtered, now, ZONE, dayCount);
  const noTime = rows?.filter(row => row.status === 'requested' && row.requested_at === null).length ?? 0;
  return <section className="sync-workspace sync-bots" aria-label="Kalender" data-testid="dashboard-calendar">
    <header className="sync-page-head">
      <div><small className="sync-eyebrow">IHR DIGITALER BETRIEB</small><h1>Kalender</h1><p>Gespeicherte Bot-Termine ab jetzt, für den gewählten Zeitraum.</p></div>
      <div className="sync-actions">
        <Link className="sync-button" to="/app/dashboard">Zur Übersicht</Link>
        <button className="sync-button" type="button" disabled={loading} onClick={() => setRevision(value => value + 1)}>Aktualisieren</button>
        <Link className="sync-button sync-button--primary" to="/app/bots/inbox?tab=appointments">Termine bearbeiten</Link>
      </div>
    </header>
    <p className="sync-notice">Terminagenda aus vorhandenen Bot-Daten. Keine Verfügbarkeitsprüfung oder externe Kalendersynchronisation. Leere Tage sind kein Nachweis freier Kapazität. Zeitzone: Europe/Berlin.</p>
    <nav className="sync-view-tabs" aria-label="Zeitraum">
      {([1, 7, 30] as const).map(count => <button key={count} type="button" aria-pressed={dayCount === count} onClick={() => setDayCount(count)}>{count === 1 ? 'Heute' : count === 7 ? '7 Tage' : '30 Tage'}</button>)}
    </nav>
    <label htmlFor="calendar-status-filter">Terminstatus</label>
    <select id="calendar-status-filter" className="sync-input" value={statusFilter} onChange={event => {
      const next = event.target.value;
      if (next === 'all' || next === 'requested' || next === 'confirmed' || next === 'cancelled') setStatusFilter(next);
    }}>
      <option value="all">Alle Status</option>
      <option value="requested">Terminanfragen</option>
      <option value="confirmed">Intern bestätigt</option>
      <option value="cancelled">Abgesagt</option>
    </select>
    {loading && <p role="status">Termine werden geladen …</p>}
    {failed && <p role="alert" className="sync-notice">Termindaten konnten nicht vollständig geladen werden. {rows !== null ? 'Letzte Momentaufnahme, möglicherweise veraltet.' : 'Keine verlässliche Anzeige verfügbar.'}</p>}
    {data?.truncated.includes('appointments') && <p className="sync-notice">Begrenzte Momentaufnahme; weitere Einträge im Posteingang prüfen.</p>}
    {data && rows !== null && <p className="sync-snapshot">Geladen: {new Date(data.loadedAt).toLocaleString('de-DE', { timeZone: ZONE })}</p>}
    {days.map(day => <section key={day.date} className="sync-panel" aria-label={dayFormat.format(new Date(day.date + 'T12:00:00Z'))}>
      <h2>{dayFormat.format(new Date(day.date + 'T12:00:00Z'))}</h2>
      {day.appointments.length === 0 ? <p>Keine passenden Termine im geladenen Ausschnitt.</p> : <ul>
        {day.appointments.map(item => <li className="sync-action-row" key={item.id}>
          <div><strong>{timeFormat.format(new Date(item.requested_at!))} Uhr · {item.service || 'Leistung offen'}</strong>
          <p>{data?.bots?.find(bot => bot.id === item.bot_id)?.name ?? 'Bot-Zuordnung offen'}</p></div>
          <span className="sync-status">{STATUS[item.status] ?? 'Status ungeklärt'}</span>
        </li>)}
      </ul>}
    </section>)}
    {noTime > 0 && <p>Weitere Anfragen ohne Terminzeit: {noTime}. <Link to="/app/bots/inbox?tab=appointments">Im Posteingang prüfen</Link></p>}
  </section>;
}
