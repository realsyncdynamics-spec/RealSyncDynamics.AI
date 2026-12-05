/**
 * Prompt Maker — genau sieben Hauptfragen zu einem Prompt für Video,
 * Foto & Bild, Landingpage oder Webseite.
 *
 * Erstellungsmodus V1: regelbasiert im Browser, ohne externe API. Optional
 * KI-Überarbeitung über das vorhandene EU-AI-Gateway (Nutzer-JWT + Mandant).
 * Keine dauerhafte Speicherung: Der Entwurf lebt nur im Sitzungszustand.
 */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type Dispatch } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Copy, Download, FileText, Pencil, RefreshCw, Sparkles, Square, Wand2 } from 'lucide-react';
import { useOptionalTenant } from '../../core/access/TenantProvider';
import { getSupabase, isSupabaseConfigured } from '../../lib/supabase';
import { buildPrompt, TARGET_TOOLS, type BuildResult } from './builders';
import {
  conflictsForStep,
  contextFor,
  findConflicts,
  firstIncompleteStep,
  hasUserInput,
  initialState,
  isVisible,
  promptMakerReducer,
  RESULT_STEP,
  summarize,
  SUMMARY_STEP,
  validateStep,
  type PromptMakerAction,
} from './engine';
import { BTN_PRIMARY, BTN_SECONDARY, ConflictList, FieldView, FOCUS_RING } from './PromptMakerFields';
import { DERIVE_RULES, FORMAT_OPTIONS, optionLabel, QUESTION_1, STEPS_BY_FORMAT, TOTAL_QUESTIONS, findField } from './questions';
import { refinePrompt, type RefineOutcome } from './aiRefine';
import { copyText, downloadJson, downloadTxt, promptFileName, specFileName } from './textExport';
import { buildProjectSpec, serializeProjectSpec } from './spec';
import type { ContentLanguage, PromptFormat, PromptMakerState, SharedKey } from './types';

interface ResultState {
  build: BuildResult;
  text: string;
  /** Stand nach der letzten Erzeugung oder übernommenen KI-Überarbeitung. */
  baseText: string;
  origin: 'rules' | 'ai';
  aiModel?: string;
}

type AiState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'proposal'; text: string; model?: string }
  | { status: 'error'; message: string };

const BRAND_COLOR_LABELS: Record<string, string> = { primary: 'Primär', secondary: 'Sekundär', accent: 'Akzent' };

export function formatBrandColors(colors: unknown): string {
  if (!colors || typeof colors !== 'object') return '';
  return Object.entries(colors as Record<string, unknown>)
    .filter(([key, value]) => key in BRAND_COLOR_LABELS && typeof value === 'string' && value.trim())
    .map(([key, value]) => `${BRAND_COLOR_LABELS[key]} ${String(value).trim()}`)
    .join(', ');
}

export function PromptMakerView() {
  const tenant = useOptionalTenant();
  const tenantId = tenant?.activeTenantId ?? null;
  const [state, dispatch] = useReducer(promptMakerReducer, undefined, () => initialState());
  const [showErrors, setShowErrors] = useState(false);
  const [result, setResult] = useState<ResultState | null>(null);
  const [status, setStatus] = useState('');
  const [confirm, setConfirm] = useState<null | 'overwrite' | 'reset'>(null);
  const [instruction, setInstruction] = useState('');
  const [ai, setAi] = useState<AiState>({ status: 'idle' });
  const abortRef = useRef<AbortController | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const resultRef = useRef<HTMLTextAreaElement>(null);
  const brandRef = useRef<Partial<Record<SharedKey, string>>>({});

  // ── Markenangaben nur des aktiven Mandanten (RLS) ──────────────────────
  useEffect(() => {
    if (!tenantId || !isSupabaseConfigured()) return;
    let cancelled = false;
    (async () => {
      try {
        const { data, error } = await getSupabase()
          .from('tenants')
          .select('company_name, brand_colors')
          .eq('id', tenantId)
          .maybeSingle();
        if (cancelled || error || !data) return;
        const values: Partial<Record<SharedKey, string>> = {
          brandName: typeof data.company_name === 'string' ? data.company_name : '',
          brandColors: formatBrandColors(data.brand_colors),
        };
        brandRef.current = values;
        dispatch({ type: 'prefill', values });
      } catch {
        /* Ohne Markenangaben weiter — Felder bleiben leer und editierbar. */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tenantId]);

  // ── Schutz vor versehentlichem Verlust beim Verlassen der Seite ─────────
  const hasWork = hasUserInput(state) || result !== null;
  useEffect(() => {
    if (!hasWork) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [hasWork]);

  // ── Fokus auf die neue Überschrift bei Schrittwechsel ───────────────────
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [state.stepIndex]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const format = state.format;
  const steps = format ? STEPS_BY_FORMAT[format] : [];
  const stepIndex = state.stepIndex;
  const errors = useMemo(() => (stepIndex <= 6 ? validateStep(state, stepIndex) : {}), [state, stepIndex]);
  const stepConflicts = stepIndex >= 1 && stepIndex <= 6 ? conflictsForStep(state, stepIndex + 1) : [];
  const currentBuild = useMemo(() => buildPrompt(state), [state]);
  const stale = result !== null && currentBuild !== null && currentBuild.text !== result.build.text;
  const dirty = result !== null && result.text !== result.baseText;

  const goto = useCallback((index: number) => {
    setShowErrors(false);
    setConfirm(null);
    dispatch({ type: 'goto', stepIndex: index });
  }, []);

  const next = () => {
    const hasErrors = Object.keys(errors).length > 0;
    if (hasErrors || stepConflicts.length > 0) {
      setShowErrors(true);
      setStatus(hasErrors ? 'Bitte prüfe die markierten Angaben.' : 'Bitte löse den Widerspruch, bevor es weitergeht.');
      const firstField = Object.keys(errors)[0];
      if (firstField) {
        const el = document.getElementById(`pm-${firstField.replace(/[^a-zA-Z0-9-]/g, '-')}`)
          ?? document.querySelector<HTMLInputElement>(`[name="pm-${firstField.replace(/[^a-zA-Z0-9-]/g, '-')}"]`)
          ?? document.querySelector<HTMLInputElement>('[name="pm-format"]');
        el?.focus();
      }
      return;
    }
    setStatus('');
    goto(stepIndex + 1);
  };

  const doGenerate = () => {
    const incomplete = firstIncompleteStep(state);
    if (incomplete !== null) {
      setStatus(`Frage ${incomplete + 1} ist noch unvollständig oder widersprüchlich.`);
      dispatch({ type: 'goto', stepIndex: incomplete });
      setShowErrors(true);
      return;
    }
    const build = buildPrompt(state);
    if (!build) return;
    abortRef.current?.abort();
    setAi({ status: 'idle' });
    setResult({ build, text: build.text, baseText: build.text, origin: 'rules' });
    setConfirm(null);
    setStatus('Prompt regelbasiert erstellt.');
    dispatch({ type: 'goto', stepIndex: RESULT_STEP });
  };

  const requestGenerate = () => {
    if (dirty) {
      setConfirm('overwrite');
      return;
    }
    doGenerate();
  };

  const requestReset = () => {
    if (hasWork) {
      setConfirm('reset');
      return;
    }
    doReset();
  };

  const doReset = () => {
    abortRef.current?.abort();
    setResult(null);
    setAi({ status: 'idle' });
    setInstruction('');
    setConfirm(null);
    setShowErrors(false);
    dispatch({ type: 'reset', prefill: brandRef.current });
    setStatus('Neues Projekt gestartet.');
  };

  const onCopy = async (text: string, what = 'Prompt') => {
    const ok = await copyText(text);
    if (ok) {
      setStatus(`${what} kopiert.`);
    } else {
      setStatus('Kopieren nicht möglich. Markiere den Text im Feld und kopiere ihn mit Strg+C bzw. Cmd+C.');
      resultRef.current?.focus();
      resultRef.current?.select();
    }
  };

  const onDownload = () => {
    if (!result || !format) return;
    const ok = downloadTxt(promptFileName(format), result.text);
    setStatus(ok ? 'TXT-Datei (UTF-8) wird heruntergeladen.' : 'Download nicht möglich. Bitte kopiere den Prompt stattdessen.');
  };

  // Maschinenlesbare Projektspezifikation (AP-10). Enthält den regelbasierten
  // Prompt; eine KI-Überarbeitung oder Handbearbeitung bleibt bewusst außen vor,
  // damit die Spezifikation exakt zu den strukturierten Angaben passt.
  const onDownloadSpec = () => {
    if (!result || !format) return;
    if (stale) {
      setStatus('Die Angaben wurden seit dem Erzeugen geändert. Bitte zuerst „Neu erzeugen“, dann die Spezifikation laden.');
      return;
    }
    const now = new Date();
    const spec = buildProjectSpec(state, now);
    if (!spec) {
      setStatus('Projektspezifikation konnte nicht erstellt werden.');
      return;
    }
    const ok = downloadJson(specFileName(format, now), serializeProjectSpec(spec));
    const differs = result.origin !== 'rules' || dirty;
    setStatus(
      !ok
        ? 'Download der Projektspezifikation nicht möglich.'
        : differs
          ? 'Projektspezifikation (JSON) wird heruntergeladen. Sie enthält den regelbasierten Prompt, nicht die überarbeitete Fassung im Textfeld.'
          : 'Projektspezifikation (JSON) wird heruntergeladen.',
    );
  };

  const runAi = async (text: string) => {
    if (!result || !format) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setAi({ status: 'loading' });
    setStatus('KI überarbeitet den Prompt …');
    const outcome: RefineOutcome = await refinePrompt({
      prompt: result.text,
      instruction: text,
      format,
      promptLanguage: state.settings.promptLanguage,
      tenantId,
      signal: controller.signal,
    });
    if (abortRef.current !== controller) return;
    abortRef.current = null;
    if (outcome.ok) {
      setAi({ status: 'proposal', text: outcome.text, model: outcome.model });
      setStatus('Vorschlag der KI liegt vor. Dein Entwurf ist noch unverändert.');
    } else {
      setAi({ status: 'error', message: `${outcome.message} Dein Entwurf ist unverändert.` });
      setStatus(outcome.message);
    }
  };

  const cancelAi = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setAi({ status: 'error', message: 'Abgebrochen. Dein Entwurf ist unverändert.' });
    setStatus('KI-Überarbeitung abgebrochen.');
  };

  const acceptAi = () => {
    if (ai.status !== 'proposal' || !result) return;
    setResult({ ...result, text: ai.text, baseText: ai.text, origin: 'ai', aiModel: ai.model });
    setAi({ status: 'idle' });
    setInstruction('');
    setStatus('KI-Vorschlag übernommen.');
  };

  // ── Darstellung ──────────────────────────────────────────────────────────
  const progressLabel = stepIndex <= 6
    ? `Frage ${stepIndex + 1} von ${TOTAL_QUESTIONS}`
    : stepIndex === SUMMARY_STEP ? 'Zusammenfassung' : 'Ergebnis';
  const modeText = result?.origin === 'ai'
    ? `Regelbasiert erstellt, mit KI überarbeitet${result.aiModel ? ` (${result.aiModel})` : ''} über das EU-AI-Gateway`
    : 'Regelbasiert – ohne externe KI erstellt';

  return (
    <div className="min-h-screen bg-obsidian-950 text-titanium-100">
      <header className="flex min-h-14 flex-wrap items-center gap-3 border-b border-titanium-900 bg-obsidian-900 px-4 py-2">
        <Link to="/app/dashboard" className={`p-1.5 text-titanium-400 hover:bg-obsidian-800 hover:text-titanium-200 ${FOCUS_RING}`} aria-label="Zurück zur Übersicht">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center bg-security-500 text-white" aria-hidden="true">
            <Wand2 className="h-4 w-4" />
          </div>
          <div className="min-w-0 leading-tight">
            <h1 className="font-display text-sm font-bold tracking-tight text-titanium-50">Prompt Maker</h1>
            <p className="text-[11px] text-titanium-400">Sieben Fragen · Video, Bild, Landingpage, Webseite</p>
          </div>
        </div>
        <p className="ml-auto font-mono text-[11px] text-titanium-400">
          Modus: {result ? modeText : 'Regelbasiert (ohne externe KI)'}
        </p>
      </header>

      <main className="mx-auto w-full max-w-3xl space-y-5 px-4 py-6 sm:px-6">
        <p className="sr-only" aria-live="polite" role="status">{status}</p>

        <Progress stepIndex={stepIndex} label={progressLabel} />

        <SettingsPanel state={state} dispatch={dispatch} />

        {stepIndex === 0 && (
          <form className="space-y-4 border border-titanium-900 bg-obsidian-900 p-4 sm:p-5" onSubmit={(e) => { e.preventDefault(); next(); }} noValidate>
            <fieldset className="min-w-0" aria-describedby={showErrors && errors.format ? 'pm-format-error' : undefined}>
              <legend>
                <h2 ref={headingRef} tabIndex={-1} className="font-display text-lg font-semibold text-titanium-50 focus:outline-none">
                  {QUESTION_1}
                </h2>
              </legend>
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {FORMAT_OPTIONS.map((option) => (
                  <FormatCard key={option.value} option={option} checked={format === option.value}
                    onSelect={() => dispatch({ type: 'selectFormat', format: option.value })} />
                ))}
              </div>
              {showErrors && errors.format && <p id="pm-format-error" className="mt-2 text-xs font-medium text-red-400">{errors.format}</p>}
              {format && hasUserInput(state) && Object.entries(state.answersByFormat).some(([f, a]) => f !== format && Object.keys(a).length > 0) && (
                <p className="mt-3 text-xs text-titanium-400">
                  Antworten anderer Formate bleiben gespeichert, fließen aber nicht in diesen Prompt ein. Gemeinsame Angaben wie Zielgruppe und Marke werden übernommen.
                </p>
              )}
            </fieldset>
            <StepNav onBack={undefined} nextLabel="Weiter" />
          </form>
        )}

        {format && stepIndex >= 1 && stepIndex <= 6 && (() => {
          const step = steps[stepIndex - 1];
          const ctx = contextFor(state, format);
          const derive = DERIVE_RULES[format].filter((r) => !r.conflictOnMismatch && step.fields.some((f) => f.id === r.target));
          return (
            <form key={step.id} className="space-y-5 border border-titanium-900 bg-obsidian-900 p-4 sm:p-5" onSubmit={(e) => { e.preventDefault(); next(); }} noValidate>
              <h2 ref={headingRef} tabIndex={-1} className="font-display text-lg font-semibold text-titanium-50 focus:outline-none">
                {step.question}
              </h2>
              {derive.map((rule) => {
                const suggestion = rule.suggest(state.answersByFormat[format][rule.source]);
                const current = state.answersByFormat[format][rule.target];
                if (!suggestion || JSON.stringify(suggestion) === JSON.stringify(current)) return null;
                const field = findField(format, rule.target);
                const sourceLabel = optionLabel(findField(format, rule.source), String(state.answersByFormat[format][rule.source]));
                const suggestionLabel = Array.isArray(suggestion) ? suggestion.map((v) => optionLabel(field, v)).join(', ') : optionLabel(field, suggestion);
                return (
                  <div key={rule.target} className="flex flex-wrap items-center gap-2 border border-titanium-800 bg-obsidian-950 p-3 text-xs text-titanium-300">
                    <span className="min-w-0 break-words">{rule.describe(sourceLabel, suggestionLabel)}</span>
                    <button type="button" className={BTN_SECONDARY} onClick={() => dispatch({ type: 'setValue', fieldId: rule.target, value: suggestion })}>
                      Vorschlag übernehmen
                    </button>
                  </div>
                );
              })}
              {step.fields.filter((f) => isVisible(f, ctx)).map((field) => (
                <FieldView key={field.id} state={state} dispatch={dispatch} field={field} error={showErrors ? errors[field.id] : undefined} />
              ))}
              <ConflictList conflicts={stepConflicts} dispatch={dispatch} />
              <StepNav onBack={() => goto(stepIndex - 1)} nextLabel={stepIndex === 6 ? 'Zur Zusammenfassung' : 'Weiter'} />
            </form>
          );
        })()}

        {format && stepIndex === SUMMARY_STEP && (
          <section className="space-y-4 border border-titanium-900 bg-obsidian-900 p-4 sm:p-5" aria-labelledby="pm-summary-heading">
            <h2 id="pm-summary-heading" ref={headingRef} tabIndex={-1} className="font-display text-lg font-semibold text-titanium-50 focus:outline-none">
              Zusammenfassung vor der Erstellung
            </h2>
            <p className="text-sm text-titanium-300">
              Format: <strong className="text-titanium-50">{FORMAT_OPTIONS.find((o) => o.value === format)?.label}</strong>.{' '}
              Prüfe deine Angaben. Über „Bearbeiten“ springst du zur jeweiligen Frage.
            </p>
            <ConflictList conflicts={findConflicts(state)} dispatch={dispatch} onEdit={(n) => goto(n - 1)} />
            <ol className="space-y-3">
              {summarize(state).map((s) => (
                <li key={s.stepIndex} className="border border-titanium-800 bg-obsidian-950 p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h3 className="min-w-0 text-sm font-semibold text-titanium-50">
                      <span className="font-mono text-[11px] text-titanium-400">FRAGE {s.number}/7 · </span>{s.question}
                    </h3>
                    <button type="button" className={`inline-flex items-center gap-1 text-xs text-security-300 underline-offset-2 hover:underline ${FOCUS_RING}`}
                      onClick={() => goto(s.stepIndex)} aria-label={`Frage ${s.number} bearbeiten`}>
                      <Pencil className="h-3 w-3" aria-hidden="true" /> Bearbeiten
                    </button>
                  </div>
                  <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]">
                    {s.entries.map((e) => (
                      <div key={e.fieldId} className="contents">
                        <dt className="text-titanium-400">{e.label}</dt>
                        <dd className="min-w-0 break-words text-titanium-100">
                          {e.display}
                          {e.prefilled && <span className="ml-2 font-mono text-[10px] uppercase text-titanium-400">aus Branding</span>}
                          {e.assumption && <span className="ml-2 font-mono text-[10px] uppercase text-amber-300">Annahme</span>}
                          {e.open && <span className="ml-2 font-mono text-[10px] uppercase text-amber-300">offen</span>}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </li>
              ))}
            </ol>
            {currentBuild && (currentBuild.assumptions.length > 0 || currentBuild.openFacts.length > 0) && (
              <AssumptionList build={currentBuild} />
            )}
            {confirm === 'overwrite' && (
              <ConfirmBox
                message="Du hast den bisherigen Prompt manuell bearbeitet. Beim Neu-Erzeugen gehen diese Änderungen verloren."
                confirmLabel="Überschreiben und neu erzeugen"
                onConfirm={doGenerate}
                onCancel={() => setConfirm(null)}
              />
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={BTN_SECONDARY} onClick={() => goto(6)}>
                <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Zurück
              </button>
              <button type="button" className={BTN_PRIMARY} onClick={requestGenerate}>
                <Sparkles className="h-4 w-4" aria-hidden="true" /> {result ? 'Prompt neu erzeugen' : 'Prompt erstellen'}
              </button>
              {result && (
                <button type="button" className={BTN_SECONDARY} onClick={() => goto(RESULT_STEP)}>
                  Zum bisherigen Ergebnis
                </button>
              )}
            </div>
          </section>
        )}

        {format && stepIndex === RESULT_STEP && result && (
          <section className="space-y-4 border border-titanium-900 bg-obsidian-900 p-4 sm:p-5" aria-labelledby="pm-result-heading">
            <h2 id="pm-result-heading" ref={headingRef} tabIndex={-1} className="font-display text-lg font-semibold text-titanium-50 focus:outline-none">
              Dein Prompt
            </h2>
            <p className="font-mono text-[11px] text-titanium-400">
              Erstellungsmodus: {modeText}{dirty ? ' · manuell bearbeitet' : ''}
            </p>
            {stale && (
              <div role="status" className="flex flex-wrap items-center gap-2 border border-amber-500/60 bg-amber-500/10 p-3 text-sm">
                <span className="min-w-0 break-words">Deine Angaben oder Einstellungen haben sich seit der Erstellung geändert. Das Ergebnis wurde nicht automatisch ersetzt.</span>
                <button type="button" className={BTN_SECONDARY} onClick={requestGenerate}>
                  <RefreshCw className="h-4 w-4" aria-hidden="true" /> Neu erzeugen
                </button>
              </div>
            )}
            <div>
              <label htmlFor="pm-result" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-titanium-300">
                Prompt (bearbeitbar)
              </label>
              <textarea
                id="pm-result"
                ref={resultRef}
                className="min-h-[22rem] w-full min-w-0 rounded-none border border-titanium-800 bg-obsidian-950 p-3 font-mono text-base sm:text-[13px] leading-relaxed text-titanium-100 focus:border-security-500 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-security-400"
                value={result.text}
                readOnly={ai.status === 'loading'}
                onChange={(e) => setResult({ ...result, text: e.target.value })}
              />
            </div>
            {confirm === 'overwrite' && (
              <ConfirmBox
                message="Du hast den Prompt manuell bearbeitet. Beim Neu-Erzeugen gehen diese Änderungen verloren."
                confirmLabel="Überschreiben und neu erzeugen"
                onConfirm={doGenerate}
                onCancel={() => setConfirm(null)}
              />
            )}
            {confirm === 'reset' && (
              <ConfirmBox
                message="Ein neues Projekt verwirft alle Angaben und den Prompt dieser Sitzung. Kopiere oder lade den Prompt vorher herunter, wenn du ihn behalten willst."
                confirmLabel="Alles verwerfen"
                onConfirm={doReset}
                onCancel={() => setConfirm(null)}
              />
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={BTN_PRIMARY} onClick={() => void onCopy(result.text)}>
                <Copy className="h-4 w-4" aria-hidden="true" /> Prompt kopieren
              </button>
              <button type="button" className={BTN_SECONDARY} onClick={onDownload}>
                <Download className="h-4 w-4" aria-hidden="true" /> Als TXT herunterladen
              </button>
              <button type="button" className={BTN_SECONDARY} onClick={onDownloadSpec}>
                <Download className="h-4 w-4" aria-hidden="true" /> Spezifikation (JSON)
              </button>
              <button type="button" className={BTN_SECONDARY} onClick={() => goto(SUMMARY_STEP)}>
                <Pencil className="h-4 w-4" aria-hidden="true" /> Angaben bearbeiten
              </button>
              <button type="button" className={BTN_SECONDARY} onClick={requestGenerate}>
                <RefreshCw className="h-4 w-4" aria-hidden="true" /> Neu erzeugen
              </button>
              <button type="button" className={BTN_SECONDARY} onClick={requestReset}>
                <FileText className="h-4 w-4" aria-hidden="true" /> Neues Projekt
              </button>
            </div>
            <p className="text-xs text-titanium-400" aria-hidden="true">{status}</p>

            {result.build.negativePrompt && (
              <div className="border border-titanium-800 bg-obsidian-950 p-3">
                <h3 className="text-sm font-semibold text-titanium-50">Negativprompt (Stable Diffusion)</h3>
                <p className="mt-1 break-words font-mono text-[13px] text-titanium-200">{result.build.negativePrompt}</p>
                <button type="button" className={`${BTN_SECONDARY} mt-2`} onClick={() => void onCopy(result.build.negativePrompt!, 'Negativprompt')}>
                  <Copy className="h-4 w-4" aria-hidden="true" /> Negativprompt kopieren
                </button>
              </div>
            )}

            {result.build.scenes.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-titanium-50">Szenenprompts einzeln</h3>
                <p className="text-xs text-titanium-400">Stand der letzten Erzeugung. Manuelle Änderungen oben fließen hier nicht ein.</p>
                <ol className="space-y-2">
                  {result.build.scenes.map((scene) => (
                    <li key={scene.index} className="border border-titanium-800 bg-obsidian-950 p-3">
                      <p className="font-mono text-[11px] text-titanium-400">{scene.title}</p>
                      <p className="mt-1 break-words text-sm text-titanium-100">{scene.prompt}</p>
                      <button type="button" className={`${BTN_SECONDARY} mt-2`} onClick={() => void onCopy(scene.prompt, `Szene ${scene.index}`)}
                        aria-label={`Szene ${scene.index} kopieren`}>
                        <Copy className="h-4 w-4" aria-hidden="true" /> Szene kopieren
                      </button>
                    </li>
                  ))}
                </ol>
              </div>
            )}

            <AssumptionList build={result.build} />

            <div className="space-y-2 border border-titanium-800 bg-obsidian-950 p-3">
              <h3 className="text-sm font-semibold text-titanium-50">Prompt überarbeiten</h3>
              <p className="text-xs text-titanium-400">
                Regelbasiert: Angaben ändern und neu erzeugen – das Ergebnis entsteht dann ehrlich aus den geänderten Antworten.
              </p>
              {tenantId ? (
                <>
                  <label htmlFor="pm-instruction" className="block text-xs font-semibold uppercase tracking-wider text-titanium-300">
                    Änderungsanweisung für die KI
                  </label>
                  <textarea
                    id="pm-instruction"
                    rows={2}
                    maxLength={600}
                    className="w-full min-w-0 rounded-none border border-titanium-800 bg-obsidian-900 px-3 py-2 text-base sm:text-sm text-titanium-100 focus:border-security-500 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-security-400"
                    placeholder="z. B. Mach den Einstieg emotionaler und kürze Szene 3."
                    value={instruction}
                    onChange={(e) => setInstruction(e.target.value)}
                    disabled={ai.status === 'loading'}
                  />
                  <p className="text-[11px] text-titanium-400">
                    Läuft über das EU-AI-Gateway deines Workspace. Kontingent, Freigaben und Protokollierung gelten wie überall in der Plattform.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {ai.status === 'loading' ? (
                      <>
                        <span className="inline-flex items-center gap-2 text-sm text-titanium-300" role="status">
                          <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" /> KI arbeitet …
                        </span>
                        <button type="button" className={BTN_SECONDARY} onClick={cancelAi}>
                          <Square className="h-4 w-4" aria-hidden="true" /> Abbrechen
                        </button>
                      </>
                    ) : (
                      <>
                        <button type="button" className={BTN_PRIMARY} disabled={!instruction.trim()} onClick={() => void runAi(instruction)}>
                          <Sparkles className="h-4 w-4" aria-hidden="true" /> Mit KI überarbeiten
                        </button>
                        <button
                          type="button"
                          className={BTN_SECONDARY}
                          onClick={() => void runAi('Formuliere den Prompt präziser und eindeutiger. Ändere keine Fakten, Platzhalter, Dauern oder Funktionen.')}
                        >
                          <Wand2 className="h-4 w-4" aria-hidden="true" /> Mit KI präzisieren
                        </button>
                      </>
                    )}
                  </div>
                  {ai.status === 'error' && (
                    <p role="alert" className="text-sm font-medium text-red-400">{ai.message}</p>
                  )}
                  {ai.status === 'proposal' && (
                    <div className="space-y-2">
                      <label htmlFor="pm-ai-proposal" className="block text-xs font-semibold uppercase tracking-wider text-titanium-300">
                        Vorschlag der KI{ai.model ? ` (${ai.model})` : ''} – noch nicht übernommen
                      </label>
                      <textarea id="pm-ai-proposal" readOnly rows={10}
                        className="w-full min-w-0 rounded-none border border-security-500/60 bg-obsidian-900 p-3 font-mono text-[13px] text-titanium-100"
                        value={ai.text} />
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className={BTN_PRIMARY} onClick={acceptAi}>Vorschlag übernehmen</button>
                        <button type="button" className={BTN_SECONDARY} onClick={() => { setAi({ status: 'idle' }); setStatus('KI-Vorschlag verworfen.'); }}>
                          Verwerfen
                        </button>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <p className="text-xs text-titanium-300">
                  Freie Änderungsanweisungen brauchen die KI-Verfeinerung. Sie ist nur mit aktivem Workspace verfügbar.
                </p>
              )}
              <button type="button" className={BTN_SECONDARY} onClick={() => goto(SUMMARY_STEP)}>
                <Pencil className="h-4 w-4" aria-hidden="true" /> Angaben ändern
              </button>
            </div>
          </section>
        )}

        {stepIndex !== RESULT_STEP && confirm === 'reset' && (
          <ConfirmBox
            message="Ein neues Projekt verwirft alle Angaben dieser Sitzung."
            confirmLabel="Alles verwerfen"
            onConfirm={doReset}
            onCancel={() => setConfirm(null)}
          />
        )}
        {stepIndex !== RESULT_STEP && hasWork && (
          <button type="button" className={`text-xs text-titanium-400 underline-offset-2 hover:underline ${FOCUS_RING}`} onClick={requestReset}>
            Neues Projekt beginnen
          </button>
        )}
      </main>
    </div>
  );
}

// ── Teilkomponenten ────────────────────────────────────────────────────────

function Progress({ stepIndex, label }: { stepIndex: number; label: string }) {
  return (
    <div>
      <p className="font-mono text-xs uppercase tracking-wider text-titanium-300">{label}</p>
      <ol className="mt-2 grid grid-cols-7 gap-1" aria-label="Fortschritt">
        {Array.from({ length: TOTAL_QUESTIONS }, (_, i) => {
          const done = i < stepIndex;
          const current = i === stepIndex;
          return (
            <li key={i} aria-current={current ? 'step' : undefined}
              className={`h-1.5 ${done ? 'bg-security-500' : current ? 'bg-security-300' : 'bg-titanium-800'}`}>
              <span className="sr-only">Frage {i + 1}{done ? ' erledigt' : current ? ' aktuell' : ''}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function FormatCard(props: { option: (typeof FORMAT_OPTIONS)[number]; checked: boolean; onSelect: () => void }) {
  const id = `pm-format-${props.option.value}`;
  return (
    <div className="min-w-0">
      <input id={id} type="radio" name="pm-format" className="peer sr-only" checked={props.checked} onChange={props.onSelect} />
      <label htmlFor={id}
        className={`block h-full cursor-pointer rounded-none border p-4 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-security-400 ${
          props.checked ? 'border-security-500 bg-security-500/10' : 'border-titanium-800 bg-obsidian-950 hover:border-titanium-600'
        }`}>
        <span className="block font-display text-base font-semibold text-titanium-50">
          {props.checked && <span aria-hidden="true">✓ </span>}{props.option.label}
        </span>
        <span className="mt-1 block text-xs text-titanium-400">{props.option.hint}</span>
      </label>
    </div>
  );
}

function StepNav({ onBack, nextLabel }: { onBack?: () => void; nextLabel: string }) {
  return (
    <div className="flex flex-wrap justify-between gap-2 border-t border-titanium-900 pt-4">
      {onBack ? (
        <button type="button" className={BTN_SECONDARY} onClick={onBack}>
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Zurück
        </button>
      ) : <span />}
      <button type="submit" className={BTN_PRIMARY}>
        {nextLabel} <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

function ConfirmBox(props: { message: string; confirmLabel: string; onConfirm: () => void; onCancel: () => void }) {
  return (
    <div role="alertdialog" aria-label="Bestätigung" className="space-y-2 border border-amber-500/60 bg-amber-500/10 p-3 text-sm">
      <p className="break-words">{props.message}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={BTN_PRIMARY} onClick={props.onConfirm}>{props.confirmLabel}</button>
        <button type="button" className={BTN_SECONDARY} onClick={props.onCancel} autoFocus>Abbrechen</button>
      </div>
    </div>
  );
}

function AssumptionList({ build }: { build: BuildResult }) {
  if (build.assumptions.length === 0 && build.openFacts.length === 0) return null;
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {build.assumptions.length > 0 && (
        <div className="border border-titanium-800 bg-obsidian-950 p-3">
          <h3 className="text-sm font-semibold text-titanium-50">Annahmen</h3>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-xs text-titanium-300">
            {build.assumptions.map((a) => <li key={a} className="break-words">{a}</li>)}
          </ul>
        </div>
      )}
      {build.openFacts.length > 0 && (
        <div className="border border-titanium-800 bg-obsidian-950 p-3">
          <h3 className="text-sm font-semibold text-titanium-50">Offen markiert</h3>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-xs text-titanium-300">
            {Array.from(new Set(build.openFacts)).map((f) => <li key={f} className="break-words">{f}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
}

function SettingsPanel({ state, dispatch }: { state: PromptMakerState; dispatch: Dispatch<PromptMakerAction> }) {
  const format: PromptFormat | null = state.format;
  const tools = format ? TARGET_TOOLS[format] : [];
  const select = 'w-full min-w-0 rounded-none border border-titanium-800 bg-obsidian-950 px-3 py-2 text-base sm:text-sm text-titanium-100 focus:border-security-500 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-security-400';
  return (
    <details className="border border-titanium-900 bg-obsidian-900">
      <summary className={`cursor-pointer px-4 py-2.5 text-sm text-titanium-200 ${FOCUS_RING}`}>
        Einstellungen (optional, keine der sieben Fragen)
      </summary>
      <div className="grid grid-cols-1 gap-4 border-t border-titanium-900 p-4 sm:grid-cols-3">
        <div className="min-w-0">
          <label htmlFor="pm-prompt-language" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-titanium-300">Sprache des Prompts</label>
          <select id="pm-prompt-language" className={select} value={state.settings.promptLanguage}
            onChange={(e) => dispatch({ type: 'settings', patch: { promptLanguage: e.target.value === 'en' ? 'en' : 'de' } })}>
            <option value="de">Deutsch</option>
            <option value="en">Englisch</option>
          </select>
        </div>
        <div className="min-w-0">
          <label htmlFor="pm-content-language" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-titanium-300">Sprache der Inhalte</label>
          <select id="pm-content-language" className={select} value={state.settings.contentLanguage}
            onChange={(e) => dispatch({ type: 'settings', patch: { contentLanguage: e.target.value as ContentLanguage } })}>
            <option value="de">Deutsch</option>
            <option value="en">Englisch</option>
            <option value="fr">Französisch</option>
            <option value="es">Spanisch</option>
            <option value="it">Italienisch</option>
            <option value="other">Andere</option>
          </select>
          {state.settings.contentLanguage === 'other' && (
            <input aria-label="Andere Inhaltssprache" className={`${select} mt-2`} value={state.settings.contentLanguageOther} maxLength={60}
              onChange={(e) => dispatch({ type: 'settings', patch: { contentLanguageOther: e.target.value } })} />
          )}
        </div>
        <div className="min-w-0">
          <label htmlFor="pm-target-tool" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-titanium-300">Zielwerkzeug</label>
          <select id="pm-target-tool" className={select} disabled={!format}
            value={format ? state.settings.targetTool[format] : 'generic'}
            onChange={(e) => format && dispatch({ type: 'targetTool', format, tool: e.target.value })}>
            {(format ? tools : [{ value: 'generic', label: 'Allgemein' }]).map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
          <p className="mt-1 text-[11px] text-titanium-400">
            {format ? tools.find((t) => t.value === state.settings.targetTool[format])?.hint : 'Erst nach der Formatwahl.'}
          </p>
        </div>
      </div>
    </details>
  );
}
