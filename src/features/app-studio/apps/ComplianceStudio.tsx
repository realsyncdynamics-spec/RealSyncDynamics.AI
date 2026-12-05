/**
 * Compliance im App Studio (ADR 0012, Phase 3).
 *
 * Links: Snapshot erzeugen. Rechts: Vorschau des Berichts — Kennzahlen,
 * Ereignisse nach Risiko und Aktion, offene Freigaben, SHA-256 — und erst auf
 * Klick der Download. Gleiche Erzeugung wie `/app/compliance`
 * (`features/governance/complianceReport.ts`): Daten über tenant-RLS,
 * deterministisch sortiert, Hash über die exakten Bytes der Datei.
 *
 * Mandant aus der Sitzung (AppStudioPage → useTenant()); Freigabe über die
 * Studio-Spalte (`reports.export`, wie der SubscriptionLimitGuard der
 * Vollansicht).
 */
import { useState, type ReactNode } from 'react';
import { FileDown, Hash, Loader2, ShieldCheck } from 'lucide-react';
import {
  buildComplianceReport,
  downloadJson,
  type BuiltComplianceReport,
} from '../../governance/complianceReport';
import { AppStudioLayout } from '../AppStudioLayout';

export interface ComplianceStudioProps {
  header: ReactNode;
  tenantId: string;
  compact?: boolean;
  /** Für Tests ersetzbar. */
  build?: typeof buildComplianceReport;
  download?: typeof downloadJson;
}

export function ComplianceStudio({
  header,
  tenantId,
  compact = false,
  build = buildComplianceReport,
  download = downloadJson,
}: ComplianceStudioProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [built, setBuilt] = useState<BuiltComplianceReport | null>(null);

  const generate = async () => {
    setBusy(true);
    setError('');
    try {
      setBuilt(await build(tenantId));
    } catch (cause) {
      setBuilt(null);
      setError(cause instanceof Error ? cause.message : 'Bericht konnte nicht erzeugt werden.');
    } finally {
      setBusy(false);
    }
  };

  const assistant = (
    <div className="flex min-h-0 flex-1 flex-col gap-4 p-4 sm:p-5">
      <div className="flex items-center gap-2 text-sm font-bold">
        <ShieldCheck size={16} className="text-carbon" /> Compliance-Snapshot
      </div>
      <p className="text-xs leading-5 text-titanium-400">
        Liest Assets, Policies, Ereignisse, Nachweise, Framework-Controls und Zuordnungen dieses Workspace und
        versiegelt den Stand mit einem SHA-256 über die Datei. Jeder Export hat einen eigenen Hash (Report-ID und
        Zeitstempel gehören dazu).
      </p>
      <button
        type="button"
        onClick={() => void generate()}
        disabled={busy}
        className="inline-flex items-center justify-center gap-2 border border-titanium-700 bg-titanium-800 px-3 py-2.5 text-xs font-bold text-titanium-50 disabled:opacity-40"
      >
        {busy ? <Loader2 size={13} className="animate-spin" /> : <ShieldCheck size={13} />}
        {built ? 'Neuen Snapshot erzeugen' : 'Snapshot erzeugen'}
      </button>
      {error && (
        <p className="text-xs text-amber-700" role="alert">
          {error}
        </p>
      )}
      <p className="text-[11px] leading-5 text-titanium-500">
        Der Hash gehört ins Übergabe-Protokoll; prüfbar mit <code>sha256sum &lt;Datei&gt;</code>. Ein
        serverseitiger Zeitstempel-Beleg ist noch nicht Teil des Berichts.
      </p>
    </div>
  );

  const summary = built?.report.summary;
  const preview = summary && built ? (
    <div className="flex-1 overflow-auto border border-titanium-800 bg-obsidian-900 p-4" data-testid="studio-compliance-report">
      <div className="grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-3">
        <Stat label="Assets" value={summary.assets_total} />
        <Stat label="Policies" value={summary.policies_total} />
        <Stat label="Ereignisse" value={summary.events_total} />
        <Stat label="Nachweise" value={summary.evidence_total} />
        <Stat label="Zuordnungen" value={summary.mappings_total} />
        <Stat label="Freigaben offen" value={summary.approvals_pending} />
      </div>
      <Breakdown title="Ereignisse nach Risiko" values={summary.events_by_risk} />
      <Breakdown title="Ereignisse nach Aktion" values={summary.events_by_action} />
      <div className="mt-4 border-t border-titanium-800 pt-3 font-mono text-[11px] text-titanium-300">
        <div className="flex items-center gap-1 text-titanium-500">
          <Hash size={11} /> sha256
        </div>
        <div className="break-all" data-testid="studio-compliance-hash">
          {built.hash}
        </div>
        <div className="mt-1 text-titanium-500">
          Erzeugt: {new Date(built.report.generated_at).toLocaleString('de-DE')}
        </div>
      </div>
      <button
        type="button"
        onClick={() => download(built.filename, built.jsonText)}
        className="mt-4 inline-flex items-center gap-2 border border-titanium-700 bg-titanium-800 px-3 py-2 text-xs font-bold text-titanium-50"
      >
        <FileDown size={13} /> {built.filename} herunterladen
      </button>
    </div>
  ) : (
    <div
      className="flex min-h-[50vh] flex-1 items-center justify-center border border-titanium-800 bg-obsidian-900 p-6 text-center text-xs text-titanium-500"
      data-testid="studio-preview-empty"
    >
      {busy ? (
        <span className="inline-flex items-center gap-2">
          <Loader2 size={13} className="animate-spin" /> Snapshot wird erzeugt …
        </span>
      ) : (
        'Noch kein Snapshot. Links erzeugen — heruntergeladen wird erst auf Klick.'
      )}
    </div>
  );

  return (
    <AppStudioLayout
      header={header}
      assistant={assistant}
      preview={preview}
      compact={compact}
      testId="studio-app-compliance"
    />
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="border border-titanium-800 px-2.5 py-1.5">
      <div className="font-mono text-[9px] uppercase tracking-wider text-titanium-500">{label}</div>
      <div className="mt-0.5 font-mono text-base tabular-nums text-titanium-100">{value}</div>
    </div>
  );
}

function Breakdown({ title, values }: { title: string; values: Record<string, number> }) {
  const entries = Object.entries(values).sort((a, b) => b[1] - a[1]);
  return (
    <div className="mt-4">
      <div className="text-[11px] font-bold text-titanium-300">{title}</div>
      {entries.length === 0 ? (
        <p className="mt-1 text-[11px] text-titanium-500">keine</p>
      ) : (
        <ul className="mt-1 space-y-0.5 font-mono text-[11px] text-titanium-300">
          {entries.map(([key, count]) => (
            <li key={key} className="flex justify-between gap-4">
              <span>{key}</span>
              <span className="tabular-nums">{count}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
