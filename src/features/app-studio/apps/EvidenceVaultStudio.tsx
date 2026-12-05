/**
 * Evidence Vault im App Studio (ADR 0012, Phase 3).
 *
 * Links: Nachweis ablegen — der SHA-256 der Datei wird lokal im Browser
 * berechnet, die Datei selbst verlässt den Browser nicht; angelegt wird ein
 * versionierter Snapshot über die Edge Function `evidence-vault`
 * (`createSnapshot`). Darunter „Integrität prüfen“: die Hash-Ketten aller
 * Snapshots werden im Browser unabhängig nachgerechnet
 * (`packages/evidence-chain`, `verifyAllChains`).
 *
 * Rechts: Zeitleiste (RPC `evidence_vault_timeline`, RLS) und das Ergebnis
 * der Prüfung. Legal Hold und Behörden-Export bleiben in der Vollansicht.
 *
 * Gleiche Datenschicht wie `/app/evidence-vault` (`evidenceVaultApi`).
 * Mandant aus der Sitzung; Freigabe `evidence.advanced` über die Studio-Spalte.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Archive, Fingerprint, Loader2, Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import { sha256Hex } from '../../../lib/provenance';
import { describeRetention, RETENTION_CLASSES, type RetentionClass } from '../../../lib/evidence/retention';
import { verifyAllChains, type ChainReport } from '../../../../packages/evidence-chain/src/index';
import {
  createSnapshot,
  listSnapshotsForVerification,
  listTimeline,
  type TimelineEntry,
  type VaultError,
} from '../../evidence-vault/evidenceVaultApi';
import { AppStudioLayout } from '../AppStudioLayout';

const hashHex = (input: string) => sha256Hex(new TextEncoder().encode(input));

function vaultErrorText(error: VaultError): string {
  switch (error.kind) {
    case 'forbidden':
      return 'Kein Zugriff auf diesen Workspace.';
    case 'payment_required':
      return 'Evidence Vault (erweitert) ist im aktuellen Plan nicht enthalten.';
    default:
      return error.message;
  }
}

export interface EvidenceVaultStudioProps {
  header: ReactNode;
  tenantId: string;
  compact?: boolean;
  /** Für Tests ersetzbar. */
  api?: {
    createSnapshot: typeof createSnapshot;
    listTimeline: typeof listTimeline;
    listSnapshotsForVerification: typeof listSnapshotsForVerification;
  };
}

const DEFAULT_API = { createSnapshot, listTimeline, listSnapshotsForVerification };

export function EvidenceVaultStudio({ header, tenantId, compact = false, api = DEFAULT_API }: EvidenceVaultStudioProps) {
  const [subjectRef, setSubjectRef] = useState('');
  const [label, setLabel] = useState('');
  const [retention, setRetention] = useState<RetentionClass>('7y');
  const [digest, setDigest] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [timeline, setTimeline] = useState<TimelineEntry[] | null>(null);
  const [timelineError, setTimelineError] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [reports, setReports] = useState<ChainReport[] | null>(null);

  const reload = useCallback(() => {
    api
      .listTimeline(tenantId)
      .then((rows) => {
        setTimeline(rows);
        setTimelineError('');
      })
      .catch((cause) => {
        setTimeline([]);
        setTimelineError(cause instanceof Error ? cause.message : 'Zeitleiste nicht verfügbar.');
      });
  }, [api, tenantId]);

  useEffect(() => {
    reload();
  }, [reload]);

  const onFile = async (file: File | undefined) => {
    setDigest(null);
    setFileName(null);
    if (!file) return;
    setDigest(await sha256Hex(new Uint8Array(await file.arrayBuffer())));
    setFileName(file.name);
  };

  const onSnapshot = async () => {
    if (!subjectRef.trim() || !digest) return;
    setBusy(true);
    setError('');
    setNotice('');
    const result = await api.createSnapshot({
      tenant_id: tenantId,
      subject_ref: subjectRef.trim(),
      content_sha256: digest,
      label: label.trim() || undefined,
      retention_class: retention,
    });
    setBusy(false);
    if (result.kind !== 'ok') {
      setError(vaultErrorText(result));
      return;
    }
    setNotice(
      `Snapshot v${result.data.version} angelegt${result.data.signed ? ' (signiert)' : ''} · Hash ${result.data.event_hash.slice(0, 16)}…`,
    );
    setDigest(null);
    setFileName(null);
    setLabel('');
    setReports(null);
    reload();
  };

  const onVerify = async () => {
    setVerifying(true);
    setError('');
    setReports(null);
    try {
      setReports(await verifyAllChains(await api.listSnapshotsForVerification(tenantId), hashHex));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Prüfung fehlgeschlagen.');
    } finally {
      setVerifying(false);
    }
  };

  const fieldCls =
    'mt-1 block w-full border border-titanium-700 bg-obsidian-800 p-2 text-xs text-titanium-50 placeholder-titanium-600 focus:border-carbon focus:outline-none';

  const assistant = (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-4 sm:p-5">
      <div className="flex items-center gap-2 text-sm font-bold">
        <Archive size={16} className="text-carbon" /> Nachweis ablegen
      </div>
      <label className="text-[11px] text-titanium-500">
        Datei (bleibt im Browser, nur der Hash wird gespeichert)
        <input type="file" onChange={(event) => void onFile(event.target.files?.[0])} className={fieldCls} />
      </label>
      {digest && (
        <p className="break-all font-mono text-[10px] text-titanium-400" data-testid="studio-evidence-digest">
          <Fingerprint size={11} className="mr-1 inline" />
          {fileName}: {digest}
        </p>
      )}
      <label className="text-[11px] text-titanium-500">
        Gegenstand
        <input
          value={subjectRef}
          onChange={(event) => setSubjectRef(event.target.value)}
          placeholder="z. B. dsfa/telefonassistent"
          className={fieldCls}
        />
      </label>
      <label className="text-[11px] text-titanium-500">
        Bezeichnung (optional)
        <input value={label} onChange={(event) => setLabel(event.target.value)} className={fieldCls} />
      </label>
      <label className="text-[11px] text-titanium-500">
        Aufbewahrung
        <select value={retention} onChange={(event) => setRetention(event.target.value as RetentionClass)} className={fieldCls}>
          {RETENTION_CLASSES.map((cls) => (
            <option key={cls} value={cls}>
              {describeRetention(cls)}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        onClick={() => void onSnapshot()}
        disabled={busy || !digest || !subjectRef.trim()}
        className="inline-flex items-center justify-center gap-2 border border-titanium-700 bg-titanium-800 px-3 py-2.5 text-xs font-bold text-titanium-50 disabled:opacity-40"
      >
        {busy ? <Loader2 size={13} className="animate-spin" /> : <Archive size={13} />} Snapshot anlegen
      </button>
      {notice && (
        <p className="text-[11px] text-titanium-300" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="text-xs text-amber-700" role="alert">
          {error}
        </p>
      )}
      <div className="border-t border-titanium-800 pt-3">
        <button
          type="button"
          onClick={() => void onVerify()}
          disabled={verifying}
          className="inline-flex w-full items-center justify-center gap-2 border border-titanium-700 px-3 py-2.5 text-xs font-bold text-titanium-50 disabled:opacity-40"
        >
          {verifying ? <Loader2 size={13} className="animate-spin" /> : <ShieldCheck size={13} />} Integrität prüfen
        </button>
        <p className="mt-2 text-[11px] leading-5 text-titanium-500">
          Rechnet die Hash-Ketten aller Snapshots im Browser nach, unabhängig vom Server.{' '}
          <Link to="/app/evidence-vault" className="underline underline-offset-4 hover:text-titanium-100">
            Legal Hold und Behörden-Export in der Vollansicht
          </Link>
        </p>
      </div>
    </div>
  );

  const preview = (
    <div className="flex flex-1 flex-col gap-4 overflow-auto">
      {reports && (
        <section className="border border-titanium-800 bg-obsidian-900 p-3" data-testid="studio-evidence-verify">
          <div className="text-[11px] font-bold text-titanium-300">Prüfergebnis</div>
          {reports.length === 0 ? (
            <p className="mt-1 text-[11px] text-titanium-500">Keine Snapshots zum Prüfen.</p>
          ) : (
            <ul className="mt-1 space-y-1 text-[11px]">
              {reports.map((report) => (
                <li key={report.subjectRef} className="flex flex-wrap items-center gap-2">
                  {report.ok ? (
                    <ShieldCheck size={12} className="text-emerald-700" />
                  ) : (
                    <ShieldAlert size={12} className="text-red-700" />
                  )}
                  <span className="font-mono text-titanium-200">{report.subjectRef}</span>
                  <span className="text-titanium-500">
                    {report.count} Version{report.count === 1 ? '' : 'en'} · {report.cryptoVerified} kryptografisch geprüft
                    {report.legacy > 0 ? ` · ${report.legacy} ohne Zeitstempel (Altbestand)` : ''}
                  </span>
                  {!report.ok && (
                    <span className="w-full text-red-700">
                      {report.issues.map((issue) => `v${issue.version}: ${issue.detail}`).join(' · ')}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="flex-1 border border-titanium-800 bg-obsidian-900 p-3">
        <div className="text-[11px] font-bold text-titanium-300">Zeitleiste</div>
        {timeline === null ? (
          <p className="mt-2 text-[11px] text-titanium-500">wird geladen …</p>
        ) : timeline.length === 0 ? (
          <p className="mt-2 text-[11px] text-titanium-500" data-testid="studio-evidence-empty">
            {timelineError || 'Noch keine Nachweise in diesem Workspace.'}
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-titanium-800 text-[11px]" data-testid="studio-evidence-timeline">
            {timeline.map((entry) => (
              <li key={entry.id} className="py-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-titanium-200">
                    {entry.subject_ref} · v{entry.version}
                  </span>
                  {entry.label && <span className="text-titanium-400">{entry.label}</span>}
                  {entry.on_hold && (
                    <span className="inline-flex items-center gap-1 text-titanium-300">
                      <Lock size={11} /> Legal Hold
                    </span>
                  )}
                </div>
                <div className="font-mono text-[10px] text-titanium-500">
                  {new Date(entry.created_at).toLocaleString('de-DE')} · {describeRetention(entry.retention_class)} ·{' '}
                  {entry.event_hash.slice(0, 16)}…
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );

  return (
    <AppStudioLayout header={header} assistant={assistant} preview={preview} compact={compact} testId="studio-app-evidence-vault" />
  );
}
