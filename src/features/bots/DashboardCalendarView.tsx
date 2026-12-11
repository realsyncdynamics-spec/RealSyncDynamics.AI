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
  useEffect(() => {
    let cancelled = false;
    let pending = false;
    async function refresh() {
      if (cancelled || pending) return;
      pending = true;
      setLoading(true);
      try {
        const next = await loadBotOperations(tenantId);
        if (!cancelled) {
          setSnapshot(next);
          setNow(Date.now());
          setFailed(next.appointments === null);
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
  const rows = data?.appointments ?? null;
  const days = rows === null ? [] : buildCalendarAgenda(rows, now, ZONE);
  const noTime = rows?.filter(row => row.status === 'requested' && row.requested_at === null).length ?? 0;
  return <section className="sync-workspace sync-bots" aria-label="Kalender" data-testid="dashboard-calendar">
    <header className="sync-page-head">
      <div><small className="sync-eyebrow">IHR DIGITALER BETRIEB</small><h1>Kalender</h1><p>Gespeicherte Bot-Termine ab jetzt, für sieben Kalendertage.</p></div>
      <div className="sync-actions">
        <Link className="sync-button" to="/app/dashboard">Zur Übersicht</Link>
        <button className="sync-button" type="button" disabled={loading} onClick={() => setRevision(value => value + 1)}>Aktualisieren</button>
        <Link className="sync-button sync-button--primary" to="/app/bots/inbox?tab=appointments">Termine bearbeiten</Link>
      </div>
    </header>
    <p className="sync-notice">Terminagenda aus vorhandenen Bot-Daten. Keine Verfügbarkeitsprüfung oder externe Kalendersynchronisation. Leere Tage sind kein Nachweis freier Kapazität. Zeitzone: Europe/Berlin.</p>
    {loading && <p role="status">Termine werden geladen …</p>}
    {failed && <p role="alert" className="sync-notice">Termindaten konnten nicht vollständig geladen werden. {rows !== null ? 'Letzte Momentaufnahme, möglicherweise veraltet.' : 'Keine verlässliche Anzeige verfügbar.'}</p>}
    {data?.truncated.includes('appointments') && <p className="sync-notice">Begrenzte Momentaufnahme; weitere Einträge im Posteingang prüfen.</p>}
    {data && rows !== null && <p className="sync-snapshot">Geladen: {new Date(data.loadedAt).toLocaleString('de-DE', { timeZone: ZONE })}</p>}
    {days.map(day => <section key={day.date} className="sync-panel" aria-label={dayFormat.format(new Date(day.date + 'T12:00:00Z'))}>
      <h2>{dayFormat.format(new Date(day.date + 'T12:00:00Z'))}</h2>
      {day.appointments.length === 0 ? <p>Keine Termine im geladenen Ausschnitt.</p> : <ul>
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
