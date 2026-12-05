/**
 * App Builder im App Studio (ADR 0012, Phase 3).
 *
 * Keine eigene Engine: derselbe Weg wie `/builder/:slug/code`
 * (`features/app-builder`): Governance-Gate (`classifyPrompt`) →
 * AI Gateway `feature: app_builder_code` (Stream, keine Browser-Keys) →
 * bolt-Parser/`BoltEngine` → sandboxed srcDoc-Vorschau aus
 * `lib/preview-sandbox` (kein same-origin, kein Netzwerk).
 *
 * Bewusst NICHT im Studio: Speichern/Versionen (`siteos/code-persist`).
 * Ein Lauf hier lebt nur in dieser Sitzung; die Oberfläche sagt das und
 * verweist auf die Vollansicht. Nichts wird vorgetäuscht.
 *
 * Mandant ausschließlich aus der Sitzung (`tenantId`-Prop von
 * AppStudioPage, die ihn aus `useTenant()` liest).
 */
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, ShieldOff, Square, Wand2 } from 'lucide-react';
import { BoltEngine } from '../../app-builder/bolt/engine';
import { htmlFromFiles, sandboxTokens } from '../../app-builder/bolt/preview';
import { classifyPrompt } from '../../app-builder/bolt/governance-gate';
import { generateViaRealSyncGatewayStream } from '../../app-builder/gateway';
import type { EngineRunResult, GovernanceContext } from '../../app-builder/bolt/types';
import { useSupabaseAuth } from '../../supabase/SupabaseAuthContext';
import { AppStudioLayout } from '../AppStudioLayout';

const GATE_PROBE =
  '<boltArtifact title="gate"><boltAction type="file" filePath="index.html">held</boltAction></boltArtifact>';

interface Turn {
  prompt: string;
  outcome: string;
  at: string;
}

export interface AppBuilderStudioProps {
  header: ReactNode;
  tenantId: string;
  /** Spalten-Entscheidung der Studio-Seite (Entitlement `siteos.builder`). */
  entitled: boolean;
  compact?: boolean;
}

export function AppBuilderStudio({ header, tenantId, entitled, compact = false }: AppBuilderStudioProps) {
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
  const [result, setResult] = useState<EngineRunResult | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);

  useEffect(() => {
    engineRef.current?.setCtx(ctx);
  }, [ctx]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const files = useMemo(() => Object.values(result?.snapshot.files ?? {}), [result]);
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
        const res = await engine.ingest(`m-${Date.now()}`, GATE_PROBE, prompt);
        setResult(res);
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
      setResult(res);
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
        <Wand2 size={16} className="text-[#e4cfa2]" /> Assistent
      </div>
      <p className="mt-1 text-xs leading-5 text-titanium-400">
        Auftrag auf Deutsch. Jeder Auftrag läuft durch das Governance-Gate; Dateien entstehen nur nach Freigabe.
      </p>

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
          className="w-full resize-none border border-titanium-700 bg-obsidian-800 p-3 text-xs text-titanium-50 placeholder-titanium-600 focus:border-[#e4cfa2]/60 focus:outline-none"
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
        Ergebnisse im Studio gelten nur für diese Sitzung und werden nicht gespeichert.{' '}
        <Link to="/build?kind=web_app" className="underline underline-offset-4 hover:text-titanium-100">
          Speichern und Versionen in der Vollansicht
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
