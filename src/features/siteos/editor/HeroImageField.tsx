// Bildfeld des Hero-Blocks im Block-Editor (M6, Creative Studio Pilot).
//
// Der Redakteur beschreibt ein Bild, der Server erzeugt es über `ai-gateway`
// (`op: 'generate_image'`). Das Feld zeigt das Ergebnis mit demselben
// sichtbaren Hinweis, den die Website ausliefert. Gespeichert wird es mit dem
// nächsten Speichern des Editors — dort prüft `siteos/edit` den Prüfpfad.
//
// Eigene Uploads gibt es bewusst nicht: Für fremde Bilder ist die
// Rechtelage nicht geklärt (siehe siteos-core `media.ts`).

import { createContext, useContext, useState, type ReactElement } from 'react';
import { ImageIcon, Loader2, Trash2 } from 'lucide-react';
import {
  AI_IMAGE_LABEL,
  HERO_MEDIA_RATIOS,
  isGeneratedHeroMedia,
  type GeneratedHeroMedia,
  type HeroMedia,
  type HeroMediaRatio,
} from '../../../../packages/siteos-core/src/index';

export type HeroImageGenerator = (args: { prompt: string; ratio: HeroMediaRatio; alt: string }) => Promise<
  { kind: 'ok'; media: GeneratedHeroMedia } | { kind: 'error'; code: string; message: string }
>;

/** Vom Gastgeber gesetzt (Workspace mit aktivem Mandanten). Ohne Wert: Feld nur lesend. */
export const HeroImageGeneratorContext = createContext<HeroImageGenerator | null>(null);

const RATIO_LABELS: Readonly<Record<HeroMediaRatio, string>> = Object.freeze({
  '16:9': 'Breit (16:9)',
  '4:3': 'Klassisch (4:3)',
  '1:1': 'Quadratisch (1:1)',
});

export interface HeroImageFieldProps {
  value: unknown;
  onChange: (value: HeroMedia) => void;
  readOnly?: boolean;
}

export function HeroImageField({ value, onChange, readOnly }: HeroImageFieldProps): ReactElement {
  const generate = useContext(HeroImageGeneratorContext);
  const current = (typeof value === 'object' && value !== null ? value : null) as Partial<HeroMedia> | null;
  const generated = isGeneratedHeroMedia(current) ? current : null;

  const [prompt, setPrompt] = useState('');
  const [ratio, setRatio] = useState<HeroMediaRatio>(
    current?.ratio && (HERO_MEDIA_RATIOS as readonly string[]).includes(current.ratio) ? current.ratio : '16:9',
  );
  const [alt, setAlt] = useState(generated?.alt ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const disabled = readOnly || busy || !generate;

  async function onGenerate(): Promise<void> {
    if (!generate || prompt.trim().length < 3) return;
    setBusy(true);
    setError(null);
    try {
      const result = await generate({ prompt: prompt.trim(), ratio, alt: alt.trim() });
      if (result.kind === 'ok') onChange(result.media);
      else setError(result.message);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Die Bildgenerierung ist fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  }

  function onRemove(): void {
    onChange({ kind: 'placeholder', alt: generated?.alt ?? '', ratio });
  }

  return (
    <div className="space-y-2 text-xs" data-testid="hero-image-field">
      {generated ? (
        <figure className="m-0">
          <img src={generated.src} alt={generated.alt} width={generated.width} height={generated.height} className="block h-auto w-full border border-black/10" />
          <figcaption className="mt-1 font-mono text-[11px] text-black/60">
            {AI_IMAGE_LABEL} · {generated.provenance.model}
          </figcaption>
        </figure>
      ) : (
        <div className="flex items-center gap-2 border border-dashed border-black/20 p-3 text-black/55">
          <ImageIcon size={14} aria-hidden /> Platzhalter — noch kein Bild.
        </div>
      )}

      <label className="block">
        <span className="mb-1 block font-medium">Bild beschreiben</span>
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          maxLength={1000}
          rows={3}
          disabled={disabled}
          placeholder="z. B. Helle Werkstatt einer Schreinerei, Holzbretter auf der Werkbank, Tageslicht"
          className="w-full border border-black/15 p-2"
        />
      </label>
      <label className="block">
        <span className="mb-1 block font-medium">Alternativtext</span>
        <input
          value={alt}
          onChange={(e) => setAlt(e.target.value)}
          maxLength={160}
          disabled={disabled}
          placeholder="Was zeigt das Bild?"
          className="w-full border border-black/15 p-2"
        />
      </label>
      <label className="block">
        <span className="mb-1 block font-medium">Format</span>
        <select value={ratio} onChange={(e) => setRatio(e.target.value as HeroMediaRatio)} disabled={disabled} className="w-full border border-black/15 p-2">
          {HERO_MEDIA_RATIOS.map((r) => <option key={r} value={r}>{RATIO_LABELS[r]}</option>)}
        </select>
      </label>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => void onGenerate()}
          disabled={disabled || prompt.trim().length < 3}
          className="inline-flex items-center gap-1 bg-[#111827] px-3 py-2 text-white disabled:opacity-40"
        >
          {busy ? <Loader2 size={12} className="animate-spin" aria-hidden /> : <ImageIcon size={12} aria-hidden />}
          {generated ? 'Neues Bild erzeugen' : 'Bild erzeugen'}
        </button>
        {generated && (
          <button type="button" onClick={onRemove} disabled={readOnly || busy} className="inline-flex items-center gap-1 border border-black/15 px-3 py-2 disabled:opacity-40">
            <Trash2 size={12} aria-hidden /> Entfernen
          </button>
        )}
      </div>

      {!generate && <p className="text-black/55">Bildgenerierung ist hier nicht verfügbar.</p>}
      {error && <p role="alert" className="text-[#b42318]">{error}</p>}
      <p className="text-black/55">
        Das Bild wird auf der Website als „{AI_IMAGE_LABEL}“ gekennzeichnet und trägt die Herkunftsangabe maschinenlesbar in der Datei.
        Übernommen wird es beim Speichern.
      </p>
    </div>
  );
}
