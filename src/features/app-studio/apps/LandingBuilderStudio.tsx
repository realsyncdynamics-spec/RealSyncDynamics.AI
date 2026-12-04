/**
 * Landingpage Builder im App Studio.
 *
 * Keine eigene Engine: dieselbe Build-Sitzung wie `/build`
 * (`features/siteos/buildSession`: startBuild → applyInstruction,
 * resumeBuild). Damit ist es auch derselbe Entwurf — was hier geändert wird,
 * zeigt `/build` ebenso.
 *
 * Der Assistent ist regelbasiert (`packages/siteos-core` refineBlueprint),
 * kein KI-Modell. Verstandene und abgelehnte Anweisungen werden im Verlauf so
 * angezeigt, wie die Engine sie meldet.
 *
 * Übernehmen in den Workspace und Veröffentlichen bleiben in den
 * bestehenden Flächen (`/app/siteos/claim`, Publish-Gate) — das Studio
 * täuscht keinen eigenen Publish vor.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, Wand2 } from 'lucide-react';
import { renderSite } from '../../../../packages/siteos-core/src/index';
import { SandboxedPreviewFrame } from '../../../components/preview/SandboxedPreviewFrame';
import {
  applyInstruction,
  resumeBuild,
  startBuild,
  type BuildState,
  type BuildStep,
} from '../../siteos/buildSession';
import { AppStudioLayout } from '../AppStudioLayout';
import { consumeBuildHandoff } from '../workspace/buildHandoff';

const QUICK_ACTIONS: readonly string[] = [
  'Mach den Hero größer.',
  'Füge ein Kontaktformular hinzu.',
  'Füge eine Referenzseite hinzu.',
];

export interface LandingBuilderStudioProps {
  header: ReactNode;
  compact?: boolean;
  handoff?: { token: string; tenantId: string; userId: string };
}

export function LandingBuilderStudio({ header, compact = false, handoff }: LandingBuilderStudioProps) {
  const [state, setState] = useState<BuildState | null>(null);
  const [log, setLog] = useState<BuildStep[]>([]);
  const [draft, setDraft] = useState('');
  const [path, setPath] = useState('/');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const resumedRef = useRef(false);

  const adopt = useCallback((next: BuildState) => {
    setState(next);
    setPath((current) => (next.blueprint.pages.some((page) => page.path === current) ? current : '/'));
  }, []);

  const run = useCallback(async (task: () => Promise<void>, fallback: string) => {
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : fallback);
    } finally {
      setBusy(false);
    }
  }, []);

  // Laufenden Entwurf derselben Build-Sitzung wieder aufnehmen.
  useEffect(() => {
    if (resumedRef.current) return;
    resumedRef.current = true;
    if (handoff) {
      const text = consumeBuildHandoff(handoff.token, handoff.tenantId, handoff.userId);
      if (text === null) setError('Die Aufgabenübergabe ist abgelaufen oder gehört nicht zu diesem Workspace. Bitte beschreiben Sie die neue Aufgabe erneut.');
      else setDraft(text);
      // New task: never resume an unrelated browser-global build session.
      // Execution still requires the explicit Website erzeugen action.
      return;
    }
    void run(async () => {
      const resumed = await resumeBuild();
      if (resumed) adopt(resumed);
    }, 'Der letzte Entwurf konnte nicht geladen werden.');
  }, [adopt, run, handoff]);

  const html = useMemo(() => {
    if (!state) return '';
    const pages = renderSite(state.blueprint, { presentation: 'showcase' });
    return pages.find((page) => page.path === path)?.html ?? pages[0]?.html ?? '';
  }, [state, path]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = draft.trim();
    if (!state) {
      if (text.length < 10) {
        setError('Bitte beschreiben Sie in einem Satz, was entstehen soll.');
        return;
      }
      setDraft('');
      void run(async () => adopt(await startBuild(text, null)), 'Die Website konnte nicht erzeugt werden.');
      return;
    }
    if (!text) return;
    sendInstruction(text);
  };

  const sendInstruction = (text: string) => {
    if (!state) return;
    setDraft('');
    void run(async () => {
      const { state: next, step } = await applyInstruction(state, text);
      setLog((entries) => [...entries, step].slice(-20));
      adopt(next);
    }, 'Die Änderung konnte nicht angewendet werden.');
  };

  const assistant = (
    <div className="flex min-h-0 flex-1 flex-col p-4 sm:p-5">
      <div className="flex items-center gap-2 text-sm font-bold">
        <Wand2 size={16} className="text-[#e4cfa2]" /> Assistent
      </div>
      <p className="mt-1 text-xs leading-5 text-titanium-400">
        {state
          ? 'Anweisung auf Deutsch. Änderungen aktualisieren denselben Entwurf wie unter /build.'
          : 'Beschreiben Sie Ihre Website auf Deutsch. Daraus entstehen Seitenplan und Vorschau.'}
      </p>

      <ol className="mt-4 flex-1 space-y-2 overflow-auto" data-testid="studio-chat-log" aria-live="polite">
        {log.map((step, index) => (
          <li key={`${step.at}-${index}`}className="border border-titanium-800 bg-obsidian-900 p-2 text-[11px] leading-5">
            <div className="text-titanium-100">{step.instruction}</div>
            <div className="font-mono text-[10px] text-titanium-500">
              {step.understood
                ? `${step.changes.length} Änderung${step.changes.length === 1 ? '' : 'en'}`
                : 'nicht verstanden — keine Änderung'}
              {step.refusals.length > 0 && ` · abgelehnt: ${step.refusals.join('; ')}`}
            </div>
          </li>
        ))}
      </ol>

      {state && (
        <div className="mt-3 flex flex-wrap gap-2">
          {QUICK_ACTIONS.map((action) => (
            <button
              key={action}
              type="button"
              disabled={busy}
              onClick={() => sendInstruction(action)}
              className="border border-titanium-800 px-2 py-1 text-[11px] text-titanium-300 hover:border-titanium-600 disabled:opacity-40"
            >
              {action}
            </button>
          ))}
        </div>
      )}

      <form onSubmit={submit} className="mt-3">
        <label htmlFor="studio-landing-input" className="sr-only">
          {state ? 'Änderungswunsch' : 'Beschreibung der Website'}
        </label>
        <textarea
          id="studio-landing-input"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          rows={3}
          placeholder={state ? 'z. B. Mach den Hero größer.' : 'z. B. Website für einen Elektrobetrieb in Kassel mit Referenzen.'}
          className="w-full resize-none border border-titanium-700 bg-obsidian-800 p-3 text-xs text-titanium-50 placeholder-titanium-600 focus:border-[#e4cfa2]/60 focus:outline-none"
        />
        <button
          type="submit"
          disabled={!draft.trim() || busy}
          className="mt-2 w-full border border-titanium-700 bg-titanium-800 px-3 py-2.5 text-xs font-bold text-titanium-50 disabled:opacity-40"
        >
          {state ? 'Änderung anwenden' : 'Website erzeugen'}
        </button>
      </form>
      {error && (
        <p className="mt-2 text-xs text-amber-400" role="alert">
          {error}
        </p>
      )}
    </div>
  );

  const preview = state ? (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {state.blueprint.pages.map((page) => (
          <button
            key={page.path}
            type="button"
            onClick={() => setPath(page.path)}
            aria-pressed={path === page.path}
            className={`border px-2.5 py-1 text-[11px] ${
              path === page.path
                ? 'border-[#e4cfa2]/50 bg-[#e4cfa2]/10 text-titanium-50'
                : 'border-titanium-800 text-titanium-400 hover:border-titanium-600'
            }`}
          >
            {page.title}
          </button>
        ))}
        <span className="ml-auto font-mono text-[10px] uppercase tracking-widest text-titanium-500">
          Vorschau · kein Live-Deploy
        </span>
      </div>
      <div className="flex min-h-[60vh] flex-1 justify-center overflow-auto border border-titanium-800 bg-obsidian-900 p-3">
        <div className="w-full overflow-hidden bg-white shadow-2xl">
          <SandboxedPreviewFrame
            title={`Vorschau ${state.blueprint.name} — ${path}`}
            html={html}
            className="h-[70vh] w-full border-0"
          />
        </div>
      </div>
      <p className="mt-3 text-[11px] leading-5 text-titanium-400">
        {state.session.mode === 'server'
          ? 'Der Entwurf ist serverseitig gespeichert und gehört noch keinem Workspace.'
          : 'Der Entwurf liegt nur in diesem Browser und kann nicht übernommen werden.'}{' '}
        <Link to="/build?kind=website" className="underline underline-offset-4 hover:text-titanium-100">
          Übernehmen und Veröffentlichen in der Vollansicht
        </Link>
      </p>
    </>
  ) : (
    <div
      className="flex min-h-[60vh] flex-1 items-center justify-center border border-titanium-800 bg-obsidian-900 p-6 text-center text-xs text-titanium-500"
      data-testid="studio-preview-empty"
    >
      {busy ? (
        <span className="inline-flex items-center gap-2">
          <Loader2 size={13} className="animate-spin" /> Entwurf wird geladen …
        </span>
      ) : (
        'Noch kein Entwurf. Beschreiben Sie links, was entstehen soll.'
      )}
    </div>
  );

  return (
    <AppStudioLayout
      header={header}
      assistant={assistant}
      preview={preview}
      compact={compact}
      testId="studio-app-landing-builder"
    />
  );
}
