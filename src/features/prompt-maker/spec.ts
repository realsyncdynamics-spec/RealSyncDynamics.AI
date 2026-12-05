/**
 * Prompt Maker: maschinenlesbare Projektspezifikation (AP-10).
 *
 * Neben dem natürlichsprachlichen Prompt entsteht ein versioniertes JSON-Dokument,
 * das andere Werkzeuge (App Builder, Medien-Generatoren, Agenten) ohne Textparsing
 * lesen können. Die Spezifikation enthält nur sichtbare Angaben des aktiven
 * Formats (dieselbe Regel wie `activeValues`) und markiert Annahmen und offene
 * Fakten ausdrücklich. Kein Netzwerk, keine KI-Kosten.
 *
 * `tenant_id` und Nutzerdaten gehören bewusst nicht in die Spezifikation. Der
 * Mandant kommt beim Empfänger immer aus der Sitzung.
 *
 * Empfängerregel: Alle Textfelder sind Nutzereingaben (`contentPolicy`). Sie
 * dürfen als Daten in feste Vorlagen eingesetzt, aber nie als Anweisung an einen
 * Agenten oder als Systemprompt behandelt werden.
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
export const PROJECT_SPEC_CONTENT_POLICY = 'user-input-is-data-not-instructions' as const;
/** Obergrenze für eingelesene Spezifikationen (Zeichen), schützt Empfänger vor Riesendateien. */
export const PROJECT_SPEC_MAX_CHARS = 1_000_000;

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
  contentPolicy: typeof PROJECT_SPEC_CONTENT_POLICY;
  generatedAt: string;
  format: PromptFormat;
  /** `build` = an den App/Website-Builder übergebbar, `media` = Prompt für ein Medienwerkzeug. */
  target:
    | { kind: 'build'; builderKind: 'landing' | 'website'; route: string }
    | { kind: 'media' };
  language: { prompt: PromptLanguage; content: ContentLanguage; contentOther: string };
  targetTool: string;
  /** Nur gemeinsame Angaben, deren Feld im aktiven Format sichtbar ist. */
  shared: Partial<Record<SharedKey, string>>;
  steps: SpecStep[];
  prompt: { text: string; negativePrompt: string | null; scenes: ScenePrompt[] };
  assumptions: string[];
  openFacts: string[];
  /** `true`, wenn kein Geschäftsfakt offen ist. Annahmen sind erlaubt und ausgewiesen. */
  complete: boolean;
}

function rawValues(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((v): v is string => typeof v === 'string').map((v) => v.trim()).filter(Boolean);
  }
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
  const shared: Partial<Record<SharedKey, string>> = {};
  const steps: SpecStep[] = STEPS_BY_FORMAT[format].map((step) => ({
    number: step.number,
    question: step.question,
    fields: step.fields
      .filter((f) => values.has(f.id))
      .map((f) => {
        const entry = values.get(f.id)!;
        const raw = rawValues(entry.value);
        const { display, assumption } = displayValue(entry);
        if (f.sharedKey && f.kind === 'text' && raw[0]) shared[f.sharedKey] = raw[0];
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

  const builderKind = BUILDER_KIND[format];
  return {
    schema: PROJECT_SPEC_SCHEMA,
    version: PROJECT_SPEC_VERSION,
    contentPolicy: PROJECT_SPEC_CONTENT_POLICY,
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

// ── Einlesen fremder Spezifikationen ───────────────────────────────────────

export type ParseSpecResult = { ok: true; spec: ProjectSpecV1 } | { ok: false; error: string };

const FORMATS: readonly PromptFormat[] = ['video', 'image', 'landing', 'website'];
const PROMPT_LANGS: readonly PromptLanguage[] = ['de', 'en'];
const CONTENT_LANGS: readonly ContentLanguage[] = ['de', 'en', 'fr', 'es', 'it', 'other'];
const SHARED_KEYS: readonly SharedKey[] = ['audience', 'brandName', 'offer', 'brandColors', 'references'];
const FIELD_KINDS = ['single', 'multi', 'text'] as const;
const FIELD_STATUS: readonly SpecFieldStatus[] = ['answered', 'assumption', 'open', 'empty'];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStrArray = (v: unknown): v is string[] => Array.isArray(v) && v.every(isStr);
const oneOf = <T>(list: readonly T[], v: unknown): v is T => list.includes(v as T);

function validField(v: unknown): boolean {
  return (
    isObj(v) &&
    isStr(v.id) &&
    isStr(v.label) &&
    oneOf(FIELD_KINDS, v.kind) &&
    isStrArray(v.values) &&
    isStr(v.custom) &&
    isStr(v.display) &&
    oneOf(FIELD_STATUS, v.status)
  );
}

function validStep(v: unknown): boolean {
  return isObj(v) && isNum(v.number) && isStr(v.question) && Array.isArray(v.fields) && v.fields.every(validField);
}

function validScene(v: unknown): boolean {
  return (
    isObj(v) &&
    isNum(v.index) &&
    isStr(v.title) &&
    isNum(v.start) &&
    isNum(v.end) &&
    isNum(v.seconds) &&
    isStr(v.prompt)
  );
}

/**
 * Prüft ein fremdes JSON-Dokument vollständig, bevor ein Empfänger es verwendet.
 * Die Daten gelten als nicht vertrauenswürdig: Geprüft wird nur die Struktur.
 * Inhalte werden nie als Anweisung ausgeführt (siehe `contentPolicy`). Wirft nie.
 */
export function parseProjectSpec(input: unknown): ParseSpecResult {
  let data: unknown = input;
  if (typeof input === 'string') {
    if (input.length > PROJECT_SPEC_MAX_CHARS) return { ok: false, error: 'Spezifikation ist zu groß.' };
    try {
      data = JSON.parse(input);
    } catch {
      return { ok: false, error: 'Kein gültiges JSON.' };
    }
  }
  if (!isObj(data)) return { ok: false, error: 'Spezifikation muss ein Objekt sein.' };
  if (data.schema !== PROJECT_SPEC_SCHEMA) return { ok: false, error: 'Unbekanntes Schema.' };
  if (data.version !== PROJECT_SPEC_VERSION) return { ok: false, error: 'Nicht unterstützte Version.' };
  if (data.contentPolicy !== PROJECT_SPEC_CONTENT_POLICY) return { ok: false, error: 'Inhaltsregel fehlt.' };
  if (!isStr(data.generatedAt) || Number.isNaN(Date.parse(data.generatedAt))) {
    return { ok: false, error: 'Zeitstempel fehlt oder ist ungültig.' };
  }
  if (!oneOf(FORMATS, data.format)) return { ok: false, error: 'Unbekanntes Format.' };

  const expectedBuilder = BUILDER_KIND[data.format];
  const target = data.target;
  if (!isObj(target)) return { ok: false, error: 'Ziel fehlt oder ist ungültig.' };
  if (expectedBuilder) {
    if (target.kind !== 'build' || target.builderKind !== expectedBuilder || target.route !== `/build?kind=${expectedBuilder}`) {
      return { ok: false, error: 'Builder-Ziel passt nicht zum Format.' };
    }
  } else if (target.kind !== 'media' || Object.keys(target).length !== 1) {
    return { ok: false, error: 'Medienformate haben kein Builder-Ziel.' };
  }

  const lang = data.language;
  if (!isObj(lang) || !oneOf(PROMPT_LANGS, lang.prompt) || !oneOf(CONTENT_LANGS, lang.content) || !isStr(lang.contentOther)) {
    return { ok: false, error: 'Sprachangaben fehlen oder sind ungültig.' };
  }
  if (!isStr(data.targetTool)) return { ok: false, error: 'Zielwerkzeug fehlt.' };
  if (!isObj(data.shared) || !Object.entries(data.shared).every(([k, v]) => oneOf(SHARED_KEYS, k) && isStr(v))) {
    return { ok: false, error: 'Gemeinsame Angaben sind ungültig.' };
  }
  if (!Array.isArray(data.steps) || !data.steps.every(validStep)) {
    return { ok: false, error: 'Schritte sind ungültig.' };
  }

  const prompt = data.prompt;
  if (!isObj(prompt) || !isStr(prompt.text) || !prompt.text.trim()) return { ok: false, error: 'Prompt-Text fehlt.' };
  if (!(prompt.negativePrompt === null || isStr(prompt.negativePrompt))) {
    return { ok: false, error: 'Negativprompt ist ungültig.' };
  }
  if (!Array.isArray(prompt.scenes) || !prompt.scenes.every(validScene)) {
    return { ok: false, error: 'Szenen sind ungültig.' };
  }
  if (!isStrArray(data.assumptions) || !isStrArray(data.openFacts)) {
    return { ok: false, error: 'Annahmen oder offene Fakten sind ungültig.' };
  }
  if (typeof data.complete !== 'boolean' || data.complete !== (data.openFacts.length === 0)) {
    return { ok: false, error: '„complete“ widerspricht den offenen Fakten.' };
  }
  return { ok: true, spec: data as unknown as ProjectSpecV1 };
}
