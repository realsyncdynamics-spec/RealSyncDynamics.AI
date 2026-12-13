// SYNC-Eingabefeld unten in der Mitte — bleibt auf jeder Dashboard-Seite
// stehen, auch wenn links ein Programm geöffnet ist (Festlegung 07.12.2026).
//
// Ein Feld, vier Modi (AP-GS-01, 13.12.2026): Chat, Research, Agent, Build.
// Was jeder Modus beim Senden tut, steht in syncModes.ts. Kein eigener
// Modellaufruf: Chat geht über ASSISTANT_PROMPT_EVENT an den vorhandenen
// Assistenten rechts, der über den Gateway-Pfad antwortet und vorher seine
// Hinweise zeigt. So entsteht kein zweiter, ungeprüfter KI-Weg.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUp, Mic, MicOff } from 'lucide-react';
import {
  ASSISTANT_PROMPT_EVENT,
  SYNC_OPEN_SECTION_EVENT,
  type SyncOpenSectionDetail,
} from './assistantPrompt';
import {
  DEFAULT_SYNC_MODE,
  SYNC_MODES,
  SYNC_MODE_STATUS_LABEL,
  clearsInput,
  isSyncVoiceInputEnabled,
  resolveSyncIntent,
  syncModeAvailable,
  syncModeDef,
  syncModeStatus,
  type SyncMode,
} from './syncModes';
import { createRecognition, microphoneAllowed, type BrowserSpeechRecognition } from '../../lib/company-voice/speech';
import { OS_FOCUS_RING } from './osChrome';

export const SYNC_COMPOSER_MAX_CHARS = 4000;

export function SyncComposer() {
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [mode, setMode] = useState<SyncMode>(DEFAULT_SYNC_MODE);
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const trimmed = text.trim();
  const def = syncModeDef(mode);
  const available = syncModeAvailable(mode);
  // Agent braucht keinen Text: Senden öffnet nur die Aktionen.
  const canSend = available && (mode === 'agent' || trimmed.length > 0);

  const [voiceSupported] = useState(
    () => isSyncVoiceInputEnabled() && typeof window !== 'undefined' && microphoneAllowed() && createRecognition() !== null,
  );

  useEffect(() => () => recognitionRef.current?.abort(), []);

  function submit(e: FormEvent) {
    e.preventDefault();
    const intent = resolveSyncIntent(mode, text, SYNC_COMPOSER_MAX_CHARS);
    switch (intent.type) {
      case 'assistant':
        window.dispatchEvent(new CustomEvent(ASSISTANT_PROMPT_EVENT, { detail: intent.detail }));
        break;
      case 'open-actions': {
        const detail: SyncOpenSectionDetail = { section: 'actions' };
        window.dispatchEvent(new CustomEvent(SYNC_OPEN_SECTION_EVENT, { detail }));
        break;
      }
      case 'navigate':
        navigate(intent.to, { state: intent.state });
        break;
      case 'blocked':
        return;
    }
    if (clearsInput(intent)) setText('');
  }

  function toggleVoice() {
    if (listening) {
      recognitionRef.current?.stop();
      return;
    }
    const recognition = createRecognition();
    if (!recognition) return;
    const base = text.trim() ? `${text.trim()} ` : '';
    recognition.onresult = (event) => {
      let spoken = '';
      for (let i = 0; i < event.results.length; i += 1) spoken += event.results[i]![0].transcript;
      setText(`${base}${spoken}`.slice(0, SYNC_COMPOSER_MAX_CHARS));
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    setListening(true);
    recognition.start();
  }

  return (
    <form
      onSubmit={submit}
      className="shrink-0 border-t border-titanium-800 bg-obsidian-950 px-4 py-3"
      data-testid="sync-composer"
      data-mode={mode}
      aria-label="SYNC fragen"
    >
      <div className="mx-auto max-w-3xl">
        <div
          role="group"
          aria-label="SYNC-Modus"
          className="mb-2 flex gap-px overflow-x-auto"
          data-testid="sync-composer-modes"
        >
          {SYNC_MODES.map((m) => {
            const status = syncModeStatus(m.id);
            const tag = SYNC_MODE_STATUS_LABEL[status];
            const selectable = syncModeAvailable(m.id);
            const active = m.id === mode;
            return (
              <button
                key={m.id}
                type="button"
                aria-pressed={active}
                disabled={!selectable}
                onClick={() => setMode(m.id)}
                data-testid={`sync-mode-${m.id}`}
                className={`shrink-0 border px-3 py-1 font-mono text-[11px] uppercase tracking-widest transition-colors ${OS_FOCUS_RING} ${
                  active
                    ? 'border-[var(--color-rs-cyan)] bg-obsidian-900 text-titanium-100'
                    : 'border-titanium-800 bg-obsidian-950 text-titanium-400 hover:text-titanium-100'
                } disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:text-titanium-400`}
              >
                {m.label}
                {tag && <span className="ml-2 text-[9px] text-titanium-500">{tag}</span>}
              </button>
            );
          })}
        </div>

        <div className="flex items-end gap-2 border border-titanium-700 bg-obsidian-900 px-3 py-2 focus-within:border-[var(--color-rs-cyan)]">
          <label htmlFor="sync-composer-input" className="sr-only">Was soll SYNC für dich tun?</label>
          <textarea
            id="sync-composer-input"
            rows={1}
            maxLength={SYNC_COMPOSER_MAX_CHARS}
            value={text}
            disabled={!available}
            aria-describedby="sync-composer-hint"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder={def.placeholder}
            className="flex-1 resize-none bg-transparent text-sm text-titanium-100 placeholder:text-titanium-500 outline-none max-h-40"
          />
          {voiceSupported && (
            <button
              type="button"
              onClick={toggleVoice}
              aria-pressed={listening}
              aria-label={listening ? 'Spracheingabe beenden' : 'Spracheingabe starten'}
              className={`shrink-0 border border-titanium-700 p-1.5 text-titanium-300 hover:text-titanium-100 ${OS_FOCUS_RING}`}
              data-testid="sync-composer-voice"
            >
              {listening ? <MicOff className="h-4 w-4" aria-hidden="true" /> : <Mic className="h-4 w-4" aria-hidden="true" />}
            </button>
          )}
          <button
            type="submit"
            disabled={!canSend}
            aria-label={mode === 'agent' ? 'Aktionen öffnen' : mode === 'build' ? 'Im Build Studio öffnen' : 'An SYNC senden'}
            className="shrink-0 bg-[var(--color-rs-cyan)] p-1.5 text-obsidian-950 disabled:opacity-40"
            data-testid="sync-composer-send"
          >
            <ArrowUp className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <p id="sync-composer-hint" className="mt-1 text-[11px] text-titanium-500" data-testid="sync-composer-hint">
          {def.hint}
        </p>
      </div>
    </form>
  );
}
