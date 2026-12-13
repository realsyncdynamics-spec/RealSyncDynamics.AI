// Farbfeld der 3D-Bühne im Block-Editor.
//
// Leer heißt „Farbe der Vorlage" — so wechseln Farben mit der Welt, bis ein
// Redakteur sie bewusst setzt. Eingaben außer `#rrggbb` verwirft der Server
// (`sanitizeScene3dColor`); unlesbare Textfarben ersetzt der Renderer durch
// eine lesbare (Kontrast 4.5:1).

import { useId, useState, type ReactElement } from 'react';

const HEX6 = /^#[0-9a-fA-F]{6}$/;

export interface ColorFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  readOnly?: boolean;
}

export function ColorField({ label, value, onChange, readOnly }: ColorFieldProps): ReactElement {
  const id = useId();
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  // Von außen geändert (Rückgängig, Weltwechsel): Entwurf nachziehen.
  if (value !== seen) {
    setSeen(value);
    setDraft(value);
  }
  const valid = HEX6.test(value);

  function commit(next: string): void {
    setDraft(next);
    const trimmed = next.trim();
    if (trimmed === '' || HEX6.test(trimmed)) onChange(trimmed.toLowerCase());
  }

  return (
    <div className="space-y-1 text-xs" data-testid="scene3d-color-field">
      <label htmlFor={id} className="block font-mono text-[11px] uppercase tracking-wider text-black/70">
        {label}
      </label>
      <div className="flex items-center gap-2">
        <input
          type="color"
          aria-label={`${label} wählen`}
          value={valid ? value : '#808080'}
          disabled={readOnly}
          onChange={(e) => commit(e.target.value)}
          className="h-8 w-10 cursor-pointer border border-black/20 bg-white p-0"
        />
        <input
          id={id}
          type="text"
          inputMode="text"
          placeholder="Vorlage"
          value={draft}
          disabled={readOnly}
          maxLength={7}
          onChange={(e) => commit(e.target.value)}
          className="w-full border border-black/20 px-2 py-1 font-mono"
        />
        <button
          type="button"
          disabled={readOnly || value === ''}
          onClick={() => commit('')}
          className="border border-black/20 px-2 py-1 font-mono text-[11px] disabled:opacity-40"
        >
          Vorlage
        </button>
      </div>
      {!valid && value === '' ? <p className="m-0 text-[11px] text-black/60">Farbe der gewählten Welt.</p> : null}
    </div>
  );
}
