import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  Copy,
  ExternalLink,
  Plus,
  Power,
  RefreshCw,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import { AuthGate } from '../kodee/connections/AuthGate';
import { useTenant } from '../../core/access/TenantProvider';
import { WorkspaceSidePanel } from '../../components/governance-os/WorkspaceSidePanel';
import {
  DEFAULT_DISCLOSURE_TEXT,
  createDigitalEmployee,
  loadDigitalEmployeesWorkspace,
  saveDigitalEmployee,
  setDigitalEmployeeKillSwitch,
  type DigitalEmployeeChannelKey,
  type DigitalEmployeeOperatingMode,
  type DigitalEmployeeProfileRecord,
  type DigitalEmployeesWorkspaceSnapshot,
} from './digitalEmployeesApi';
import type { Bot } from './types';
import '../../styles/bot-operations.css';

const AVATAR_STUDIO_URL = 'https://avatar.realsyncdynamicsai.de';

const MODE_LABELS: Record<DigitalEmployeeOperatingMode, string> = {
  cloud: 'RealSync Cloud · Grok Voice',
  local: 'RealSync Local · Faster-Whisper + Qwen3 + Piper',
  hybrid: 'Hybrid · Lokal + Cloud-Fallback (Freigabe)',
};

const VOICE_OPTIONS: ReadonlyArray<{ id: string; label: string; mode: DigitalEmployeeOperatingMode }> = [
  { id: 'dominik-studio-hd', label: 'Dominik · Studio Männlich HD (Piper ONNX)', mode: 'local' },
  { id: 'ramona-studio', label: 'Ramona · Studio Weiblich (Piper ONNX)', mode: 'local' },
  { id: 'markus-freundlich', label: 'Markus · Freundlicher Dialog (Piper ONNX)', mode: 'local' },
  { id: 'markus-ruhig', label: 'Markus · Ruhig & Kanzlei (Piper ONNX)', mode: 'local' },
  { id: 'eve', label: 'Eve · Grok Realtime (Cloud, Freigabe erforderlich)', mode: 'cloud' },
];

const CHANNEL_CATALOG: ReadonlyArray<{
  key: DigitalEmployeeChannelKey;
  label: string;
  available: boolean;
  hint: string;
}> = [
  { key: 'phone', label: 'Telefon (Voice Runtime)', available: true, hint: 'Erfordert aktive Rufnummernbindung in /app/voice' },
  { key: 'live_avatar', label: 'Website-Live-Avatar', available: true, hint: 'Einbettbar über live-avatar.js (avatar.realsyncdynamicsai.de)' },
  { key: 'webchat', label: 'Website-Chat', available: true, hint: 'Aktiv über bestehenden Bot-Chat-Endpunkt' },
  { key: 'whatsapp', label: 'WhatsApp Business', available: true, hint: 'Nummernzuordnung unter /app/bots/whatsapp' },
  { key: 'email', label: 'E-Mail-Kanal', available: false, hint: 'Nicht konfiguriert — E-Mail-Adapter noch nicht angeschlossen' },
  { key: 'internal', label: 'Interne Prozesse', available: true, hint: 'Freigabe-Workflows über Governance Policy Engine' },
];

function formatBerlinTime(iso: string | null): string {
  if (!iso || !Number.isFinite(Date.parse(iso))) return 'Zeitpunkt offen';
  return new Intl.DateTimeFormat('de-DE', {
    timeZone: 'Europe/Berlin',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

function buildLiveAvatarSnippet(tenantId: string, botId: string): string {
  return `<script src="${AVATAR_STUDIO_URL}/live-avatar.js" data-bot="${botId}" data-tenant="${tenantId}" async></script>`;
}

/** /app/mitarbeiter — Einheitliche Verwaltung digitaler Mitarbeiter auf Basis von public.bots & digital_employee_profiles. */
export function DigitalEmployeesView() {
  return <AuthGate>{() => <DigitalEmployeesInner />}</AuthGate>;
}

function DigitalEmployeesInner() {
  const { activeTenantId, hasFeature } = useTenant();
  if (!activeTenantId) {
    return (
      <div className="sync-workspace">
        <h1>Digitale Mitarbeiter</h1>
        <p>Wählen Sie einen Arbeitsbereich aus, um Ihre digitalen Mitarbeiter zu verwalten.</p>
      </div>
    );
  }
  return (
    <DigitalEmployeesWorkspace
      key={activeTenantId}
      tenantId={activeTenantId}
      botsEntitled={hasFeature('bots.enabled')}
    />
  );
}

function DigitalEmployeesWorkspace({
  tenantId,
  botsEntitled,
}: {
  tenantId: string;
  botsEntitled: boolean;
}) {
  const [snapshot, setSnapshot] = useState<DigitalEmployeesWorkspaceSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [tab, setTab] = useState<'employees' | 'channels' | 'activity'>('employees');
  const [panel, setPanel] = useState<'create' | string | null>(null);
  const [busyBotId, setBusyBotId] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  // Formular: Neuer Mitarbeiter
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState('Kundenempfang & Terminannahme');
  const [newMode, setNewMode] = useState<DigitalEmployeeOperatingMode>('local');
  const [newVoice, setNewVoice] = useState('dominik-studio-hd');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    loadDigitalEmployeesWorkspace(tenantId)
      .then((next) => {
        if (cancelled) return;
        setSnapshot(next);
        setLoadError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError((err as Error).message || 'Mitarbeiterdaten konnten nicht geladen werden.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tenantId, revision]);

  const data = snapshot?.tenantId === tenantId ? snapshot : null;
  const activeEmployeesCount =
    data?.bots.filter((b) => b.enabled && !data.profilesByBotId[b.id]?.kill_switch).length ?? null;
  const openConversationsCount =
    data?.conversations === null || data === null
      ? null
      : data.conversations.filter((c) => c.status === 'open').length;
  const openRequestsCount =
    data?.appointments === null || data === null
      ? null
      : data.appointments.filter((a) => a.status === 'requested').length;
  const activeConsentsCount =
    data?.consents === null || data === null
      ? null
      : data.consents.filter((c) => !c.withdrawn_at).length;

  const selectedBot: Bot | null =
    panel && panel !== 'create' ? data?.bots.find((b) => b.id === panel) ?? null : null;
  const selectedProfile: DigitalEmployeeProfileRecord | null =
    selectedBot && data ? data.profilesByBotId[selectedBot.id] ?? null : null;

  async function handleCreateEmployee(event: React.FormEvent) {
    event.preventDefault();
    if (!newName.trim() || creating) return;
    setCreating(true);
    setActionMessage(null);
    try {
      const created = await createDigitalEmployee({
        tenantId,
        name: newName.trim(),
        roleTitle: newRole.trim(),
        operatingMode: newMode,
        voiceId: newVoice,
      });
      setNewName('');
      setRevision((v) => v + 1);
      setPanel(created.id);
      setActionMessage(`Digitaler Mitarbeiter „${created.name}“ wurde angelegt.`);
    } catch (err) {
      setActionMessage(`Anlegen fehlgeschlagen: ${(err as Error).message}`);
    } finally {
      setCreating(false);
    }
  }

  async function handleToggleKillSwitch(bot: Bot) {
    if (!data || busyBotId) return;
    const profile = data.profilesByBotId[bot.id];
    if (!profile) return;
    const isCurrentlyActive = bot.enabled && !profile.kill_switch;
    setBusyBotId(bot.id);
    setActionMessage(null);
    try {
      await setDigitalEmployeeKillSwitch(tenantId, bot, profile, isCurrentlyActive);
      setRevision((v) => v + 1);
      setActionMessage(
        isCurrentlyActive
          ? `Not-Aus aktiviert: „${bot.name}“ wurde sofort deaktiviert.`
          : `„${bot.name}“ wurde wieder aktiviert.`,
      );
    } catch (err) {
      setActionMessage(`Statusänderung fehlgeschlagen: ${(err as Error).message}`);
    } finally {
      setBusyBotId(null);
    }
  }

  return (
    <div className="sync-workspace sync-bots">
      <header className="sync-page-head">
        <div>
          <small className="sync-eyebrow">DIGITAL EMPLOYEE ENGINE · GOVERNANCE OS</small>
          <h1>Digitale Mitarbeiter</h1>
          <p>
            Ein gemeinsamer Mitarbeiter auf Basis Ihrer bestehenden Bots — zentral gesteuert für
            Telefon, Website-Live-Avatar, Chat, WhatsApp und interne Abläufe.
          </p>
        </div>
        <div className="sync-actions">
          <button
            className="sync-button"
            type="button"
            disabled={loading}
            onClick={() => setRevision((v) => v + 1)}
          >
            <RefreshCw size={15} /> Aktualisieren
          </button>
          <a
            className="sync-button"
            href={AVATAR_STUDIO_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            <ExternalLink size={15} /> Avatar Studio
          </a>
          <button
            className="sync-button sync-button--primary"
            type="button"
            onClick={() => setPanel('create')}
          >
            <Plus size={16} /> Neuer Mitarbeiter
          </button>
        </div>
      </header>

      {!botsEntitled && (
        <div className="sync-notice">
          Digitale Mitarbeiter sind in Ihrem aktuellen Tarif nicht freigeschaltet. Einrichtung und
          Übersicht bleiben einsehbar. <Link to="/app/billing">Tarif & Minutenpakete prüfen →</Link>
        </div>
      )}

      {data?.p0PersistenceState === 'migration_pending' && (
        <div className="sync-notice" role="status">
          <strong>Persistenz-Hinweis (Migration P0 ausstehend):</strong> Die erweiterten Tabellen{' '}
          <code>digital_employee_profiles</code> und <code>media_voice_consents</code> sind auf dieser
          Datenbank noch nicht ausgerollt. Mitarbeiter, Kanäle, Art.-50-Hinweis und Not-Aus speichern
          bereits mandantengebunden in <code>public.bots</code>.
        </div>
      )}

      {loadError && (
        <p role="alert" className="sync-notice">
          {loadError}
        </p>
      )}

      {!!data?.partialErrors.length && (
        <p role="alert" className="sync-notice">
          Teilweise nicht geladen: {data.partialErrors.join(', ')}. Nicht geladene Zähler bleiben als
          „—“ gekennzeichnet.
        </p>
      )}

      {actionMessage && (
        <p role="status" className="sync-notice">
          {actionMessage}
        </p>
      )}

      <div className="sync-snapshot">
        <span>
          Mandanten-Momentaufnahme{data ? ` · ${formatBerlinTime(data.loadedAt)} Uhr` : ''} · Quelle:{' '}
          public.bots{data?.p0PersistenceState === 'active' ? ' + digital_employee_profiles' : ''}
        </span>
        <span>
          Externe Cloud-Modelle standardmäßig gesperrt (Freigabe erforderlich) ·{' '}
          <Link to="/app/bots">Klassische Bot-Ansicht</Link>
        </span>
      </div>

      {loading && !data ? (
        <p role="status">Digitale Mitarbeiter werden geladen …</p>
      ) : (
        data && (
          <>
            <div className="sync-metrics" aria-label="Mitarbeiter-Kennzahlen">
              <div>
                <small>Aktive Mitarbeiter</small>
                <strong>{activeEmployeesCount ?? '—'}</strong>
                <span>Von {data.bots.length} eingerichteten Profilen</span>
              </div>
              <div>
                <small>Offene Gespräche</small>
                <strong>{openConversationsCount ?? '—'}</strong>
                <span>Aus public.bot_conversations</span>
              </div>
              <div>
                <small>Offene Terminanfragen</small>
                <strong>{openRequestsCount ?? '—'}</strong>
                <span>Intern erfasst · Kalenderabgleich prüfen</span>
              </div>
              <div>
                <small>Aktive Einwilligungen</small>
                <strong>{activeConsentsCount ?? '—'}</strong>
                <span>
                  {data.p0PersistenceState === 'active'
                    ? 'Zweckgebundene Stimme-/Bild-Nachweise'
                    : 'Verfügbar nach Freigabe von Migration P0'}
                </span>
              </div>
            </div>

            <nav className="sync-view-tabs" aria-label="Mitarbeiter-Bereiche">
              {(
                [
                  { id: 'employees', label: 'Mitarbeiter & Status' },
                  { id: 'channels', label: 'Kanäle & Integrationen' },
                  { id: 'activity', label: 'Gespräche, Leads & Verbrauch' },
                ] as const
              ).map((item) => (
                <button
                  type="button"
                  key={item.id}
                  aria-pressed={tab === item.id}
                  onClick={() => setTab(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </nav>

            {tab === 'employees' && (
              <section className="sync-panel">
                <div className="sync-section-head">
                  <h2>Eingerichtete digitale Mitarbeiter</h2>
                  <small className="sync-eyebrow">
                    IDENTITÄT · BETRIEBSMODUS · KANÄLE · EINWILLIGUNG & NOT-AUS
                  </small>
                </div>

                {!data.bots.length ? (
                  <p>
                    Noch kein digitaler Mitarbeiter angelegt. Über „Neuer Mitarbeiter“ erstellen Sie
                    Ihr erstes Profil für Telefon, Website-Live-Avatar und Chat.
                  </p>
                ) : (
                  <div className="sync-bot-list">
                    {data.bots.map((bot) => {
                      const prof = data.profilesByBotId[bot.id]!;
                      const voiceCfg = data.voiceConfigsByBotId[bot.id];
                      const waCount = data.whatsappChannels.filter(
                        (w) => w.bot_id === bot.id && w.is_active,
                      ).length;
                      const isActive = bot.enabled && !prof.kill_switch;
                      const activeChannelLabels = CHANNEL_CATALOG.filter(
                        (c) => c.available && prof.channels[c.key],
                      ).map((c) => c.label);

                      return (
                        <div key={bot.id} className="sync-action-row">
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div className="sync-bot-identity">
                              <span className="sync-bot-icon">
                                <UserCheck size={18} />
                              </span>
                              <div>
                                <strong>{bot.name}</strong>
                                <small>
                                  {prof.role_title} · {MODE_LABELS[prof.operating_mode]}
                                </small>
                              </div>
                            </div>
                            <small style={{ display: 'block', marginTop: 8, color: 'var(--sync-muted)' }}>
                              Kanäle:{' '}
                              {activeChannelLabels.length
                                ? activeChannelLabels.join(' · ')
                                : 'Kein Kanal aktiviert'}
                              {' · '}
                              Telefonie-Bindung:{' '}
                              {voiceCfg ? `${voiceCfg.provider} (${voiceCfg.status})` : 'Nicht konfiguriert'}
                              {' · '}
                              WhatsApp: {waCount > 0 ? `${waCount} aktiv` : 'Nicht verbunden'}
                              {' · '}
                              Art.-50-Hinweis:{' '}
                              {prof.disclosure_text.trim() ? 'Hinterlegt' : 'Fehlt (Start gesperrt)'}
                            </small>
                          </div>

                          <div className="sync-actions">
                            <span
                              className={`sync-status ${isActive ? 'sync-status--on' : 'sync-status--warning'}`}
                            >
                              {isActive ? 'Aktiv' : 'Deaktiviert (Not-Aus)'}
                            </span>
                            <button
                              type="button"
                              className="sync-button"
                              onClick={() => setPanel(bot.id)}
                              aria-label={`${bot.name} bearbeiten`}
                            >
                              Konfigurieren <ArrowUpRight size={14} />
                            </button>
                            <button
                              type="button"
                              className="sync-button"
                              disabled={busyBotId === bot.id}
                              onClick={() => void handleToggleKillSwitch(bot)}
                              aria-label={
                                isActive
                                  ? `${bot.name} sofort deaktivieren`
                                  : `${bot.name} wieder aktivieren`
                              }
                            >
                              <Power size={14} />{' '}
                              {busyBotId === bot.id
                                ? 'Wird gespeichert …'
                                : isActive
                                  ? 'Sofort deaktivieren'
                                  : 'Aktivieren'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            {tab === 'channels' && (
              <section className="sync-panel">
                <div className="sync-section-head">
                  <h2>Kommunikationskanäle & Systemanbindungen</h2>
                  <small className="sync-eyebrow">EHRLICHER VERBINDUNGSSTATUS JE KANAL</small>
                </div>

                <div className="sync-action-row">
                  <div>
                    <strong>Telefon & Voice Engine (Grok Voice / RealSync Local)</strong>
                    <p>
                      {Object.keys(data.voiceConfigsByBotId).length > 0
                        ? `${Object.keys(data.voiceConfigsByBotId).length} Voice-Konfiguration(en) in voice_bot_configs vorhanden.`
                        : 'Nicht konfiguriert — noch keine aktive Rufnummern- oder Voice-Bot-Bindung hinterlegt.'}
                    </p>
                  </div>
                  <Link className="sync-button" to="/app/voice">
                    Voice-Übersicht öffnen
                  </Link>
                </div>

                <div className="sync-action-row">
                  <div>
                    <strong>Website-Live-Avatar (avatar.realsyncdynamicsai.de)</strong>
                    <p>
                      Eigenständige Studio-Arbeitsoberfläche für 2.5D-/3D-Avatare, Stimmprofile und
                      Website-Einbettung mit Art.-50-Kennzeichnung.
                    </p>
                  </div>
                  <a
                    className="sync-button"
                    href={AVATAR_STUDIO_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ExternalLink size={14} /> Im Avatar Studio öffnen
                  </a>
                </div>

                <div className="sync-action-row">
                  <div>
                    <strong>WhatsApp Business</strong>
                    <p>
                      {data.whatsappChannels.length > 0
                        ? `${data.whatsappChannels.length} Geschäftsnummer(n) verknüpft.`
                        : 'Nicht konfiguriert — noch keine Meta-Geschäftsnummer zugeordnet.'}
                    </p>
                  </div>
                  <Link className="sync-button" to="/app/bots/whatsapp">
                    WhatsApp-Kanäle verwalten
                  </Link>
                </div>

                <div className="sync-action-row">
                  <div>
                    <strong>E-Mail-Autopilot</strong>
                    <p>
                      Nicht konfiguriert — eingehende E-Mail-Verarbeitung für digitale Mitarbeiter ist
                      noch nicht angeschlossen.
                    </p>
                  </div>
                  <span className="sync-status sync-status--warning">Nicht konfiguriert</span>
                </div>

                <div className="sync-action-row">
                  <div>
                    <strong>Kalender- & CRM-Synchronisation (Google / Microsoft 365 / Externes CRM)</strong>
                    <p>
                      Nicht konfiguriert — Terminwünsche werden intern im Posteingang erfasst; es
                      erfolgt kein ungeprüfter Direktzugriff auf externe Kalender.
                    </p>
                  </div>
                  <Link className="sync-button" to="/app/connectors">
                    Connectoren prüfen
                  </Link>
                </div>

                <div className="sync-action-row">
                  <div>
                    <strong>Optionale Dritt-Sprachprovider (ElevenLabs / OpenAI Realtime / LiveKit)</strong>
                    <p>
                      Nicht konfiguriert — standardmäßig gesperrt. Externe Provider dürfen erst nach
                      expliziter Server-Freigabe (<code>VOICE_APPROVED_EXTERNAL_PROVIDERS</code>) starten.
                    </p>
                  </div>
                  <span className="sync-status">Gesperrt (Fail-Closed)</span>
                </div>
              </section>
            )}

            {tab === 'activity' && (
              <div className="sync-operations-columns">
                <section className="sync-panel">
                  <div className="sync-section-head">
                    <h2>Gesprächsverläufe & Leads</h2>
                    <Link className="sync-button" to="/app/bots/inbox">
                      Posteingang öffnen
                    </Link>
                  </div>
                  <p>
                    Offene Gespräche: <strong>{openConversationsCount ?? '—'}</strong> · Offene
                    Terminanfragen: <strong>{openRequestsCount ?? '—'}</strong>
                  </p>
                  {data.appointments && data.appointments.length > 0 ? (
                    data.appointments.slice(0, 5).map((appt) => (
                      <div key={appt.id} className="sync-action-row">
                        <div>
                          <strong>{appt.service || 'Terminanfrage'}</strong>
                          <p>
                            {formatBerlinTime(appt.requested_at)} · Status:{' '}
                            {{
                              requested: 'Angefragt',
                              confirmed: 'Intern bestätigt',
                              cancelled: 'Abgesagt',
                            }[appt.status]}
                          </p>
                        </div>
                        <Link className="sync-button" to="/app/bots/inbox?tab=appointments">
                          Bearbeiten
                        </Link>
                      </div>
                    ))
                  ) : (
                    <p>Keine Termin- oder Lead-Einträge im aktuellen Ausschnitt vorhanden.</p>
                  )}
                </section>

                <section className="sync-panel">
                  <div className="sync-section-head">
                    <h2>Verbrauch, Minutenpakete & Governance</h2>
                  </div>
                  <p>
                    Self-Service-Einstieg ab 49 € inklusive 100 Gesprächsminuten (weitere Pakete und
                    250-Minuten-Zusatzpaket im Abrechnungsbereich). Es werden hier keine geschätzten
                    Minutenwerte angezeigt.
                  </p>
                  <div className="sync-tool-list">
                    <Link to="/app/billing">Tarif, Minutenpakete & Abrechnung öffnen</Link>
                    <Link to="/app/costs">Verifizierte KI-Kosten & Budgetlimits prüfen</Link>
                    <Link to="/app/evidence">Governance-Evidenz & Prüfpfade einsehen</Link>
                    <Link to="/app/local-ai/onboarding">Lokale KI (Ollama) für RealSync Local prüfen</Link>
                  </div>
                </section>
              </div>
            )}
          </>
        )
      )}

      <WorkspaceSidePanel
        open={panel !== null}
        onClose={() => setPanel(null)}
        title={
          panel === 'create'
            ? 'Digitalen Mitarbeiter anlegen'
            : selectedBot
              ? `${selectedBot.name} konfigurieren`
              : 'Mitarbeiter'
        }
      >
        {panel === 'create' && (
          <form onSubmit={(e) => void handleCreateEmployee(e)}>
            <p>
              Legt einen neuen digitalen Mitarbeiter auf Basis von <code>public.bots</code> an.
              Stimme, Avatar, Wissen und Kanäle können jederzeit angepasst werden.
            </p>
            <label htmlFor="emp-create-name">Name des Mitarbeiters</label>
            <input
              id="emp-create-name"
              className="sync-input"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="z. B. Meisterbetrieb Empfang"
            />
            <label htmlFor="emp-create-role" style={{ display: 'block', marginTop: 14 }}>
              Rolle & Aufgabenbereich
            </label>
            <input
              id="emp-create-role"
              className="sync-input"
              value={newRole}
              onChange={(e) => setNewRole(e.target.value)}
              placeholder="Kundenempfang & Terminannahme"
            />
            <label htmlFor="emp-create-mode" style={{ display: 'block', marginTop: 14 }}>
              Betriebsmodus
            </label>
            <select
              id="emp-create-mode"
              className="sync-input"
              value={newMode}
              onChange={(e) => setNewMode(e.target.value as DigitalEmployeeOperatingMode)}
            >
              <option value="local">RealSync Local (Faster-Whisper + Qwen3 + Piper ONNX)</option>
              <option value="cloud">RealSync Cloud (Grok Voice · Server-Freigabe erforderlich)</option>
              <option value="hybrid">Hybrid (Lokal Standard · Cloud nach Freigabe)</option>
            </select>
            <label htmlFor="emp-create-voice" style={{ display: 'block', marginTop: 14 }}>
              Stimme
            </label>
            <select
              id="emp-create-voice"
              className="sync-input"
              value={newVoice}
              onChange={(e) => setNewVoice(e.target.value)}
            >
              {VOICE_OPTIONS.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="sync-button sync-button--primary"
              disabled={creating || !newName.trim()}
            >
              {creating ? 'Wird angelegt …' : 'Mitarbeiter anlegen'}
            </button>
          </form>
        )}

        {selectedBot && selectedProfile && (
          <EmployeeEditorPanel
            key={`${selectedBot.id}:${selectedBot.updated_at}`}
            tenantId={tenantId}
            bot={selectedBot}
            initialProfile={selectedProfile}
            onSaved={(msg) => {
              setActionMessage(msg);
              setRevision((v) => v + 1);
            }}
          />
        )}
      </WorkspaceSidePanel>
    </div>
  );
}

function EmployeeEditorPanel({
  tenantId,
  bot,
  initialProfile,
  onSaved,
}: {
  tenantId: string;
  bot: Bot;
  initialProfile: DigitalEmployeeProfileRecord;
  onSaved: (message: string) => void;
}) {
  const [name, setName] = useState(bot.name);
  const [roleTitle, setRoleTitle] = useState(initialProfile.role_title);
  const [operatingMode, setOperatingMode] = useState<DigitalEmployeeOperatingMode>(
    initialProfile.operating_mode,
  );
  const [voiceId, setVoiceId] = useState(initialProfile.voice_id);
  const [avatarId, setAvatarId] = useState(initialProfile.avatar_id ?? '');
  const [disclosureText, setDisclosureText] = useState(
    initialProfile.disclosure_text || DEFAULT_DISCLOSURE_TEXT,
  );
  const [knowledgeSummary, setKnowledgeSummary] = useState(initialProfile.knowledge_summary);
  const [channels, setChannels] = useState(initialProfile.channels);
  const [appointmentsEnabled, setAppointmentsEnabled] = useState(
    Boolean(bot.capabilities?.appointments),
  );
  const [killSwitch, setKillSwitch] = useState(initialProfile.kill_switch);
  const [saving, setSaving] = useState(false);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [copyFeedback, setCopyFeedback] = useState('');

  const snippet = buildLiveAvatarSnippet(tenantId, bot.id);

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!disclosureText.trim()) {
      setPanelError('Pflicht-Hinweis (Art. 50 EU AI Act) darf nicht leer sein.');
      return;
    }
    setSaving(true);
    setPanelError(null);
    try {
      await saveDigitalEmployee({
        tenantId,
        bot,
        name,
        enabled: !killSwitch,
        appointmentsEnabled,
        profile: {
          role_title: roleTitle,
          operating_mode: operatingMode,
          voice_provider: operatingMode === 'local' ? 'composite_local' : 'grok',
          voice_id: voiceId,
          avatar_id: avatarId.trim() || null,
          channels: { ...channels, email: false },
          disclosure_text: disclosureText.trim(),
          knowledge_summary: knowledgeSummary,
          kill_switch: killSwitch,
        },
      });
      onSaved(`Änderungen für „${name.trim() || bot.name}“ wurden gespeichert.`);
    } catch (err) {
      setPanelError((err as Error).message || 'Speichern fehlgeschlagen.');
    } finally {
      setSaving(false);
    }
  }

  async function copyEmbedCode() {
    try {
      await navigator.clipboard.writeText(snippet);
      setCopyFeedback('Einbettungscode in die Zwischenablage kopiert.');
    } catch {
      setCopyFeedback('Bitte den Einbettungscode markieren und manuell kopieren.');
    }
  }

  return (
    <form onSubmit={(e) => void handleSave(e)}>
      {panelError && (
        <p role="alert" className="sync-notice">
          {panelError}
        </p>
      )}

      <label htmlFor="emp-edit-name">Name</label>
      <input
        id="emp-edit-name"
        className="sync-input"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />

      <label htmlFor="emp-edit-role" style={{ display: 'block', marginTop: 14 }}>
        Rolle & Aufgaben
      </label>
      <input
        id="emp-edit-role"
        className="sync-input"
        value={roleTitle}
        onChange={(e) => setRoleTitle(e.target.value)}
      />

      <label htmlFor="emp-edit-mode" style={{ display: 'block', marginTop: 14 }}>
        Betriebsmodus (Voice & LLM Engine)
      </label>
      <select
        id="emp-edit-mode"
        className="sync-input"
        value={operatingMode}
        onChange={(e) => setOperatingMode(e.target.value as DigitalEmployeeOperatingMode)}
      >
        <option value="local">RealSync Local · Faster-Whisper + Qwen3 + Piper ONNX</option>
        <option value="cloud">RealSync Cloud · Grok Voice (Server-Freigabe erforderlich)</option>
        <option value="hybrid">Hybrid · Lokal Standard + Cloud-Fallback</option>
      </select>

      <label htmlFor="emp-edit-voice" style={{ display: 'block', marginTop: 14 }}>
        Stimmprofil
      </label>
      <select
        id="emp-edit-voice"
        className="sync-input"
        value={voiceId}
        onChange={(e) => setVoiceId(e.target.value)}
      >
        {VOICE_OPTIONS.map((v) => (
          <option key={v.id} value={v.id}>
            {v.label}
          </option>
        ))}
      </select>

      <label htmlFor="emp-edit-knowledge" style={{ display: 'block', marginTop: 14 }}>
        Unternehmenswissen & Gesprächsleitlinien (keine fremden Personendaten)
      </label>
      <textarea
        id="emp-edit-knowledge"
        className="sync-input"
        rows={4}
        value={knowledgeSummary}
        onChange={(e) => setKnowledgeSummary(e.target.value)}
        placeholder="Öffnungszeiten, Leistungen, Einzugsgebiet, Eskalationsregeln …"
      />

      <label htmlFor="emp-edit-disclosure" style={{ display: 'block', marginTop: 14 }}>
        Pflicht-Hinweis gemäß Art. 50 EU AI Act (wird zu Gesprächsbeginn gesprochen)
      </label>
      <textarea
        id="emp-edit-disclosure"
        className="sync-input"
        rows={3}
        value={disclosureText}
        onChange={(e) => setDisclosureText(e.target.value)}
      />

      <div style={{ marginTop: 12 }}>
        <LocalDisclosureVoicePreview text={disclosureText} />
      </div>

      <fieldset style={{ border: 0, padding: 0, margin: '18px 0 0' }}>
        <legend style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
          Aktivierte Kommunikationskanäle
        </legend>
        {CHANNEL_CATALOG.map((ch) => (
          <label key={ch.key} className="sync-check">
            <input
              type="checkbox"
              disabled={!ch.available}
              checked={ch.available ? Boolean(channels[ch.key]) : false}
              onChange={(e) =>
                setChannels((prev) => ({
                  ...prev,
                  [ch.key]: e.target.checked,
                }))
              }
            />
            <span>
              <strong>{ch.label}</strong>
              <small style={{ display: 'block', color: 'var(--sync-muted)' }}>{ch.hint}</small>
            </span>
          </label>
        ))}
      </fieldset>

      <label className="sync-check">
        <input
          type="checkbox"
          checked={appointmentsEnabled}
          onChange={(e) => setAppointmentsEnabled(e.target.checked)}
        />
        <span>Terminanfragen im Posteingang entgegennehmen (vor Zusage Kalender prüfen)</span>
      </label>

      <div style={{ marginTop: 14 }}>
        <label htmlFor="emp-edit-avatar">
          Verknüpfte Avatar-ID (optional · aus Avatar Studio)
        </label>
        <input
          id="emp-edit-avatar"
          className="sync-input"
          value={avatarId}
          onChange={(e) => setAvatarId(e.target.value)}
          placeholder="UUID aus avatar.realsyncdynamicsai.de (leer = Standard-Avatar)"
        />
        <small style={{ display: 'block', marginTop: 6 }}>
          Live-Avatar Website-Einbettung:
        </small>
        <textarea
          readOnly
          aria-label="Live-Avatar Einbettungscode"
          className="sync-input"
          rows={2}
          value={snippet}
        />
        <div className="sync-actions" style={{ marginTop: 8 }}>
          <button type="button" className="sync-button" onClick={() => void copyEmbedCode()}>
            <Copy size={14} /> Code kopieren
          </button>
          <a
            className="sync-button"
            href={AVATAR_STUDIO_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            <ExternalLink size={14} /> Avatar bearbeiten
          </a>
        </div>
        {copyFeedback && <p role="status">{copyFeedback}</p>}
      </div>

      <label className="sync-check" style={{ borderTop: '1px solid var(--sync-line)', marginTop: 16 }}>
        <input
          type="checkbox"
          checked={killSwitch}
          onChange={(e) => setKillSwitch(e.target.checked)}
        />
        <span>
          <ShieldAlert size={14} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
          <strong>Not-Aus (Kill-Switch):</strong> Mitarbeiter auf allen Kanälen sofort sperren
        </span>
      </label>

      <div className="sync-actions" style={{ marginTop: 16 }}>
        <button type="submit" className="sync-button sync-button--primary" disabled={saving}>
          {saving ? 'Wird gespeichert …' : 'Änderungen speichern'}
        </button>
        <Link className="sync-button" to={`/app/bots/${bot.id}`}>
          Erweiterter Bot-Editor
        </Link>
      </div>
    </form>
  );
}

function LocalDisclosureVoicePreview({ text }: { text: string }) {
  const [status, setStatus] = useState('');

  function handleSpeak() {
    const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
    if (!synth || typeof window.SpeechSynthesisUtterance !== 'function') {
      setStatus('Lokale Browser-Sprachausgabe ist auf diesem Gerät nicht verfügbar.');
      return;
    }
    if (!text.trim()) {
      setStatus('Bitte zuerst einen Pflicht-Hinweis eingeben.');
      return;
    }
    synth.cancel();
    const utterance = new window.SpeechSynthesisUtterance(text.trim());
    utterance.lang = 'de-DE';
    const deVoice = synth.getVoices().find((v) => /^de(-|$)/i.test(v.lang));
    if (deVoice) utterance.voice = deVoice;
    utterance.onend = () => setStatus('Lokale Hörprobe beendet.');
    utterance.onerror = () => setStatus('Hörprobe konnte nicht abgespielt werden.');
    setStatus('Lokale Hörprobe läuft …');
    try {
      synth.speak(utterance);
    } catch {
      setStatus('Sprachausgabe konnte nicht gestartet werden.');
    }
  }

  return (
    <div style={{ border: '1px solid var(--sync-line)', padding: 12 }}>
      <div className="sync-actions" style={{ justifyContent: 'space-between' }}>
        <small style={{ color: 'var(--sync-muted)' }}>
          Lokale Gerätestimmen-Hörprobe (kein externer API-Aufruf)
        </small>
        <button type="button" className="sync-button" onClick={handleSpeak} disabled={!text.trim()}>
          Pflicht-Hinweis vorlesen
        </button>
      </div>
      {status && <p role="status" style={{ margin: '8px 0 0' }}>{status}</p>}
    </div>
  );
}
