import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getSupabase } from '../../lib/supabase';
import { voiceSetupState, type VoiceSetupConfig, type VoiceSetupNumber, type VoiceSetupSnapshot } from './voiceSetupModel';

const NUMBER_LIMIT = 25;

/** Read existing runtime configuration only. No provisioning, activation or credential writes. */
async function loadVoiceSetup(tenantId: string, botId: string): Promise<VoiceSetupSnapshot> {
  if (!tenantId || !botId) throw new Error('Arbeitsbereich oder Bot fehlt.');
  const sb = getSupabase();
  const [config, numbers] = await Promise.allSettled([
    sb.from('voice_bot_configs').select('tenant_id, bot_id, provider, model, voice, language, disclosure_text, policy_ref, status').eq('tenant_id', tenantId).eq('bot_id', botId).maybeSingle(),
    sb.from('voice_number_bindings').select('id, tenant_id, bot_id, phone_number_e164, telephony_provider, status').eq('tenant_id', tenantId).eq('bot_id', botId).order('created_at', { ascending: false }).limit(NUMBER_LIMIT + 1),
  ]);
  const configError = config.status === 'rejected' || !!config.value.error;
  const numbersError = numbers.status === 'rejected' || !!numbers.value.error;
  const rows = numbers.status === 'fulfilled' && !numbers.value.error ? (numbers.value.data ?? []) as VoiceSetupNumber[] : [];
  return {
    tenantId, botId, configError, numbersError, truncated: rows.length > NUMBER_LIMIT,
    config: config.status === 'fulfilled' && !config.value.error ? config.value.data as VoiceSetupConfig | null : null,
    numbers: rows.slice(0, NUMBER_LIMIT),
  };
}

export function VoiceSetupPanel({ tenantId, botId }: { tenantId: string; botId: string }) {
  const [snapshot, setSnapshot] = useState<VoiceSetupSnapshot | null>(null);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    setSnapshot(null);
    loadVoiceSetup(tenantId, botId).then(value => {
      if (!cancelled) setSnapshot(value);
    }).catch(() => { if (!cancelled) setFailed(true); }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [tenantId, botId, revision]);
  const data = snapshot ? voiceSetupState(snapshot, tenantId, botId) : null;
  return <section className="sync-panel" aria-label="Voice Agent Einrichtung" data-testid="voice-setup-panel">
    <h2>Voice Agent · Telefonie und Runtime</h2>
    <p>Gespeicherte Einstellungen dieses Bots. Eine aktive Zuordnung beweist noch keine erreichbare Telefonnummer oder erfolgreiche Anrufe.</p>
    <button className="sync-button" type="button" disabled={loading} onClick={() => { setLoading(true); setRevision(value => value + 1); }}>Status aktualisieren</button>
    {loading && <p role="status">Voice-Konfiguration wird geladen …</p>}
    {failed && <p role="alert">Voice-Konfiguration konnte nicht geprüft werden.</p>}
    {!loading && data && <>
      <h3>Sprachmodell und Verhalten</h3>
      {data.configError ? <p role="alert">Runtime-Konfiguration nicht abrufbar.</p> : data.config ? <dl className="grid gap-2 sm:grid-cols-2">
        {Object.entries({ Anbieter: data.config.provider, Modell: data.config.model, Stimme: data.config.voice ?? 'Nicht hinterlegt', Sprache: data.config.language, Status: data.config.status, Richtlinie: data.config.policy_ref, 'KI-Hinweis': data.config.disclosure_text }).map(([label, value]) => <div key={label}><dt>{label}</dt><dd className="break-words">{value}</dd></div>)}
      </dl> : <p>Keine sichtbare Runtime-Konfiguration hinterlegt.</p>}
      <h3>Rufnummern</h3>
      {data.numbersError ? <p role="alert">Rufnummernbindungen nicht abrufbar.</p> : <>
        {data.numbers.length === 0 && <p>Keine sichtbare Rufnummernbindung für diesen Bot.</p>}
        {data.numbers.map(number => <div className="sync-action-row" key={number.id}><strong>{number.phone_number_e164}</strong><span>{number.telephony_provider} · {number.status}</span></div>)}
        {data.truncated && <p>Weitere Bindungen vorhanden; Anzeige begrenzt.</p>}
        <p>{data.activeBinding ? 'Aktive Nicht-Test-Bindung gespeichert; Erreichbarkeit separat testen.' : 'Keine aktive Nicht-Test-Bindung im geladenen Ausschnitt bestätigt.'}</p>
      </>}
    </>}
    <h3>Telefonnummer einrichten</h3>
    <p>Bestehende Nummer per Rufweiterleitung, SIP oder Portierung anbinden bzw. neue Nummer provisionieren. Anbieterabhängig und erst nach serverseitiger Freigabe. Hier wird keine Nummer gebucht oder aktiviert.</p>
    <h3>Mitarbeiter und Benachrichtigungen</h3>
    <p>Unternehmenskontext und Begrüßung im Bot Builder bearbeiten. Öffnungszeiten, echte Weiterleitung und ausgehende WhatsApp-Eskalation benötigen noch verbindliche Runtime-Anbindung. Die vorhandene Kanalverwaltung ist keine Versandbestätigung.</p>
    <nav className="sync-tool-list" aria-label="Voice-Arbeitsbereiche">
      <Link to="/app/voice">Gesprächsprüfpfad</Link>
      <Link to="/app/bots/inbox">Kundenanfragen im Posteingang</Link>
      <Link to="/app/dashboard?view=orders">Bestellungen</Link>
      <Link to="/app/dashboard?view=calendar">Terminagenda</Link>
      <Link to="/app/bots/whatsapp">WhatsApp-Kanäle konfigurieren</Link>
      <Link to="/app/costs">KI-Nutzung und Kosten</Link>
    </nav>
  </section>;
}
