// SYNC-Eingabefeld unten in der Mitte — bleibt auf jeder Dashboard-Seite
// stehen, auch wenn links ein Programm geöffnet ist (Festlegung 07.12.2026,
// Vorbild ChatGPT/Grok/Perplexity).
//
// v1 ohne eigenen Modellaufruf: Der Text geht über ASSISTANT_PROMPT_EVENT an den
// vorhandenen Assistenten rechts (GovernanceChatSidebar), der über den
// Gateway-Pfad antwortet und vorher seine Hinweise zeigt. So entsteht kein
// zweiter, ungeprüfter KI-Weg.
import { useState, type FormEvent } from 'react';
import { ArrowUp } from 'lucide-react';
import { ASSISTANT_PROMPT_EVENT, type AssistantPromptDetail } from './assistantPrompt';

export const SYNC_COMPOSER_MAX_CHARS = 4000;

export function SyncComposer() {
  const [text, setText] = useState('');
  const trimmed = text.trim();

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!trimmed) return;
    const detail: AssistantPromptDetail = { prompt: trimmed.slice(0, SYNC_COMPOSER_MAX_CHARS) };
    window.dispatchEvent(new CustomEvent(ASSISTANT_PROMPT_EVENT, { detail }));
    setText('');
  }

  return (
    <form
      onSubmit={submit}
      className="shrink-0 border-t border-titanium-800 bg-obsidian-950 px-4 py-3"
      data-testid="sync-composer"
      aria-label="SYNC fragen"
    >
      <div className="mx-auto flex max-w-3xl items-end gap-2 border border-titanium-700 bg-obsidian-900 px-3 py-2 focus-within:border-[var(--color-rs-cyan)]">
        <label htmlFor="sync-composer-input" className="sr-only">Was soll SYNC für dich tun?</label>
        <textarea
          id="sync-composer-input"
          rows={1}
          maxLength={SYNC_COMPOSER_MAX_CHARS}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
          placeholder="Was soll SYNC für dich tun? Zum Beispiel: Bau mir eine Landingpage für meinen Handwerksbetrieb."
          className="flex-1 resize-none bg-transparent text-sm text-titanium-100 placeholder:text-titanium-500 outline-none max-h-40"
        />
        <button
          type="submit"
          disabled={!trimmed}
          aria-label="An SYNC senden"
          className="shrink-0 bg-[var(--color-rs-cyan)] p-1.5 text-obsidian-950 disabled:opacity-40"
          data-testid="sync-composer-send"
        >
          <ArrowUp className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </form>
  );
}
