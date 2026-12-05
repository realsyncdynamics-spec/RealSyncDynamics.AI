/**
 * Prompt Maker: maschinenlesbare Projektspezifikation (AP-10).
 *
 * Neben dem natürlichsprachlichen Prompt entsteht ein versioniertes JSON-Dokument,
 * das andere Werkzeuge (App Builder, Medien-Generatoren, Agenten) ohne Textparsing
 * lesen können. Die Spezifikation enthält nur, was der Nutzer angegeben hat, und
 * markiert Annahmen und offene Fakten ausdrücklich. Kein Netzwerk, keine KI-Kosten.
 *
 * `tenant_id` und Nutzerdaten gehören bewusst nicht in die Spezifikation. Der
 * Mandant kommt beim Empfänger immer aus der Sitzung.
 */
import { buildPrompt, type ScenePrompt } from './builders';
import { activeValues, displayValue } from './engine';
import { STEPS_BY_FORMAT } from './questions';
import {
  CUSTOM,
  SUGGEST,
  type ContentLanguage,
  type PromptFormat,
  type PromptLanguage,
  type PromptMakerState,
  type SharedKey,
} from './types';

export const PROJECT_SPEC_SCHEMA = 'realsync.prompt-maker.project-spec' as const;
export const PROJECT_SPEC_VERSION = 1 as const;

/** Formate, die der vorhandene Builder (`/build?kind=…`) als Projektart kennt. */
const BUILDER_KIND: Partial<Record<PromptFormat, 'landing' | 'website'>> = {
  landing: 'landing',
  website: 'website',
};

export type SpecFieldStatus = 'answered' | 'assumption' | 'open' | 'empty';

export interface SpecField {
  id: string;
  label: string;
  kind: 'single' | 'multi' | 'text';
  /** Rohwerte: Options-Werte bzw. der eingegebene Text. `__custom`/`__suggest` bleiben erkennbar. */
  values: string[];
  /** Freitext zu „Eigene Angabe“, sonst leer. */
  custom: string;
  /** Lesbare Fassung wie in der Zusammenfassung. */
  display: string;
  status: SpecFieldStatus;
}

export interface SpecStep {
  number: number;
  question: string;
  fields: SpecField[];
}

export interface ProjectSpecV1 {
  schema: typeof PROJECT_SPEC_SCHEMA;
  version: typeof PROJECT_SPEC_VERSION;
  generatedAt: string;
  format: PromptFormat;
  /** `build` = an den App/Website-Builder übergebbar, `media` = Prompt für ein Medienwerkzeug. */
  target:
    | { kind: 'build'; builderKind: 'landing' | 'website'; route: string }
    | { kind: 'media' };
  language: { prompt: PromptLanguage; content: ContentLanguage; contentOther: string };
  targetTool: string;
  shared: Partial<Record<SharedKey, string>>;
  steps: SpecStep[];
  prompt: { text: string; negativePrompt: string | null; scenes: ScenePrompt[] };
  assumptions: string[];
  openFacts: string[];
  /** `true`, wenn kein Geschäftsfakt offen ist. Annahmen sind erlaubt und ausgewiesen. */
  complete: boolean;
}

const SHARED_KEYS: readonly SharedKey[] = ['audience', 'brandName', 'offer', 'brandColors', 'references'];

function rawValues(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string');
  if (typeof value === 'string' && value.trim()) return [value.trim()];
  return [];
}

/**
 * Baut die Spezifikation aus dem aktuellen Zustand. `null`, solange kein Format
 * gewählt ist. `now` ist injizierbar, damit Tests deterministisch bleiben.
 */
export function buildProjectSpec(state: PromptMakerState, now: Date = new Date()): ProjectSpecV1 | null {
  const format = state.format;
  if (!format) return null;
  const build = buildPrompt(state);
  if (!build) return null;

  const values = activeValues(state);
  const steps: SpecStep[] = STEPS_BY_FORMAT[format].map((step) => ({
    number: step.number,
    question: step.question,
    fields: step.fields
      .filter((f) => values.has(f.id))
      .map((f) => {
        const entry = values.get(f.id)!;
        const raw = rawValues(entry.value);
        const { display, assumption } = displayValue(entry);
        const isOpen = entry.open && raw.length === 0;
        const status: SpecFieldStatus = isOpen
          ? 'open'
          : raw.length === 0
            ? 'empty'
            : assumption || raw.includes(SUGGEST)
              ? 'assumption'
              : 'answered';
        return {
          id: f.id,
          label: f.label,
          kind: f.kind,
          values: raw,
          custom: raw.includes(CUSTOM) ? entry.custom.trim() : '',
          display,
          status,
        };
      }),
  }));

  const shared: Partial<Record<SharedKey, string>> = {};
  for (const key of SHARED_KEYS) {
    const v = state.shared[key]?.trim();
    if (v) shared[key] = v;
  }

  const builderKind = BUILDER_KIND[format];
  return {
    schema: PROJECT_SPEC_SCHEMA,
    version: PROJECT_SPEC_VERSION,
    generatedAt: now.toISOString(),
    format,
    target: builderKind
      ? { kind: 'build', builderKind, route: `/build?kind=${builderKind}` }
      : { kind: 'media' },
    language: {
      prompt: state.settings.promptLanguage,
      content: state.settings.contentLanguage,
      contentOther: state.settings.contentLanguage === 'other' ? state.settings.contentLanguageOther.trim() : '',
    },
    targetTool: state.settings.targetTool[format],
    shared,
    steps,
    prompt: { text: build.text, negativePrompt: build.negativePrompt, scenes: build.scenes },
    assumptions: [...build.assumptions],
    openFacts: [...build.openFacts],
    complete: build.openFacts.length === 0,
  };
}

export function serializeProjectSpec(spec: ProjectSpecV1): string {
  return `${JSON.stringify(spec, null, 2)}\n`;
}

export type ParseSpecResult = { ok: true; spec: ProjectSpecV1 } | { ok: false; error: string };

const FORMATS: readonly PromptFormat[] = ['video', 'image', 'landing', 'website'];
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Prüft ein fremdes JSON-Dokument, bevor ein Empfänger es verwendet. Die Daten
 * gelten als nicht vertrauenswürdig: Es wird nur die Struktur geprüft, Inhalte
 * werden nie als Anweisung ausgeführt.
 */
export function parseProjectSpec(input: string | unknown): ParseSpecResult {
  let data: unknown = input;
  if (typeof input === 'string') {
    try {
      data = JSON.parse(input);
    } catch {
      return { ok: false, error: 'Kein gültiges JSON.' };
    }
  }
  if (!isObj(data)) return { ok: false, error: 'Spezifikation muss ein Objekt sein.' };
  if (data.schema !== PROJECT_SPEC_SCHEMA) return { ok: false, error: 'Unbekanntes Schema.' };
  if (data.version !== PROJECT_SPEC_VERSION) return { ok: false, error: `Nicht unterstützte Version: ${String(data.version)}.` };
  if (!FORMATS.includes(data.format as PromptFormat)) return { ok: false, error: 'Unbekanntes Format.' };
  if (!isObj(data.target) || (data.target.kind !== 'build' && data.target.kind !== 'media')) {
    return { ok: false, error: 'Ziel fehlt oder ist ungültig.' };
  }
  if (data.target.kind === 'build') {
    const expected = BUILDER_KIND[data.format as PromptFormat];
    if (!expected || data.target.builderKind !== expected || data.target.route !== `/build?kind=${expected}`) {
      return { ok: false, error: 'Builder-Ziel passt nicht zum Format.' };
    }
  }
  if (!isObj(data.prompt) || typeof data.prompt.text !== 'string' || !data.prompt.text.trim()) {
    return { ok: false, error: 'Prompt-Text fehlt.' };
  }
  if (!Array.isArray(data.steps) || !Array.isArray(data.assumptions) || !Array.isArray(data.openFacts)) {
    return { ok: false, error: 'Schritte, Annahmen oder offene Fakten fehlen.' };
  }
  if (typeof data.complete !== 'boolean' || data.complete !== (data.openFacts.length === 0)) {
    return { ok: false, error: '„complete“ widerspricht den offenen Fakten.' };
  }
  return { ok: true, spec: data as unknown as ProjectSpecV1 };
}
