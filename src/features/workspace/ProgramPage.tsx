// Programmseite im Arbeitsbereich: /app/programme/:program
//
// - Programm verfügbar und freigeschaltet → offenen Task fortsetzen oder neu
//   anlegen, „Programm öffnen“ führt in die vorhandene Oberfläche.
// - Nicht freigeschaltet → Hinweis mit Weg zur Freischaltung, keine Fehlermeldung.
// - In Planung → ehrlicher Hinweis, keine Funktion vorgetäuscht.
// - Kontextübergabe (SYNC Agent v1): Felder aus einem anderen offenen Task
//   auswählen, Vorschau sehen, bestätigen. Erst dann ruft die Seite
//   create_context_handoff (Datenbank prüft alles erneut).
import { VoiceBetaPreview } from './VoiceBetaPreview';
import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { getSupabase, isSupabaseConfigured } from '../../lib/supabase';
import { useTenant } from '../../core/access/TenantProvider';
import {
  WORKSPACE_PRODUCT_LABELS,
  buildHandoffPreview,
  createContextHandoff,
  handoffAllowedFields,
} from '../../core/workspace/handoff';
import { notifyTasksChanged, openOrContinueTask, type WorkspaceTask } from '../../core/workspace/tasks';
import { useWorkspaceTasks } from '../../core/workspace/useWorkspaceTasks';
import { isTaskProduct, programById, programIsAvailable, programStatus, type WorkspaceProgram } from '../../core/workspace/programs';
import type { WorkspaceProduct } from '../../core/workspace/handoff';
import { useNavLock } from '../../components/governance-os/useNavLock';
import { ProgramStatusBadge } from '../../components/governance-os/ProgramStatusBadge';

export function ProgramPage() {
  const { program: programId } = useParams();
  const program = programById(programId);
  if (!program) return <Navigate to="/app/dashboard" replace />;
  return <ProgramView key={program.id} program={program} />;
}

function ProgramView({ program }: { program: WorkspaceProgram }) {
  const { activeTenantId, hasFeature, loading } = useTenant();
  const lockFor = useNavLock();
  const [params] = useSearchParams();
  const status = programStatus(program);
  const available = programIsAvailable(program);
  const lock = program.entitlementKey
    ? lockFor({ route: `/app/programme/${program.id}`, keys: [program.entitlementKey] })
    : { locked: false as const };
  const usable = available && !lock.locked;
  const [taskNote, setTaskNote] = useState<string | null>(null);

  // Programmwechsel = Task öffnen oder fortsetzen (nicht für gesperrte/geplante).
  useEffect(() => {
    if (!usable || !activeTenantId || !isSupabaseConfigured() || params.get('task') || !isTaskProduct(program.id)) return;
    const product: WorkspaceProduct = program.id;
    let cancelled = false;
    void openOrContinueTask(getSupabase(), activeTenantId, product, program.label).then((r) => {
      if (cancelled) return;
      if (r.ok) notifyTasksChanged();
      else if (r.reason === 'error') setTaskNote('Die Aufgabe konnte nicht gespeichert werden. Du kannst trotzdem weiterarbeiten.');
    });
    return () => { cancelled = true; };
  }, [usable, activeTenantId, program.id, program.label, params]);

  return (
    <div className="mx-auto max-w-3xl p-6 space-y-6" data-testid={`program-page-${program.id}`}>
      <header className="space-y-2">
        <div className="flex items-center gap-3">
          <h1 className="text-xl font-semibold text-titanium-50">{program.label}</h1>
          <ProgramStatusBadge status={status} />
        </div>
        <p className="text-sm text-titanium-300">{program.summary}</p>
      </header>

      {status === 'coming-soon' || !program.appRoute ? (
        <section className="border border-titanium-800 p-4 text-sm text-titanium-300" data-testid="program-planned">
          Dieses Programm ist in Planung und noch nicht nutzbar. Es erscheint hier, sobald es verfügbar ist.
        </section>
      ) : program.id === 'voice' && activeTenantId && !loading && hasFeature('beta.voice_preview') && !hasFeature('bots.voice') ? (
        <VoiceBetaPreview key={activeTenantId} />
      ) : lock.locked ? (
        <section className="border border-titanium-800 p-4 space-y-3 text-sm text-titanium-300" data-testid="program-locked">
          <p>{program.label} ist für dein Konto noch nicht freigeschaltet.</p>
          <Link to="/app/billing" className="inline-block border border-[#00B8D4] px-3 py-1.5 text-[#00B8D4]">
            Freischalten
          </Link>
        </section>
      ) : (
        <section className="space-y-3">
          <Link
            to={program.appRoute}
            className="inline-block bg-[#00B8D4] px-4 py-2 text-sm font-medium text-obsidian-950"
            data-testid="program-open"
          >
            {program.label} öffnen
          </Link>
          {taskNote && <p className="text-xs text-titanium-400">{taskNote}</p>}
        </section>
      )}

      {usable && isTaskProduct(program.id) && <HandoffPanel program={program} target={program.id} />}
    </div>
  );
}

function HandoffPanel({ program, target }: { program: WorkspaceProgram; target: WorkspaceProduct }) {
  const { tasks, available } = useWorkspaceTasks();
  const sources = useMemo(
    () => tasks.filter((t) => t.product !== target && handoffAllowedFields(t.product, target).length > 0),
    [tasks, target],
  );
  const [sourceId, setSourceId] = useState<string>('');
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const source: WorkspaceTask | undefined = sources.find((t) => t.id === sourceId) ?? sources[0];
  const preview = source ? buildHandoffPreview(source.context ?? {}, source.product, target) : [];

  useEffect(() => { setSelected(new Set()); setConfirmed(false); setResult(null); }, [source?.id]);

  if (!available || sources.length === 0 || !source) return null;

  const toggle = (field: string) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(field)) next.delete(field); else next.add(field);
    return next;
  });

  return (
    <section className="border border-titanium-800 p-4 space-y-4" aria-labelledby="handoff-title" data-testid="handoff-panel">
      <div>
        <h2 id="handoff-title" className="text-sm font-semibold text-titanium-100">Informationen übernehmen</h2>
        <p className="text-xs text-titanium-400">
          Wähle, welche Angaben aus einer anderen Aufgabe in {program.label} übernommen werden. Nichts wird ohne deine Bestätigung übertragen.
        </p>
      </div>

      {sources.length > 1 && (
        <label className="block text-xs text-titanium-300">
          Aus Aufgabe
          <select
            className="mt-1 block w-full bg-obsidian-900 border border-titanium-800 p-1.5 text-sm"
            value={source.id}
            onChange={(e) => setSourceId(e.target.value)}
          >
            {sources.map((t) => (
              <option key={t.id} value={t.id}>{WORKSPACE_PRODUCT_LABELS[t.product]} – {t.title}</option>
            ))}
          </select>
        </label>
      )}

      <ul className="space-y-1.5" data-testid="handoff-fields">
        {preview.map((f) => (
          <li key={f.field} className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              id={`handoff-${f.field}`}
              disabled={f.state !== 'ok'}
              checked={selected.has(f.field)}
              onChange={() => toggle(f.field)}
              className="mt-1"
            />
            <label htmlFor={`handoff-${f.field}`} className="flex-1">
              <span className="text-titanium-200">{f.label}</span>
              <span className="block text-xs text-titanium-400 break-words">
                {f.state === 'ok' ? f.display : f.state === 'empty' ? '(leer)' : '(nicht übertragbar)'}
              </span>
            </label>
          </li>
        ))}
      </ul>

      <label className="flex items-start gap-2 text-xs text-titanium-300">
        <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} data-testid="handoff-confirm" />
        Ich bestätige, dass diese {selected.size} Angabe(n) aus „{source.title}“ in {program.label} übernommen werden.
      </label>

      <button
        type="button"
        disabled={!confirmed || selected.size === 0 || busy}
        className="border border-[#00B8D4] px-3 py-1.5 text-sm text-[#00B8D4] disabled:opacity-40"
        data-testid="handoff-submit"
        onClick={async () => {
          setBusy(true);
          const r = await createContextHandoff(getSupabase(), {
            sourceTaskId: source.id,
            target,
            fields: [...selected],
            confirmed,
          });
          setBusy(false);
          if (r.ok) {
            notifyTasksChanged();
            setResult({ ok: true, text: 'Übernommen. Eine neue Aufgabe mit diesen Angaben ist geöffnet.' });
            setSelected(new Set());
            setConfirmed(false);
          } else {
            setResult({ ok: false, text: r.message });
          }
        }}
      >
        Übernehmen
      </button>
      {result && (
        <p role="status" className={`text-xs ${result.ok ? 'text-emerald-400' : 'text-red-400'}`}>{result.text}</p>
      )}
    </section>
  );
}
