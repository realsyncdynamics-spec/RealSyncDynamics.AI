/**
 * App Builder im App Studio (ADR 0012, Phase 3).
 *
 * Keine eigene Engine: derselbe Weg wie `/builder/:slug/code`
 * (`features/app-builder`): Governance-Gate (`classifyPrompt`) →
 * AI Gateway `feature: app_builder_code` (Stream, keine Browser-Keys) →
 * bolt-Parser/`BoltEngine` → sandboxed srcDoc-Vorschau aus
 * `lib/preview-sandbox` (kein same-origin, kein Netzwerk).
 *
 * Speichern und Laden über dieselbe Projektspeicherung wie die Vollansicht
 * (`persist/persist-api` → `siteos/code-persist`, Tabelle
 * `app_builder_projects`): JWT aus der Sitzung, Mandant wird serverseitig
 * gegen die Mitgliedschaft geprüft, jede Speicherung ist eine Version.
 * Ist der Endpunkt nicht erreichbar, sagt die Fläche das — gespeichert ist
 * dann nichts.
 *
 * Mandant ausschließlich aus der Sitzung (`tenantId`-Prop von
 * AppStudioPage, die ihn aus `useTenant()` liest).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { FolderOpen, Loader2, Save, ShieldOff, Square, Wand2 } from 'lucide-react';
import { BoltEngine } from '../../app-builder/bolt/engine';
import { htmlFromFiles, sandboxTokens } from '../../app-builder/bolt/preview';
import { classifyPrompt } from '../../app-builder/bolt/governance-gate';
import { generateViaRealSyncGatewayStream } from '../../app-builder/gateway';
import type { FileRecord, GovernanceContext } from '../../app-builder/bolt/types';
import { filesFromRecords } from '../../app-builder/bolt/project-store';
import {
  listBuilderProjects,
  loadBuilderProject,
  saveBuilderProject,
} from '../../app-builder/persist/persist-api';
import type { ProjectListItem } from '../../app-builder/persist/contract';
import { useSupabaseAuth } from '../../supabase/SupabaseAuthContext';
import { AppStudioLayout } from '../AppStudioLayout';

const GATE_PROBE =
  '<boltArtifact title="gate"><boltAction type="file" filePath="index.html">held</boltAction></boltArtifact>';

interface Turn {
  prompt: string;
  outcome: string;
  at: string;
}

const DEFAULT_PERSIST = { listBuilderProjects, loadBuilderProject, saveBuilderProject };

function slugify(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'projekt';
}

export interface AppBuilderStudioProps {
  header: ReactNode;
  tenantId: string;
  /** Spalten-Entscheidung der Studio-Seite (Entitlement `siteos.builder`). */
  entitled: boolean;
  compact?: boolean;
  /** Für Tests ersetzbar; Standard ist `siteos/code-persist`. */
  persist?: typeof DEFAULT_PERSIST;
}

export function AppBuilderStudio({
  header,
  tenantId,
  entitled,
  compact = false,
  persist = DEFAULT_PERSIST,
}: AppBuilderStudioProps) {
  const { isAuthenticated, user } = useSupabaseAuth();
  const ctx: GovernanceContext = useMemo(
    () => ({
      tenantId,
      sessionId: user?.id ?? 'session',
      actorId: user?.id ?? 'actor',
      tenantVerified: tenantId.length > 0,
      authenticated: Boolean(isAuthenticated),
      entitlementBuilder: entitled,
    }),
    [tenantId, user?.id, isAuthenticated, entitled],
  );

  const engineRef = useRef<BoltEngine | null>(null);
  if (!engineRef.current) engineRef.current = new BoltEngine(ctx);
  const abortRef = useRef<AbortController | null>(null);

  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [files, setFiles] = useState<FileRecord[]>([]);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [projects, setProjects] = useState<ProjectListItem[] | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const [persistNote, setPersistNote] = useState('');
  const [persistBlocked, setPersistBlocked] = useState(false);

  useEffect(() => {
    engineRef.current?.setCtx(ctx);
  }, [ctx]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const refreshProjects = useCallback(() => {
    void persist.listBuilderProjects(tenantId).then((res) => {
      if (res.kind === 'ok') {
        setProjects(res.data);
        setPersistBlocked(false);
      } else {
        setProjects([]);
        setPersistBlocked(true);
        setPersistNote(res.message);
      }
    });
  }, [persist, tenantId]);

  useEffect(() => {
    refreshProjects();
  }, [refreshProjects]);

  const syncFiles = () => setFiles(engineRef.current?.store.list() ?? []);

  const openProject = async (id: string) => {
    const engine = engineRef.current;
    if (!engine || busy) return;
    setPersistNote('');
    if (id === '') {
      engine.store.clear();
      setProjectId(null);
      setTitle('');
      setTurns([]);
      syncFiles();
      return;
    }
    const res = await persist.loadBuilderProject(tenantId, id);
    if (res.kind !== 'ok') {
      setPersistNote(res.message);
      return;
    }
    engine.setCtx(ctx);
    await engine.hydrate(res.data.files);
    setProjectId(res.data.id);
    setTitle(res.data.title);
    setTurns([]);
    syncFiles();
    setPersistNote(`Version ${res.data.version} geladen.`);
  };

  const save = async () => {
    const engine = engineRef.current;
    if (!engine || files.length === 0) return;
    const name = title.trim() || 'Unbenanntes Projekt';
    setSaving(true);
    setPersistNote('');
    const snapshot = await engine.store.snapshot();
    const res = await persist.saveBuilderProject(tenantId, {
      ...(projectId ? { id: projectId } : {}),
      slug: slugify(name),
      title: name,
      files: filesFromRecords(engine.store.list()),
      merkle: snapshot.merkle,
      audit: engine.audit.slice(-80),
      messages: turns.flatMap((t) => [
        { role: 'user' as const, text: t.prompt, at: t.at },
        { role: 'assistant' as const, text: t.outcome, at: t.at },
      ]).slice(-24),
    });
    setSaving(false);
    if (res.kind !== 'ok') {
      setPersistNote(`Nicht gespeichert: ${res.message}`);
      return;
    }
    setProjectId(res.data.id);
    setTitle(res.data.title);
    setPersistNote(res.data.unchanged ? 'Keine Änderung seit der letzten Version.' : `Version ${res.data.version} gespeichert.`);
    refreshProjects();
  };

  const previewHtml = useMemo(() => (files.length ? htmlFromFiles(files, 'interactive') : ''), [files]);

  const record = (prompt: string, outcome: string) =>
    setTurns((all) => [...all, { prompt, outcome, at: new Date().toISOString() }].slice(-20));

  async function run(prompt: string) {
    const engine = engineRef.current;
    if (busy || !engine) return;
    const ac = new AbortController();
    abortRef.current = ac;
    setBusy(true);
    setError('');
    try {
      engine.setCtx(ctx);
      const risk = classifyPrompt(prompt);
      const gated =
        !ctx.authenticated || !ctx.tenantVerified || !ctx.entitlementBuilder || risk === 'high' || risk === 'unacceptable';
      if (gated) {
        // Gleiches Verhalten wie die Vollansicht: Gate geschlossen, kein Modellaufruf.
        await engine.ingest(`m-${Date.now()}`, GATE_PROBE, prompt);
        syncFiles();
        record(prompt, 'Gate geschlossen — kein Modellaufruf.');
        return;
      }
      const currentFiles = engine.store.list().map((f) => ({ path: f.path, content: f.content }));
      const gen = await generateViaRealSyncGatewayStream(
        { prompt, tenantId: ctx.tenantId, files: currentFiles, riskClass: risk },
        () => undefined,
        ac.signal,
      );
      if (!gen.ok) {
        setError(gen.error);
        record(prompt, 'Fehlgeschlagen — nichts geschrieben.');
        return;
      }
      const res = await engine.ingest(`m-${Date.now()}`, gen.text, prompt);
      syncFiles();
      const done = res.runs.filter((r) => r.status === 'complete').length;
      const held = res.runs.filter((r) => r.gate.decision === 'require_approval').length;
      const blocked = res.runs.filter((r) => r.gate.decision === 'block').length;
      record(
        prompt,
        `${done} Datei-Aktion${done === 1 ? '' : 'en'} ausgeführt` +
          (held ? ` · ${held} wartet auf Freigabe` : '') +
          (blocked || res.blocked ? ` · ${blocked || 1} blockiert` : ''),
      );
    } catch (cause) {
      if (!ac.signal.aborted) {
        setError(cause instanceof Error ? cause.message : String(cause));
      }
    } finally {
      if (abortRef.current === ac) abortRef.current = null;
      setBusy(false);
    }
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = draft.trim();
    if (text.length < 3) {
      setError('Bitte beschreiben Sie, was gebaut werden soll.');
      return;
    }
    setDraft('');
    void run(text);
  };

  const assistant = (
    <div className="flex min-h-0 flex-1 flex-col p-4 sm:p-5">
      <div className="flex items-center gap-2 text-sm font-bold">
        <Wand2 size={16} className="text-carbon" /> Assistent
      </div>
      <p className="mt-1 text-xs leading-5 text-titanium-400">
        Auftrag auf Deutsch. Jeder Auftrag läuft durch das Governance-Gate; Dateien entstehen nur nach Freigabe.
      </p>

      <div className="mt-3 flex flex-col gap-2 border-t border-titanium-800 pt-3" data-testid="studio-appbuilder-project">
        <label className="text-[11px] text-titanium-500">
          <span className="inline-flex items-center gap-1">
            <FolderOpen size={11} /> Projekt
          </span>
          <select
            value={projectId ?? ''}
            onChange={(event) => void openProject(event.target.value)}
            disabled={busy || persistBlocked || projects === null}
            className="mt-1 block w-full border border-titanium-700 bg-obsidian-800 p-2 text-xs text-titanium-50 disabled:opacity-50"
          >
            <option value="">Neues Projekt</option>
            {(projects ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.title} · v{p.version}
              </option>
            ))}
          </select>
        </label>
        <div className="flex gap-2">
          <label htmlFor="studio-appbuilder-title" className="sr-only">
            Projektname
          </label>
          <input
            id="studio-appbuilder-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Projektname"
            className="min-w-0 flex-1 border border-titanium-700 bg-obsidian-800 p-2 text-xs text-titanium-50 placeholder-titanium-600 focus:border-carbon focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving || busy || persistBlocked || files.length === 0}
            className="inline-flex items-center gap-1 border border-titanium-700 bg-titanium-800 px-3 text-xs font-bold text-titanium-50 disabled:opacity-40"
          >
            {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Speichern
          </button>
        </div>
        {persistNote && (
          <p className="text-[11px] text-titanium-400" role="status" data-testid="studio-appbuilder-persist-note">
            {persistNote}
          </p>
        )}
      </div>

      <ol className="mt-4 flex-1 space-y-2 overflow-auto" data-testid="studio-chat-log" aria-live="polite">
        {turns.map((turn, index) => (
          <li key={`${turn.at}-${index}`} className="border border-titanium-800 bg-obsidian-900 p-2 text-[11px] leading-5">
            <div className="text-titanium-100">{turn.prompt}</div>
            <div className="font-mono text-[10px] text-titanium-500">{turn.outcome}</div>
          </li>
        ))}
      </ol>

      <form onSubmit={submit} className="mt-3">
        <label htmlFor="studio-appbuilder-input" className="sr-only">
          Auftrag an den App Builder
        </label>
        <textarea
          id="studio-appbuilder-input"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          rows={3}
          placeholder="z. B. Einfache Terminanfrage-Seite mit Formular für einen Malerbetrieb."
          className="w-full resize-none border border-titanium-700 bg-obsidian-800 p-3 text-xs text-titanium-50 placeholder-titanium-600 focus:border-carbon focus:outline-none"
        />
        {busy ? (
          <button
            type="button"
            onClick={() => abortRef.current?.abort()}
            className="mt-2 inline-flex w-full items-center justify-center gap-2 border border-titanium-700 px-3 py-2.5 text-xs font-bold text-titanium-50"
          >
            <Square size={12} /> Abbrechen
          </button>
        ) : (
          <button
            type="submit"
            disabled={!draft.trim()}
            className="mt-2 w-full border border-titanium-700 bg-titanium-800 px-3 py-2.5 text-xs font-bold text-titanium-50 disabled:opacity-40"
          >
            Auftrag ausführen
          </button>
        )}
      </form>
      {error && (
        <p className="mt-2 text-xs text-amber-400" role="alert">
          {error}
        </p>
      )}
    </div>
  );

  const preview = (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-widest text-titanium-500">
        <span>Vorschau · {files.length} Datei{files.length === 1 ? '' : 'en'} · kein Live-Deploy</span>
        {busy && (
          <span className="inline-flex items-center gap-1 normal-case tracking-normal">
            <Loader2 size={12} className="animate-spin" /> Gateway läuft …
          </span>
        )}
      </div>
      {previewHtml ? (
        <iframe
          title="App-Builder-Vorschau"
          srcDoc={previewHtml}
          sandbox={sandboxTokens('interactive')}
          referrerPolicy="no-referrer"
          allow=""
          className="h-[70vh] w-full border border-titanium-800 bg-white"
          data-testid="studio-appbuilder-frame"
        />
      ) : (
        <div
          className="flex min-h-[60vh] flex-1 flex-col items-center justify-center border border-titanium-800 bg-obsidian-900 p-6 text-center text-xs text-titanium-500"
          data-testid="studio-preview-empty"
        >
          <ShieldOff size={18} className="mb-2" />
          Noch keine Vorschau. Dateien entstehen nur nach Gate-Freigabe.
        </div>
      )}
      <p className="mt-3 text-[11px] leading-5 text-titanium-400" data-testid="studio-appbuilder-persistence">
        {persistBlocked
          ? 'Speichern ist gerade nicht möglich — Ergebnisse gelten nur für diese Sitzung.'
          : 'Gespeichert wird erst mit „Speichern“, jede Speicherung ist eine neue Version im Workspace.'}{' '}
        <Link to="/build?kind=web_app" className="underline underline-offset-4 hover:text-titanium-100">
          Vollansicht
        </Link>
      </p>
    </>
  );

  return (
    <AppStudioLayout
      header={header}
      assistant={assistant}
      preview={preview}
      compact={compact}
      testId="studio-app-app-builder"
    />
  );
}
