import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Inbox } from 'lucide-react';
import { AuthGate } from '../kodee/connections/AuthGate';
import { useTenant } from '../../core/access/TenantProvider';
import { Button } from '../../enterprise-os/components/Button';
import {
  deleteSiteInquiry,
  getSiteInquiryRetentionStatus,
  listAllSiteInquiries,
  listSiteInboxProjects,
  listSiteInquiries,
  setSiteInboxEnabled,
  setSiteInboxRetention,
  type SiteInboxProject,
  type SiteInquiry,
  type SiteInquiryRetentionStatus,
} from './api';
import {
  DEFAULT_RETENTION_DAYS,
  RETENTION_OPTIONS,
  exportFileName,
  inquiriesToCsv,
  inquiriesToJson,
} from './export';

/**
 * /app/anfragen — Anfragen-Inbox für SYNC Pages (P1-01, Status `preview`).
 *
 * Zeigt Anfragen aus Formularen veröffentlichter Seiten des aktiven
 * Mandanten. Lesen entscheidet RLS (Mitglieder), Schalten des Eingangs je
 * Seite und Löschen einzelner Anfragen nur Owner/Admin (RLS; die Oberfläche
 * blendet die Knöpfe sonst aus).
 * Eine E-Mail-Benachrichtigung gibt es noch nicht (Mailweg offen).
 *
 * Löschkonzept (P1-09): Frist je Eingang (30/60/90/180/365 Tage, nur
 * Owner/Admin), Export als CSV/JSON (nur Owner/Admin). „Automatische
 * Löschung aktiv“ steht nur da, wenn `site_inquiry_retention_status()` den
 * eingeplanten Job meldet.
 */
export function SiteInboxView() {
  return <AuthGate>{() => <SiteInboxInner />}</AuthGate>;
}

function fmt(ts: string | null): string {
  if (!ts) return '—';
  try { return new Date(ts).toLocaleString('de-DE'); } catch { return ts; }
}

function downloadText(content: string, fileName: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function retentionNote(status: SiteInquiryRetentionStatus | null): string {
  if (!status?.autoPurgeScheduled) return 'automatische Löschung wird mit Inbetriebnahme aktiviert';
  return 'automatische Löschung täglich aktiv';
}

function useAsync<T>(loader: () => Promise<T>, key: string): { data: T | null; loading: boolean; error: string | null; reload: () => void } {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(() => {
    setLoading(true); setError(null);
    loader().then(setData).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e))).finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => { run(); }, [run]);
  return { data, loading, error, reload: run };
}

export function SiteInboxInner() {
  const { activeTenantId, tenants } = useTenant();
  const role = tenants.find((t) => t.tenantId === activeTenantId)?.role ?? null;
  const canManage = role === 'owner' || role === 'admin';

  return (
    <div className="min-h-screen bg-obsidian-950 text-titanium-100">
      <header className="flex h-14 items-center justify-between border-b border-titanium-900 bg-obsidian-900 px-4">
        <div className="flex items-center gap-3">
          <Link to="/app/websites" aria-label="Zurück zu Websites" className="p-1.5 text-titanium-400 hover:bg-obsidian-800 hover:text-titanium-200">
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="flex items-center gap-2.5">
            <Inbox className="h-4 w-4 text-security-400" aria-hidden="true" />
            <h1 className="font-display text-sm font-semibold tracking-tight text-titanium-50">Anfragen</h1>
            <span className="border border-titanium-700 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-titanium-400">Vorschau</span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-8 px-4 py-6 sm:px-6">
        {!activeTenantId ? (
          <p className="font-mono text-xs text-titanium-500">Kein Mandant ausgewählt.</p>
        ) : (
          <>
            <InquiryList tenantId={activeTenantId} canManage={canManage} />
            <ProjectBindings tenantId={activeTenantId} canManage={canManage} />
          </>
        )}
      </main>
    </div>
  );
}

function InquiryList({ tenantId, canManage }: { tenantId: string; canManage: boolean }) {
  const { data, loading, error, reload } = useAsync<SiteInquiry[]>(() => listSiteInquiries(tenantId), tenantId);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const { data: retention } = useAsync<SiteInquiryRetentionStatus>(getSiteInquiryRetentionStatus, 'retention-status');
  const [exporting, setExporting] = useState<'csv' | 'json' | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  async function runExport(format: 'csv' | 'json') {
    setExporting(format); setExportError(null);
    try {
      const rows = await listAllSiteInquiries(tenantId);
      const now = new Date();
      if (format === 'csv') {
        downloadText(inquiriesToCsv(rows), exportFileName('csv', now), 'text/csv;charset=utf-8');
      } else {
        downloadText(inquiriesToJson(rows, { tenantId, exportedAt: now.toISOString() }), exportFileName('json', now), 'application/json');
      }
    } catch (e) {
      setExportError(e instanceof Error ? e.message : String(e));
    } finally {
      setExporting(null);
    }
  }

  async function remove(id: string) {
    setDeleting(id); setDeleteError(null);
    try {
      await deleteSiteInquiry(tenantId, id);
      setConfirmId(null);
      reload();
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : String(e));
    } finally {
      setDeleting(null);
    }
  }

  return (
    <section aria-labelledby="anfragen-liste">
      <div className="mb-3 flex items-center justify-between">
        <h2 id="anfragen-liste" className="font-mono text-[11px] uppercase tracking-wider text-titanium-400">Eingegangene Anfragen</h2>
        <div className="flex flex-wrap items-center gap-2">
          {canManage && (
            <>
              <Button size="sm" variant="ghost" disabled={exporting !== null} onClick={() => runExport('csv')}>
                {exporting === 'csv' ? 'Exportiere…' : 'Export CSV'}
              </Button>
              <Button size="sm" variant="ghost" disabled={exporting !== null} onClick={() => runExport('json')}>
                {exporting === 'json' ? 'Exportiere…' : 'Export JSON'}
              </Button>
            </>
          )}
          <Button size="sm" variant="ghost" onClick={reload}>Neu laden</Button>
        </div>
      </div>
      {exportError && <ErrorBox msg={`Export fehlgeschlagen: ${exportError}`} />}
      {deleteError && <ErrorBox msg={`Anfrage nicht gelöscht: ${deleteError}`} />}
      {loading ? (
        <p className="font-mono text-xs text-titanium-500">Lade…</p>
      ) : error ? (
        <ErrorBox msg={`Anfragen konnten nicht geladen werden: ${error}`} />
      ) : !data || data.length === 0 ? (
        <EmptyBox msg="Noch keine Anfragen. Sobald ein Besucher ein Formular einer veröffentlichten Seite mit aktivem Eingang absendet, erscheint die Anfrage hier." />
      ) : (
        <ul className="space-y-2">
          {data.map((q) => (
            <li key={q.id} className="border border-titanium-800 px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-titanium-100">{q.contact_name ?? q.contact_email ?? q.contact_phone ?? 'Ohne Namen'}</p>
                <span className="font-mono text-[10px] text-titanium-500">
                  {q.form_kind === 'booking' ? 'Terminwunsch' : 'Kontakt'} · {fmt(q.created_at)}
                </span>
              </div>
              <p className="font-mono text-[10px] text-titanium-500">
                {[q.contact_email, q.contact_phone].filter(Boolean).join(' · ') || '—'}
              </p>
              {q.preferred_slot && <p className="mt-1 text-xs text-titanium-300">Wunschtermin: {q.preferred_slot}</p>}
              {q.message && <p className="mt-2 whitespace-pre-wrap text-sm text-titanium-200">{q.message}</p>}
              {Object.entries(q.extra_fields ?? {}).map(([k, v]) => (
                <p key={k} className="mt-1 text-xs text-titanium-300"><span className="font-mono text-titanium-500">{k}:</span> {v}</p>
              ))}
              <p className="mt-2 font-mono text-[9px] uppercase tracking-wider text-titanium-600">
                Einwilligung: {q.consent_at ? fmt(q.consent_at) : 'nicht verlangt'} · Löschfrist: {fmt(q.delete_after)} ({retentionNote(retention)})
              </p>
              {canManage && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {confirmId === q.id ? (
                    <>
                      <span className="text-xs text-titanium-300">Diese Anfrage endgültig löschen?</span>
                      <Button size="sm" variant="danger" disabled={deleting === q.id} onClick={() => remove(q.id)}>
                        {deleting === q.id ? 'Lösche…' : 'Endgültig löschen'}
                      </Button>
                      <Button size="sm" variant="ghost" disabled={deleting === q.id} onClick={() => setConfirmId(null)}>Abbrechen</Button>
                    </>
                  ) : (
                    <Button size="sm" variant="ghost" onClick={() => { setDeleteError(null); setConfirmId(q.id); }}>Löschen</Button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ProjectBindings({ tenantId, canManage }: { tenantId: string; canManage: boolean }) {
  const { data, loading, error, reload } = useAsync<SiteInboxProject[]>(() => listSiteInboxProjects(tenantId), tenantId);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [pendingRetention, setPendingRetention] = useState<{ projectId: string; days: number } | null>(null);

  async function changeRetention(p: SiteInboxProject, days: number) {
    if (!p.binding) return;
    setBusy(p.id); setActionError(null);
    try {
      await setSiteInboxRetention(tenantId, p.binding.id, days);
      setPendingRetention(null);
      reload();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  function requestRetention(p: SiteInboxProject, days: number) {
    const current = p.binding?.retention_days ?? DEFAULT_RETENTION_DAYS;
    if (days === current) return;
    if (days < current) {
      // Verkürzen wirkt ab Eingang auch auf Bestand — erst bestätigen lassen.
      setPendingRetention({ projectId: p.id, days });
      return;
    }
    void changeRetention(p, days);
  }

  async function toggle(p: SiteInboxProject, enabled: boolean) {
    setBusy(p.id); setActionError(null);
    try {
      await setSiteInboxEnabled(tenantId, p, enabled);
      reload();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="anfragen-eingang">
      <h2 id="anfragen-eingang" className="mb-1 font-mono text-[11px] uppercase tracking-wider text-titanium-400">Formular-Eingang je Seite</h2>
      <p className="mb-3 text-xs text-titanium-500">
        Ein Eingang nimmt nur Anfragen an, wenn er eingeschaltet und die Seite live ist. Nach dem ersten Einrichten
        muss die Seite neu veröffentlicht werden, damit das Formular den Eingang kennt. Die Aufbewahrungsfrist gilt
        ab Eingang jeder Anfrage — auch für bereits gespeicherte Anfragen dieses Eingangs.
      </p>
      {actionError && <ErrorBox msg={`Änderung nicht gespeichert: ${actionError}`} />}
      {loading ? (
        <p className="font-mono text-xs text-titanium-500">Lade…</p>
      ) : error ? (
        <ErrorBox msg={`Seiten konnten nicht geladen werden: ${error}`} />
      ) : !data || data.length === 0 ? (
        <EmptyBox msg="Noch keine Website-Projekte vorhanden." />
      ) : (
        <ul className="space-y-1">
          {data.map((p) => {
            const enabled = p.binding?.enabled ?? false;
            return (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 border border-titanium-800 px-4 py-2">
                <div>
                  <p className="text-sm text-titanium-100">{p.name}</p>
                  <p className="font-mono text-[10px] uppercase tracking-wider text-titanium-500">
                    Seite: {p.status} · Eingang: {p.binding ? (enabled ? 'an' : 'aus') : 'nicht eingerichtet'}
                    {p.binding && ` · Frist: ${p.binding.retention_days ?? DEFAULT_RETENTION_DAYS} Tage`}
                  </p>
                </div>
                {canManage && (
                  <div className="flex flex-wrap items-center gap-2">
                    {p.binding && p.binding.retention_days !== null && (
                      <label className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-titanium-400">
                        Aufbewahrung
                        <select
                          aria-label={`Aufbewahrungsfrist für ${p.name}`}
                          className="border border-titanium-700 bg-obsidian-900 px-1.5 py-1 font-mono text-xs text-titanium-100"
                          value={p.binding.retention_days}
                          disabled={busy === p.id}
                          onChange={(e) => requestRetention(p, Number(e.target.value))}
                        >
                          {RETENTION_OPTIONS.map((d) => (
                            <option key={d} value={d}>{d} Tage{d === DEFAULT_RETENTION_DAYS ? ' (Standard)' : ''}</option>
                          ))}
                        </select>
                      </label>
                    )}
                    <Button size="sm" variant="secondary" disabled={busy === p.id} onClick={() => toggle(p, !enabled)}>
                      {enabled ? 'Ausschalten' : p.binding ? 'Einschalten' : 'Einrichten und einschalten'}
                    </Button>
                  </div>
                )}
                {pendingRetention?.projectId === p.id && (
                  <div className="flex w-full flex-wrap items-center gap-2 border-t border-titanium-800 pt-2">
                    <span className="text-xs text-titanium-300">
                      Frist auf {pendingRetention.days} Tage verkürzen? Anfragen dieses Eingangs, die älter sind, werden beim
                      nächsten Löschlauf endgültig gelöscht.
                    </span>
                    <Button size="sm" variant="danger" disabled={busy === p.id} onClick={() => changeRetention(p, pendingRetention.days)}>
                      Frist verkürzen
                    </Button>
                    <Button size="sm" variant="ghost" disabled={busy === p.id} onClick={() => setPendingRetention(null)}>Abbrechen</Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function ErrorBox({ msg }: { msg: string }) {
  return <p role="alert" className="border border-red-500/40 bg-red-500/5 px-3 py-2 font-mono text-xs text-red-300">{msg}</p>;
}

function EmptyBox({ msg }: { msg: string }) {
  return <p className="border border-dashed border-titanium-800 px-4 py-6 text-center text-xs text-titanium-500">{msg}</p>;
}
