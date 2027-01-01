import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bot as BotIcon, Plus, Inbox, CalendarClock, RefreshCw, ArrowUpRight, PanelRight, Facebook } from 'lucide-react';
import { AuthGate } from '../kodee/connections/AuthGate';
import { useTenant } from '../../core/access/TenantProvider';
import { useWorkspaceTools } from '../../components/governance-os/WorkspaceToolsContext';
import { WorkspaceSidePanel } from '../../components/governance-os/WorkspaceSidePanel';
import { createBot } from './api';
import { loadBotOperations } from './operationsApi';
import { botWork, cancellationCandidates, facebookDraft, upcomingAppointments, type OperationsSnapshot, type OperationsSource } from './operationsModel';
import type { Bot, BotAppointment, BotChannel } from './types';
import '../../styles/bot-operations.css';

const CHANNEL_LABEL: Record<BotChannel, string> = { chat: 'Website-Chat', voice: 'Telefonie', telegram: 'Telegram', whatsapp: 'WhatsApp' };
const SOURCE_LABEL: Record<OperationsSource, string> = { bots: 'Bots', conversations: 'Gespräche', appointments: 'Termine', orders: 'Bestellungen' };
const formatTime = (value: string | null) => value && Number.isFinite(Date.parse(value))
  ? new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(value))
  : 'Zeitpunkt offen';

/** /app/bots — tenant scoped operational snapshot, never fabricated runtime telemetry. */
export function BotsView() { return <AuthGate>{() => <BotsInner />}</AuthGate>; }
function BotsInner() {
  const { activeTenantId, hasFeature } = useTenant();
  return activeTenantId ? <BotsWorkspace key={activeTenantId} tenantId={activeTenantId} enabled={hasFeature('bots.enabled')} />
    : <div className="sync-workspace"><h1>Meine Bots</h1><p>Wählen Sie einen Arbeitsbereich aus.</p></div>;
}

function BotsWorkspace({ tenantId, enabled }: { tenantId: string; enabled: boolean }) {
  const openTools = useWorkspaceTools();
  const [snapshot, setSnapshot] = useState<OperationsSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [now, setNow] = useState(Date.now);
  const [view, setView] = useState<'overview' | 'appointments' | 'actions'>('overview');
  const [panel, setPanel] = useState<'tools' | 'create' | Bot | BotAppointment | null>(null);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let pending = false;
    const refresh = async () => {
      if (cancelled || pending) return;
      pending = true;
      setLoading(true); setNow(Date.now());
      try {
        const next = await loadBotOperations(tenantId);
        if (!cancelled) { setSnapshot(next); setLoadError(false); setNow(Date.now()); }
      } catch { if (!cancelled) setLoadError(true); }
      finally { pending = false; if (!cancelled) setLoading(false); }
    };
    const refreshVisible = () => { if (document.visibilityState !== 'hidden') void refresh(); };
    void refresh();
    const timer = window.setInterval(refreshVisible, 60_000);
    document.addEventListener('visibilitychange', refreshVisible);
    window.addEventListener('focus', refreshVisible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshVisible);
      window.removeEventListener('focus', refreshVisible);
    };
  }, [tenantId, revision]);

  const data = snapshot?.tenantId === tenantId ? snapshot : null;
  const upcoming = upcomingAppointments(data?.appointments ?? [], now);
  const cancelled = cancellationCandidates(data?.appointments ?? [], now);
  const requests = data?.appointments?.filter((item) => item.status === 'requested') ?? null;
  const newOrders = data?.orders?.filter((item) => item.status === 'new') ?? null;
  const botName = (id: string) => data?.bots?.find((bot) => bot.id === id)?.name ?? 'Bot-Zuordnung offen';
  // Resolve open details from the latest snapshot; a captured object can be outdated after refresh.
  const selectedBot = panel && typeof panel === 'object' && 'channel' in panel ? data?.bots?.find((bot) => bot.id === panel.id) : null;
  const selectedAppointment = panel && typeof panel === 'object' && 'requested_at' in panel ? data?.appointments?.find((item) => item.id === panel.id) : null;
  const selectedEligible = !loadError && !!selectedAppointment && cancelled.some((item) => item.id === selectedAppointment.id);

  async function handleCreate() {
    if (!newName.trim() || creating) return;
    setCreating(true); setCreateError(false);
    try {
      await createBot({ tenant_id: tenantId, name: newName.trim() });
      setNewName(''); setPanel(null); setRevision((value) => value + 1);
    } catch { setCreateError(true); } finally { setCreating(false); }
  }

  return <div className="sync-workspace sync-bots">
    <header className="sync-page-head"><div><small className="sync-eyebrow">IHR DIGITALER BETRIEB</small><h1>Meine Bots</h1><p>Bots, Aufgaben und Termine im Blick.</p></div>
      <div className="sync-actions"><button className="sync-button" type="button" disabled={loading} onClick={() => setRevision((value) => value + 1)}><RefreshCw size={15} /> Aktualisieren</button>
        <button className="sync-button" type="button" onClick={() => openTools ? openTools() : setPanel('tools')}><PanelRight size={16} /> Tools & Optionen</button>
        <button className="sync-button sync-button--primary" type="button" onClick={() => setPanel('create')}><Plus size={16} /> Neuer Bot</button></div>
    </header>
    {!enabled && <div className="sync-notice">Bots sind in Ihrem Plan nicht freigeschaltet. Bestehende Bots und Einrichtung bleiben sichtbar. <Link to="/app/billing">Freischaltung prüfen →</Link></div>}
    <div className="sync-snapshot"><span>Momentaufnahme{data ? ` · ${formatTime(data.loadedAt)} Uhr` : ''} · Zeitzone Berlin · Automatisch jede Minute</span><span>{loading && data ? 'Daten werden aktualisiert …' : 'Kein Live-Signal für laufende Gespräche'}</span></div>
    {loadError && <p role="alert" className="sync-notice">{data ? 'Aktualisierung fehlgeschlagen. Angezeigt wird die letzte geladene Momentaufnahme. Bitte erneut aktualisieren.' : 'Betriebsdaten konnten nicht geladen werden. Bitte erneut aktualisieren.'}</p>}
    {!!data?.errors.length && <p role="alert" className="sync-notice">Nicht verfügbar: {data.errors.map((source) => SOURCE_LABEL[source]).join(', ')}. Diese Werte bleiben offen. Bitte erneut aktualisieren.</p>}
    {!!data?.truncated.length && <p className="sync-notice">Begrenzter Ausschnitt: {data.truncated.map((source) => SOURCE_LABEL[source]).join(', ')}. Zähler beziehen sich auf die geladenen Einträge; im Posteingang weitere Vorgänge prüfen.</p>}
    {loading && !data ? <p role="status">Betriebsübersicht wird geladen …</p> : data && <>
      <div className="sync-metrics" aria-label="Betrieb im Überblick">
        <Metric label="Bots eingerichtet" value={data.bots?.length ?? null} hint="Konfiguration · kein Laufzeitnachweis" />
        <Metric label="Offene Gespräche" value={data.conversations?.length ?? null} hint="Bearbeitungsstand im Posteingang" />
        <Metric label="Termine in 7 Tagen" value={data.appointments === null ? null : upcoming.filter((item) => item.status === 'confirmed').length} hint="Intern bestätigt · Kalenderabgleich offen" />
        <Metric label="Absagen prüfen" value={data.appointments === null ? null : cancelled.length} hint="Nächste 7 Tage · Verfügbarkeit prüfen" />
      </div>
      <nav className="sync-view-tabs" aria-label="Bot-Ansichten">
        {([{ id: 'overview', label: 'Übersicht' }, { id: 'appointments', label: 'Termine' }, { id: 'actions', label: 'Handlungsbedarf' }] as const).map((item) => <button type="button" key={item.id} aria-pressed={view === item.id} onClick={() => setView(item.id)}>{item.label}</button>)}
      </nav>
      {view === 'overview' && <>
        <section className="sync-panel"><div className="sync-section-head"><h2>Bots & Aufgaben</h2><small className="sync-eyebrow">KANAL · AUFGABE · ZUSTÄNDIGKEIT · STAND</small></div>
          {data.bots === null ? <p>Bot-Liste nicht verfügbar.</p> : !data.bots.length ? <p>Noch keine Bots angelegt. Über „Neuer Bot“ richten Sie Ihren ersten Assistenten ein.</p> : <div className="sync-bot-list"><div className="sync-bot-columns" aria-hidden="true"><span>Bot / Kanal</span><span>Aufgaben & Vorgänge</span><span>Zuständig</span><span>Stand</span><span /></div>{data.bots.map((bot) => {
            const work = botWork(bot, data);
            return <button type="button" key={bot.id} className="sync-bot-row" onClick={() => setPanel(bot)} aria-label={`${bot.name} – Details öffnen`}>
              <div className="sync-bot-identity"><span className="sync-bot-icon"><BotIcon size={20} /></span><div><strong>{bot.name}</strong><small>{CHANNEL_LABEL[bot.channel]}</small></div></div>
              <div><strong>{bot.description || [bot.capabilities?.appointments && 'Terminanfragen', bot.capabilities?.orders && 'Bestellungen'].filter(Boolean).join(' · ') || 'Kundenanfragen'}</strong><small>{work.conversations ?? '—'} Gespräche offen · {work.requests ?? '—'} Terminanfragen · {work.orders ?? '—'} Bestellungen</small></div>
              <div><strong>{bot.name}</strong><small>Teamzuweisung offen</small></div>
              <div><span className={`sync-status ${bot.enabled ? 'sync-status--on' : ''}`}>{bot.enabled ? 'Eingeschaltet' : 'Pausiert'}</span><small>Kein Live-Signal</small></div>
              <ArrowUpRight size={16} aria-hidden="true" />
            </button>;
          })}</div>}
        </section>
        <div className="sync-operations-columns"><section className="sync-panel"><div className="sync-section-head"><h2>Nächste Termine</h2><button className="sync-button" type="button" onClick={() => setView('appointments')}>Alle Termine</button></div>
          <AppointmentList items={upcoming.filter((item) => item.status !== 'cancelled').slice(0, 3)} available={data.appointments !== null} botName={botName} onSelect={setPanel} />
        </section><section className="sync-panel"><div className="sync-section-head"><h2>Handlungsbedarf</h2></div>
          {cancelled[0] ? <><span className="sync-status sync-status--warning">Absage · {formatTime(cancelled[0].requested_at)}</span><p>Nachbesetzung prüfen. Nach dem Kalenderabgleich kann eine Facebook-Aktion helfen.</p><button className="sync-button sync-button--primary" type="button" onClick={() => setPanel(cancelled[0]!)}><Facebook size={15} /> Facebook-Aktion vorbereiten</button></>
            : (requests?.length || newOrders?.length) ? <><p>{requests?.length ?? '—'} Terminanfragen und {newOrders?.length ?? '—'} neue Bestellungen warten auf Prüfung.</p><Link className="sync-button" to="/app/bots/inbox">Posteingang öffnen</Link></>
              : <p>{data.errors.length || data.truncated.length ? 'Für eine vollständige Einschätzung fehlen Daten.' : 'In den geladenen Vorgängen ist keine offene Entscheidung erkennbar.'}</p>}
        </section></div>
      </>}
      {view === 'appointments' && <section className="sync-panel"><div className="sync-section-head"><h2>Die nächsten 7 Tage</h2><Link className="sync-button" to="/app/bots/inbox?tab=appointments"><CalendarClock size={15} /> Termine bearbeiten</Link></div>
        <p>Terminwünsche und interne Bestätigungen aus dem Bot-Posteingang. Die tatsächliche Kalenderbelegung bitte vor einer Zusage prüfen.</p>
        <AppointmentList items={upcoming} available={data.appointments !== null} botName={botName} onSelect={setPanel} />
        {!!requests?.filter((item) => !item.requested_at).length && <p>Weitere Anfragen ohne Terminzeit liegen im <Link to="/app/bots/inbox?tab=appointments">Posteingang</Link>.</p>}
      </section>}
      {view === 'actions' && <section className="sync-panel"><div className="sync-section-head"><h2>Prüfen & nachfassen</h2></div>
        {data.appointments === null ? <p>Absagen konnten nicht geprüft werden.</p> : cancelled.length ? cancelled.map((item) => <div className="sync-action-row" key={item.id}><div><strong>Absage · {formatTime(item.requested_at)}</strong><p>{botName(item.bot_id)} · Freien Termin im Kalender prüfen</p></div><button type="button" className="sync-button" onClick={() => setPanel(item)}><Facebook size={15} /> Facebook-Entwurf</button></div>) : <p>Keine Kandidaten für eine Nachbesetzung in den nächsten 7 Tagen erkannt.</p>}
        <div className="sync-action-row"><p>Terminanfragen: {requests?.length ?? 'unbekannt'} · Neue Bestellungen: {newOrders?.length ?? 'unbekannt'}</p><Link className="sync-button" to="/app/bots/inbox"><Inbox size={15} /> Prüfen</Link></div>
      </section>}
    </>}
    <WorkspaceSidePanel open={panel !== null} onClose={() => setPanel(null)} title={panel === 'create' ? 'Bot anlegen' : panel && typeof panel === 'object' && 'channel' in panel ? panel.name : panel && typeof panel === 'object' ? 'Termin & Nachbesetzung' : 'Bot-Tools & Optionen'}>
      {panel === 'tools' && <div className="sync-tool-list"><Link to="/app/mitarbeiter">Digitale Mitarbeiter (Kanäle, Stimme & Avatar)</Link><Link to="/app/bots/inbox">Gespräche & Bestellungen</Link><Link to="/app/bots/inbox?tab=appointments">Termine bearbeiten</Link><Link to="/app/bots/whatsapp">WhatsApp-Kanäle</Link><Link to="/app/voice">Voice-Übersicht</Link><Link to="/app/scheduler">Social-Planung</Link><Link to="/app/billing">Plan & Freischaltung</Link></div>}
      {panel === 'create' && <form onSubmit={(event) => { event.preventDefault(); void handleCreate(); }}><p>Persona, Begrüßung und Fähigkeiten konfigurieren Sie anschließend im Bot-Editor.</p><label htmlFor="new-bot-name">Name</label><input id="new-bot-name" className="sync-input" value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="Empfangs-Assistent" />
        {createError && <p role="alert">Der Bot konnte nicht angelegt werden. Bitte erneut versuchen.</p>}
        <button type="submit" className="sync-button sync-button--primary" disabled={creating || !newName.trim()}>{creating ? 'Wird angelegt …' : 'Bot anlegen'}</button></form>}
      {selectedBot && data && <BotDetails bot={selectedBot} data={data} />}
      {selectedAppointment && <AppointmentDetails key={`${selectedAppointment.id}:${selectedAppointment.bot_id}:${selectedAppointment.status}:${selectedAppointment.requested_at}:${selectedEligible}`} appointment={selectedAppointment} botLabel={botName(selectedAppointment.bot_id)} eligible={selectedEligible} />}
      {panel && typeof panel === 'object' && !selectedBot && !selectedAppointment && <p role="status">Die Details sind in der aktuellen Momentaufnahme nicht verfügbar. Bitte erneut aktualisieren.</p>}
    </WorkspaceSidePanel>
  </div>;
}

function Metric({ label, value, hint }: { label: string; value: number | null; hint: string }) {
  return <div><small>{label}</small><strong>{value ?? '—'}</strong><span>{hint}</span></div>;
}
function AppointmentList({ items, available, botName, onSelect }: { items: BotAppointment[]; available: boolean; botName: (id: string) => string; onSelect: (item: BotAppointment) => void }) {
  return !available ? <p>Termindaten nicht verfügbar.</p> : !items.length ? <p>Keine Termine im geladenen Zeitraum.</p> : <div>{items.map((item) => <button className="sync-appointment-row" type="button" key={item.id} onClick={() => onSelect(item)}>
    <span><strong>{formatTime(item.requested_at)}</strong><small>{item.service || 'Termin'} · {botName(item.bot_id)}</small></span><span className={`sync-status ${item.status === 'cancelled' ? 'sync-status--warning' : ''}`}>{{ requested: 'Angefragt', confirmed: 'Intern bestätigt', cancelled: 'Abgesagt' }[item.status]}</span>
  </button>)}</div>;
}
function BotDetails({ bot, data }: { bot: Bot; data: OperationsSnapshot }) {
  const work = botWork(bot, data);
  return <><p>{bot.description || 'Kundenanfragen bearbeiten'}</p><dl className="sync-definition"><dt>Kanal</dt><dd>{CHANNEL_LABEL[bot.channel]}</dd><dt>Zuständig</dt><dd>{bot.name} · Teamzuweisung nicht erfasst</dd><dt>Konfiguration</dt><dd>{bot.enabled ? 'Eingeschaltet' : 'Pausiert'}</dd><dt>Laufzeit</dt><dd>Kein Live-Signal verfügbar</dd><dt>Offene Gespräche</dt><dd>{work.conversations ?? 'Unbekannt'}</dd><dt>Letzte Nachricht in offenen Gesprächen</dt><dd>{work.lastActivity ? formatTime(work.lastActivity) : 'Nicht verfügbar'}</dd></dl>
    <div className="sync-tool-list"><Link to={`/app/bots/${bot.id}`}>Bot konfigurieren</Link><Link to="/app/mitarbeiter">Als digitalen Mitarbeiter verwalten</Link><Link to="/app/bots/inbox">Vorgänge im Posteingang ansehen</Link></div></>;
}
function AppointmentDetails({ appointment, botLabel, eligible }: { appointment: BotAppointment; botLabel: string; eligible: boolean }) {
  const [verified, setVerified] = useState(false);
  const [draft, setDraft] = useState('');
  const [copyState, setCopyState] = useState('');
  const canPrepare = eligible && appointment.status === 'cancelled' && Date.parse(appointment.requested_at ?? '') > Date.now();
  async function copyDraft() {
    try { await navigator.clipboard.writeText(draft); setCopyState('Entwurf kopiert.'); }
    catch { setCopyState('Bitte den Text markieren und kopieren.'); }
  }
  return <><dl className="sync-definition"><dt>Terminwunsch</dt><dd>{formatTime(appointment.requested_at)}</dd><dt>Bot</dt><dd>{botLabel}</dd><dt>Kunde</dt><dd>{appointment.customer_name}</dd><dt>Leistung</dt><dd>{appointment.service || 'Nicht angegeben'}</dd></dl>
    <Link className="sync-button" to="/app/bots/inbox?tab=appointments">Im Posteingang bearbeiten</Link>
    {canPrepare && <><h3>Termin nachbesetzen</h3><p>Eine Absage belegt noch keine freie Kapazität. Prüfen Sie Überschneidungen, Team und Dauer im verbundenen Kalender.</p>
      <label className="sync-check"><input type="checkbox" checked={verified} onChange={(event) => { setVerified(event.target.checked); setCopyState(''); if (event.target.checked) setDraft(facebookDraft(appointment)); else setDraft(''); }} /> Ich habe geprüft, dass der Termin noch frei ist.</label>
      {verified && <><label htmlFor="facebook-draft">Facebook-Entwurf</label><textarea id="facebook-draft" className="sync-input" rows={7} value={draft} onChange={(event) => { setDraft(event.target.value); setCopyState(''); }} />
        <p>Text prüfen und Kontaktweg ergänzen. Kopieren überträgt den Text in Ihre Zwischenablage. Veröffentlichen erfolgt in Ihrer Social-Planung.</p><button className="sync-button sync-button--primary" type="button" onClick={() => void copyDraft()} disabled={!draft.trim()}>Entwurf kopieren</button><p role="status">{copyState}</p><Link className="sync-button" to="/app/scheduler">Social-Planung öffnen</Link></>}
    </>}
  </>;
}
