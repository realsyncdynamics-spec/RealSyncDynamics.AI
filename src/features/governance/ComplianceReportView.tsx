import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft, FileDown, Loader2, AlertTriangle, ShieldCheck, Hash,
} from 'lucide-react';
import { useTenant } from '../../core/access/TenantProvider';
import { SubscriptionLimitGuard } from '../../core/billing/SubscriptionLimitGuard';
import { AuthGate } from '../kodee/connections/AuthGate';
import { buildComplianceReport, downloadJson, type ComplianceReport } from './complianceReport';
import { withPerformanceMonitoring } from './withPerformanceMonitoring';

/**
 * /governance/reports — point-in-time tenant snapshot.
 *
 * Erzeugung in `./complianceReport.ts` (gemeinsam mit dem App Studio):
 * Daten über tenant-RLS, deterministisch sortiert, als JSON serialisiert,
 * SHA-256 der Bytes. Der Hash belegt die Unversehrtheit genau dieser Datei;
 * Report-ID und Zeitstempel gehören dazu, jeder Export hat einen eigenen Hash.
 * Sealed Timestamping (serverseitiger Beleg) ist eigene Roadmap-Story.
 */
function _ComplianceReportView() {
  return <AuthGate>{() => <Inner />}</AuthGate>;
}

export const ComplianceReportView = withPerformanceMonitoring(
  _ComplianceReportView,
  'ComplianceReportView',
  { threshold: 2000, maxRenders: 8 }
);

function Inner() {
  const { tenants, activeTenantId, setActiveTenant } = useTenant();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastReport, setLastReport] = useState<{
    hash: string;
    filename: string;
    summary: ComplianceReport['summary'];
    generated_at: string;
  } | null>(null);

  const generate = async () => {
    if (!activeTenantId) return;
    setError(null); setBusy(true); setLastReport(null);
    try {
      const { report, jsonText, hash, filename } = await buildComplianceReport(activeTenantId);
      downloadJson(filename, jsonText);
      setLastReport({ hash, filename, summary: report.summary, generated_at: report.generated_at });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Report-Erzeugung fehlgeschlagen');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-obsidian-950 text-titanium-100">
      <header className="h-14 border-b border-titanium-900 bg-obsidian-900 flex items-center justify-between px-4">
        <div className="flex items-center gap-3">
          <Link to="/app/websites" className="p-1.5 rounded-none hover:bg-obsidian-800 text-titanium-400 hover:text-titanium-200">
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-none bg-gradient-to-br from-fuchsia-500 to-violet-600 flex items-center justify-center shadow-sm">
              <FileDown className="h-4 w-4 text-white" />
            </div>
            <div className="leading-tight">
              <div className="font-display font-bold text-sm tracking-tight text-titanium-50">Compliance Report</div>
              <div className="text-[11px] text-titanium-400 font-medium">Hash-versiegelter Tenant-Snapshot</div>
            </div>
          </div>
        </div>
        {tenants.length > 1 && (
          <select
            value={activeTenantId ?? ''}
            onChange={(e) => setActiveTenant(e.target.value)}
            className="bg-obsidian-950 border border-titanium-900 text-titanium-200 text-xs rounded-none px-2 py-1.5 outline-none cursor-pointer font-medium hover:bg-obsidian-800 max-w-[200px]"
          >
            {tenants.map((t) => <option key={t.tenantId} value={t.tenantId}>{t.name}</option>)}
          </select>
        )}
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <section className="border border-titanium-900 bg-obsidian-900/60 p-5">
          <div className="flex items-center gap-2 mb-2">
            <ShieldCheck className="h-4 w-4 text-rs-cyan" />
            <h2 className="font-display font-bold text-titanium-50 text-lg tracking-tight">
              Point-in-time Snapshot generieren
            </h2>
          </div>
          <p className="text-[13px] text-titanium-300 leading-relaxed mb-4">
            Liest Assets, Policies, Events, Evidence, Framework-Controls und Mappings des aktuellen
            Tenants über tenant-RLS, sortiert deterministisch und serialisiert als JSON. Der SHA-256
            der Bytes ist der Integritäts-Anker dieser Datei — jede spätere Änderung fällt beim
            Nachrechnen auf. Report-ID und Zeitstempel gehören zur Datei, ein neuer Export hat
            daher einen eigenen Hash.
          </p>
          {error && (
            <div className="mb-3 flex items-start gap-2.5 text-sm text-red-300 bg-red-950/50 border border-red-900 rounded-none p-3">
              <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
          <SubscriptionLimitGuard
            feature="reports.export"
            featureName="Compliance Reports"
          >
            {(allowed, onAttempt) => (
              <button
                onClick={() => {
                  if (allowed) {
                    generate();
                  } else {
                    onAttempt();
                  }
                }}
                disabled={busy || !activeTenantId || !allowed}
                className="inline-flex items-center gap-2 px-4 py-2.5 bg-rs-primary text-white text-sm font-bold rounded-md hover:bg-rs-primary-hover disabled:opacity-50"
              >
                {busy ? <><Loader2 className="h-4 w-4 animate-spin" /> Erzeuge Snapshot…</>
                      : <><FileDown className="h-4 w-4" /> Report jetzt erzeugen + herunterladen</>}
              </button>
            )}
          </SubscriptionLimitGuard>
        </section>

        {lastReport && (
          <section className="border border-emerald-500/40 bg-emerald-500/5 p-5">
            <div className="flex items-center gap-2 mb-3">
              <Hash className="h-4 w-4 text-emerald-300" />
              <h2 className="font-display font-bold text-emerald-200 text-sm tracking-wider uppercase">
                Snapshot erzeugt
              </h2>
            </div>
            <div className="text-[12px] font-mono text-titanium-200 break-all mb-3">
              <span className="text-titanium-500">file:</span> {lastReport.filename}
            </div>
            <div className="text-[12px] font-mono text-rs-cyan-light break-all mb-3">
              <span className="text-titanium-500">sha256:</span> {lastReport.hash}
            </div>
            <div className="text-[11px] text-titanium-400 mb-3">
              Erzeugt: {new Date(lastReport.generated_at).toLocaleString('de-DE')}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] mt-3">
              <Stat label="Assets"   value={lastReport.summary.assets_total} />
              <Stat label="Policies" value={lastReport.summary.policies_total} />
              <Stat label="Events"   value={lastReport.summary.events_total} />
              <Stat label="Evidence" value={lastReport.summary.evidence_total} />
              <Stat label="Mappings" value={lastReport.summary.mappings_total} />
              <Stat label="Approvals offen" value={lastReport.summary.approvals_pending} />
            </div>
          </section>
        )}

        <section className="border border-titanium-900 bg-obsidian-900/40 p-4 text-[13px] text-titanium-300 leading-relaxed">
          <div className="text-[10px] font-mono uppercase tracking-[0.18em] text-rs-cyan mb-2">
            Nutzung durch Auditoren
          </div>
          <ul className="list-disc list-inside space-y-1.5">
            <li>Der Hash belegt die Unversehrtheit genau dieser Datei; jeder neue Export (neue Report-ID, neuer Zeitstempel) hat einen eigenen.</li>
            <li>Hash gehört in das Übergabe-Protokoll. Auditor kann später verifizieren: <code>sha256sum &lt;file&gt;</code>.</li>
            <li>
              Sealed-Timestamping mit serverseitigem Receipt (DB-Anchor, signiertes Datum) ist
              eigene Roadmap-Story. Aktuell: client-side Hash, manuelle Übergabe.
            </li>
          </ul>
        </section>
      </main>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="border border-titanium-900 bg-obsidian-950/60 px-2.5 py-1.5">
      <div className="text-[9px] font-mono uppercase tracking-wider text-titanium-500">{label}</div>
      <div className="text-titanium-100 font-mono tabular-nums text-base mt-0.5">{value}</div>
    </div>
  );
}
