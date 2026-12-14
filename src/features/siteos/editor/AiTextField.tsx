// Textfeld mit optionaler KI-Formulierung (MA-01, Preisrechner-Einleitung).
//
// Der Redakteur schreibt selbst oder lässt aus Stichworten einen Vorschlag
// über `ai-gateway` erzeugen (`op: 'generate'`, Mandant aus dem verifizierten
// Nutzerkontext, Kontingent und Prüfpfad im Gateway). Ein KI-Vorschlag
// setzt `aiDrafted: true`; die Website zeigt dann am Text „KI-formuliert".
// Die Kennzeichnung bleibt auch nach Nachbearbeitung bestehen und entfällt
// nur, wenn der Text verworfen wird — eine Kennzeichnung zu viel ist
// unschädlich, eine fehlende nicht (Art. 50 EU AI Act).

import { createContext, useContext, useState, type ReactElement } from 'react';
import { Loader2, Sparkles, Trash2 } from 'lucide-react';
import { AI_TEXT_LABEL } from '../../../../packages/siteos-core/src/index';

export type AiTextDrafter = (args: { keywords: string }) => Promise<
  { kind: 'ok'; text: string } | { kind: 'error'; code: string; message: string }
>;

/** Vom Gastgeber gesetzt (Workspace mit aktivem Mandanten). Ohne Wert: nur Handeingabe. */
export const AiTextDrafterContext = createContext<AiTextDrafter | null>(null);

export interface AiTextValue {
  text: string;
  aiDrafted: boolean;
}

export function readAiTextValue(value: unknown): AiTextValue {
  if (typeof value === 'object' && value !== null) {
    const v = value as { text?: unknown; aiDrafted?: unknown };
    return { text: typeof v.text === 'string' ? v.text : '', aiDrafted: v.aiDrafted === true };
  }
  return { text: typeof value === 'string' ? value : '', aiDrafted: false };
}

/**
 * Nächster Feldwert nach einer Handeingabe: Ein leerer Text verwirft das
 * Feld samt Kennzeichnung; sonst bleibt `aiDrafted` wie es war.
 */
export function nextAiTextValue(current: AiTextValue, text: string): AiTextValue | null {
  if (text.trim() === '') return null;
  return { text, aiDrafted: current.aiDrafted };
}

export interface AiTextFieldProps {
  value: unknown;
  onChange: (value: AiTextValue | null) => void;
  readOnly?: boolean;
  maxLength: number;
  label: string;
}

export function AiTextField({ value, onChange, readOnly, maxLength, label }: AiTextFieldProps): ReactElement {
  const draft = useContext(AiTextDrafterContext);
  const current = readAiTextValue(value);
  const [keywords, setKeywords] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onDraft(): Promise<void> {
    if (!draft || keywords.trim().length < 3) return;
    setBusy(true);
    setError(null);
    try {
      const result = await draft({ keywords: keywords.trim() });
      if (result.kind === 'ok') onChange({ text: result.text.slice(0, maxLength), aiDrafted: true });
      else setError(result.message);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Die KI-Formulierung ist fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2 text-xs" data-testid="ai-text-field">
      <label className="block">
        <span className="mb-1 block font-medium">{label}</span>
        <textarea
          value={current.text}
          onChange={(e) => onChange(nextAiTextValue(current, e.target.value))}
          maxLength={maxLength}
          rows={3}
          disabled={readOnly || busy}
          className="w-full border border-black/15 p-2"
        />
      </label>
      {current.aiDrafted && (
        <p className="font-mono text-[11px] text-black/60" data-testid="ai-text-label">
          {AI_TEXT_LABEL} — wird auf der Website so gekennzeichnet.
        </p>
      )}

      <label className="block">
        <span className="mb-1 block font-medium">Stichworte für einen KI-Vorschlag (optional)</span>
        <input
          value={keywords}
          onChange={(e) => setKeywords(e.target.value)}
          maxLength={300}
          disabled={readOnly || busy || !draft}
          placeholder="z. B. Malerarbeiten, Innenräume, Fassaden"
          className="w-full border border-black/15 p-2"
        />
      </label>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => void onDraft()}
          disabled={readOnly || busy || !draft || keywords.trim().length < 3}
          className="inline-flex items-center gap-1 bg-[#111827] px-3 py-2 text-white disabled:opacity-40"
        >
          {busy ? <Loader2 size={12} className="animate-spin" aria-hidden /> : <Sparkles size={12} aria-hidden />}
          Mit KI formulieren
        </button>
        {current.text !== '' && (
          <button type="button" onClick={() => onChange(null)} disabled={readOnly || busy} className="inline-flex items-center gap-1 border border-black/15 px-3 py-2 disabled:opacity-40">
            <Trash2 size={12} aria-hidden /> Text verwerfen
          </button>
        )}
      </div>
      {!draft && <p className="text-black/55">KI-Formulierung ist hier nicht verfügbar.</p>}
      {error && <p role="alert" className="text-[#b42318]">{error}</p>}
      <p className="text-black/55">
        Der Vorschlag läuft über das KI-Gateway Ihres Mandanten (Kontingent und Prüfpfad). Er nennt keine Preise;
        die Preisspannen pflegen Sie selbst.
      </p>
    </div>
  );
}
