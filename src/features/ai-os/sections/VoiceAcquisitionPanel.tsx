// Akquisitionskosten des Sprach-Onboardings (AP-VOICE-BUDGET-01).
// Quelle: Budget-Ledger im Worker vva-onboarding-import, gelesen über ai-os-control.
// Geschätzte Kosten (gemessene Dauer × Listenpreis) und tatsächlich vom Anbieter
// abgerechnete Kosten sind getrennt; Letztere bleiben bis zum Rechnungsabgleich leer.

import React, { useState } from 'react';
import type { VoiceBudgetView, VoicePeriodView } from '../../../../packages/ai-os-core/src/index';
import { callAiOs, DENY_HINT, useAiOsResource } from '../aiOsApi';
import { ConfirmDialog, Kpi, Note, Panel, Pill, ReloadButton, ResourceView, fmtDate, useActionState } from '../ui';

export interface VoiceBudgetResponse {
  configured?: boolean;
  message?: string;
  report: VoiceBudgetView;
}

const eur = (n: number | null) => (n === null ? '—' : `${n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`);
const min = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 1 });

function warnTone(level: number): 'ok' | 'warn' | 'fail' {
  if (level >= 100) return 'fail';
  if (level >= 70) return 'warn';
  return 'ok';
}

function PeriodTable({ day, month }: { day: VoicePeriodView; month: VoicePeriodView }) {
  const rows: Array<[string, (p: VoicePeriodView) => React.ReactNode]> = [
    ['Sitzungen (anonym / angemeldet)', (p) => `${p.sessions} (${p.anonymous} / ${p.verified})`],
    ['Abbrüche · Ablehnungen · ohne Verbindung', (p) => `${p.aborted} · ${p.refused} · ${p.released}`],
    ['Sprachminuten (gemessen)', (p) => min(p.voiceMinutes)],
    ['Abgerechnete Minuten (angefangene voll)', (p) => min(p.billedMinutes)],
    ['Kosten geschätzt', (p) => eur(p.estimatedCostEur)],
    ['davon unklar (Höchstbetrag, Abstimmung)', (p) => eur(p.unreconciledCostEur)],
    ['Reserviert (laufend)', (p) => eur(p.reservedCostEur)],
    ['Kosten je Sitzung (geschätzt)', (p) => eur(p.costPerSessionEur)],
    ['Vom Anbieter abgerechnet', (p) => (p.providerBilledEur === null ? 'offen (kein Rechnungsabgleich)' : eur(p.providerBilledEur))],
    ['Budget', (p) => eur(p.budgetEur)],
    ['Restbudget', (p) => eur(p.remainingEur)],
    ['Warnstufe', (p) => <Pill tone={warnTone(p.warnLevel)}>{p.warnLevel} %</Pill>],
  ];
  return (
    <div className="aios-table-wrap">
      <table className="aios-table">
        <thead><tr><th>Kennzahl</th><th>Heute ({day.date || '—'}, UTC)</th><th>Monat ({month.date || '—'})</th></tr></thead>
        <tbody>
          {rows.map(([label, f]) => (
            <tr key={label}><td>{label}</td><td className="aios-mono">{f(day)}</td><td className="aios-mono">{f(month)}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function VoiceAcquisitionPanel() {
  const res = useAiOsResource<VoiceBudgetResponse>('voice_budget');
  const { busy, setBusy, feedback, setFeedback } = useActionState();
  const [confirm, setConfirm] = useState<boolean | null>(null);

  async function setKill(active: boolean) {
    setBusy(true);
    setFeedback(null);
    const r = await callAiOs<{ killSwitch: boolean }>('voice_budget_kill', { active, confirmed: true });
    setBusy(false);
    setConfirm(null);
    if (r.ok) {
      setFeedback({ tone: 'ok', text: active ? 'Sprach-Onboarding gestoppt. Laufende Sitzungen enden binnen 15 Sekunden.' : 'Sprach-Onboarding wieder freigegeben.' });
      res.reload();
    } else setFeedback({ tone: 'fail', text: DENY_HINT[r.code] ?? `${r.code}: ${r.message}` });
  }

  return (
    <Panel
      title="Akquisitionskosten Sprach-Onboarding"
      source="Worker vva-onboarding-import, Budget-Ledger (Durable Object VoiceBudget)"
      actions={<ReloadButton onClick={res.reload} loading={res.loading} />}
    >
      <ResourceView resource={res}>
        {({ report: d }) => (
          <>
            <div className="aios-grid">
              <Kpi label="Status" value={d.killSwitch.active ? 'Gestoppt' : d.voiceEnabled ? 'Aktiv' : 'Abgeschaltet'} sub={d.killSwitch.active ? `Kill-Switch seit ${fmtDate(d.killSwitch.at)}` : d.voiceEnabled ? 'VOICE_ENABLED' : 'VOICE_ENABLED ist aus'} />
              <Kpi label="Kosten heute (geschätzt)" value={eur(d.day.estimatedCostEur)} sub={`Rest ${eur(d.day.remainingEur)} von ${eur(d.day.budgetEur)}`} />
              <Kpi label="Kosten Monat (geschätzt)" value={eur(d.month.estimatedCostEur)} sub={`Rest ${eur(d.month.remainingEur)} von ${eur(d.month.budgetEur)}`} />
              <Kpi label="Unklare Abrechnungen" value={String(d.unreconciledCount)} sub={`offen reserviert ${eur(d.openReservationsEur)}`} />
            </div>
            {!d.configured && <Note tone="warn">Im Worker ist kein Tages- und Monatsbudget gesetzt. Ohne Budget startet keine Sprachsitzung.</Note>}
            {(d.day.warnLevel >= 70 || d.month.warnLevel >= 70) && (
              <Note tone={d.day.warnLevel >= 100 || d.month.warnLevel >= 100 ? 'fail' : 'warn'}>
                Budget-Warnstufe erreicht (Tag {d.day.warnLevel} %, Monat {d.month.warnLevel} %). Bei 100 % sperrt der Worker neue Sitzungen.
              </Note>
            )}
            <PeriodTable day={d.day} month={d.month} />
            <Note tone="info">
              Geschätzte Kosten: {d.costBasis ? `${d.costBasis.usdPerMinute} $/Min. bei ${d.costBasis.usdPerEur} $/€. ${d.costBasis.note}` : 'keine Kostengrundlage (Budget nicht konfiguriert).'}
              {' '}Sprachzeit ohne Anmeldung: {d.freeSeconds ?? '—'} s, mit Anmeldung: {d.verifiedSeconds ?? '—'} s je Tag.
              {d.notTracked.length > 0 && <> Noch nicht erfasst: {d.notTracked.join(', ')}.</>}
            </Note>
            <div className="flex flex-wrap gap-2">
              {d.killSwitch.active ? (
                <button type="button" className="aios-btn" onClick={() => setConfirm(false)} disabled={busy}>Sprach-Onboarding wieder freigeben</button>
              ) : (
                <button type="button" className="aios-btn" data-variant="primary" onClick={() => setConfirm(true)} disabled={busy}>Sprach-Onboarding stoppen (Kill-Switch)</button>
              )}
            </div>
            {feedback && <Note tone={feedback.tone}>{feedback.text}</Note>}
            {confirm !== null && (
              <ConfirmDialog
                title={confirm ? 'Sprach-Onboarding stoppen?' : 'Sprach-Onboarding wieder freigeben?'}
                body={confirm
                  ? 'Neue Sprachsitzungen werden abgelehnt, laufende enden binnen 15 Sekunden. Die Aktion wird protokolliert und lässt sich hier wieder aufheben.'
                  : 'Neue Sprachsitzungen sind wieder möglich, solange Budget vorhanden ist. Die Aktion wird protokolliert.'}
                confirmLabel={confirm ? 'Stoppen' : 'Freigeben'}
                onConfirm={() => void setKill(confirm)}
                onCancel={() => setConfirm(null)}
                busy={busy}
              />
            )}
          </>
        )}
      </ResourceView>
    </Panel>
  );
}
