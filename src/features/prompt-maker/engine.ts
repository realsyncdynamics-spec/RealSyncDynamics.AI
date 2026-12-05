/**
 * Prompt Maker — Zustand, Ableitungen, Validierung und Widersprüche.
 *
 * Reine Funktionen ohne React, damit Verzweigungslogik und Formatwechsel
 * ohne Oberfläche testbar sind.
 */
import {
  DERIVE_RULES,
  STEPS_BY_FORMAT,
  findField,
  optionLabel,
  stepOfField,
} from './questions';
import {
  CUSTOM,
  SUGGEST,
  type AnswerContext,
  type AnswerValue,
  type Answers,
  type ChoiceField,
  type FieldDef,
  type PromptFormat,
  type PromptMakerState,
  type PromptSettings,
  type SharedKey,
} from './types';

export const SUMMARY_STEP = 7;
export const RESULT_STEP = 8;

export const DEFAULT_SETTINGS: PromptSettings = {
  promptLanguage: 'de',
  contentLanguage: 'de',
  contentLanguageOther: '',
  targetTool: { video: 'generic', image: 'generic', landing: 'generic', website: 'generic' },
};

export function initialState(settings: PromptSettings = DEFAULT_SETTINGS): PromptMakerState {
  return {
    format: null,
    stepIndex: 0,
    shared: {},
    answersByFormat: { video: {}, image: {}, landing: {}, website: {} },
    openFacts: {},
    touched: {},
    acks: {},
    settings,
    prefilled: {},
  };
}

// ── Lesen ──────────────────────────────────────────────────────────────────

export function storageKey(field: FieldDef): string {
  return field.sharedKey ? `shared:${field.sharedKey}` : field.id;
}

export function contextFor(state: PromptMakerState, format: PromptFormat): AnswerContext {
  return { answers: state.answersByFormat[format], shared: state.shared };
}

export function readValue(state: PromptMakerState, format: PromptFormat, field: FieldDef): AnswerValue | undefined {
  if (field.sharedKey) return state.shared[field.sharedKey];
  return state.answersByFormat[format][field.id];
}

export function readCustom(state: PromptMakerState, format: PromptFormat, fieldId: string): string {
  const v = state.answersByFormat[format][`${fieldId}.custom`];
  return typeof v === 'string' ? v : '';
}

export function isVisible(field: FieldDef, ctx: AnswerContext): boolean {
  return field.showIf ? field.showIf(ctx) : true;
}

const asText = (v: AnswerValue | undefined): string => (typeof v === 'string' ? v.trim() : '');
const asList = (v: AnswerValue | undefined): string[] => (Array.isArray(v) ? v : []);

/** Ein sichtbares, beantwortetes Feld des aktiven Pfades. */
export interface ActiveValue {
  field: FieldDef;
  stepNumber: number;
  value: AnswerValue | undefined;
  custom: string;
  open: boolean;
}

/**
 * Nur sichtbare Felder des aktiven Formats. Antworten anderer Formate und
 * ausgeblendete Detailfelder gelangen so nie in den Prompt.
 */
export function activeValues(state: PromptMakerState): Map<string, ActiveValue> {
  const out = new Map<string, ActiveValue>();
  const format = state.format;
  if (!format) return out;
  const ctx = contextFor(state, format);
  for (const step of STEPS_BY_FORMAT[format]) {
    for (const field of step.fields) {
      if (!isVisible(field, ctx)) continue;
      out.set(field.id, {
        field,
        stepNumber: step.number,
        value: readValue(state, format, field),
        custom: readCustom(state, format, field.id),
        open: Boolean(state.openFacts[storageKey(field)]),
      });
    }
  }
  return out;
}

// ── Aktionen ───────────────────────────────────────────────────────────────

export type PromptMakerAction =
  | { type: 'selectFormat'; format: PromptFormat }
  | { type: 'setValue'; fieldId: string; value: AnswerValue | undefined }
  | { type: 'toggleMulti'; fieldId: string; value: string }
  | { type: 'setCustom'; fieldId: string; text: string }
  | { type: 'setOpen'; fieldId: string; open: boolean }
  | { type: 'acknowledge'; key: string }
  | { type: 'goto'; stepIndex: number }
  | { type: 'settings'; patch: Partial<Omit<PromptSettings, 'targetTool'>> }
  | { type: 'targetTool'; format: PromptFormat; tool: string }
  | { type: 'prefill'; values: Partial<Record<SharedKey, string>> }
  | { type: 'reset'; prefill?: Partial<Record<SharedKey, string>> };

function deriveKey(target: string, sourceValue: AnswerValue | undefined, targetValue: AnswerValue | undefined): string {
  return `derive:${target}:${String(sourceValue)}:${String(targetValue)}`;
}

function applyPrefill(state: PromptMakerState, values: Partial<Record<SharedKey, string>>): PromptMakerState {
  const shared = { ...state.shared };
  const prefilled = { ...state.prefilled };
  for (const [key, raw] of Object.entries(values) as [SharedKey, string | undefined][]) {
    const value = raw?.trim();
    if (!value || shared[key]?.trim()) continue; // nie Nutzereingaben überschreiben
    shared[key] = value;
    prefilled[key] = true;
  }
  return { ...state, shared, prefilled };
}

function setFieldValue(state: PromptMakerState, format: PromptFormat, fieldId: string, value: AnswerValue | undefined): PromptMakerState {
  const field = findField(format, fieldId);
  if (!field) return state;

  if (field.sharedKey) {
    const key = field.sharedKey;
    const text = typeof value === 'string' ? value : '';
    const openFacts = { ...state.openFacts };
    if (text.trim()) delete openFacts[storageKey(field)];
    const prefilled = { ...state.prefilled };
    delete prefilled[key];
    return { ...state, shared: { ...state.shared, [key]: text }, openFacts, prefilled };
  }

  let answers: Answers = { ...state.answersByFormat[format], [fieldId]: value };
  const touched = { ...state.touched, [`${format}:${fieldId}`]: true };
  const acks = { ...state.acks };
  const openFacts = { ...state.openFacts };
  if (field.kind === 'text' && typeof value === 'string' && value.trim()) delete openFacts[fieldId];

  for (const rule of DERIVE_RULES[format]) {
    if (rule.source === fieldId) {
      const suggestion = rule.suggest(value);
      if (suggestion !== undefined && !touched[`${format}:${rule.target}`]) {
        answers = { ...answers, [rule.target]: suggestion };
      }
    }
    if (rule.target === fieldId) {
      // Direkte Wahl des Zielwerts ist eine bewusste Entscheidung für diese Kombination.
      acks[deriveKey(fieldId, answers[rule.source], value)] = true;
    }
  }

  return {
    ...state,
    answersByFormat: { ...state.answersByFormat, [format]: answers },
    touched,
    acks,
    openFacts,
  };
}

export function toggleMultiValue(field: ChoiceField, current: string[], value: string): string[] {
  const option = field.options.find((o) => o.value === value);
  if (current.includes(value)) return current.filter((v) => v !== value);
  if (option?.exclusive) return [value];
  const exclusive = new Set(field.options.filter((o) => o.exclusive).map((o) => o.value));
  return [...current.filter((v) => !exclusive.has(v)), value];
}

export function promptMakerReducer(state: PromptMakerState, action: PromptMakerAction): PromptMakerState {
  switch (action.type) {
    case 'selectFormat':
      return { ...state, format: action.format };
    case 'setValue':
      return state.format ? setFieldValue(state, state.format, action.fieldId, action.value) : state;
    case 'toggleMulti': {
      if (!state.format) return state;
      const field = findField(state.format, action.fieldId);
      if (!field || field.kind !== 'multi') return state;
      const current = asList(state.answersByFormat[state.format][action.fieldId]);
      return setFieldValue(state, state.format, action.fieldId, toggleMultiValue(field, current, action.value));
    }
    case 'setCustom': {
      if (!state.format) return state;
      const format = state.format;
      return {
        ...state,
        answersByFormat: {
          ...state.answersByFormat,
          [format]: { ...state.answersByFormat[format], [`${action.fieldId}.custom`]: action.text },
        },
      };
    }
    case 'setOpen': {
      if (!state.format) return state;
      const field = findField(state.format, action.fieldId);
      if (!field) return state;
      const openFacts = { ...state.openFacts };
      if (action.open) openFacts[storageKey(field)] = true;
      else delete openFacts[storageKey(field)];
      return { ...state, openFacts };
    }
    case 'acknowledge':
      return { ...state, acks: { ...state.acks, [action.key]: true } };
    case 'goto':
      return { ...state, stepIndex: Math.max(0, Math.min(RESULT_STEP, action.stepIndex)) };
    case 'settings':
      return { ...state, settings: { ...state.settings, ...action.patch } };
    case 'targetTool':
      return {
        ...state,
        settings: { ...state.settings, targetTool: { ...state.settings.targetTool, [action.format]: action.tool } },
      };
    case 'prefill':
      return applyPrefill(state, action.values);
    case 'reset':
      return applyPrefill(initialState(state.settings), action.prefill ?? {});
    default:
      return state;
  }
}

// ── Validierung ────────────────────────────────────────────────────────────

const ASPECT_PATTERN = /^\d{1,2}:\d{1,2}$/;

export function validateField(
  state: PromptMakerState,
  format: PromptFormat,
  field: FieldDef,
): string | null {
  const value = readValue(state, format, field);
  const custom = readCustom(state, format, field.id).trim();

  if (field.kind === 'text') {
    const text = asText(value);
    const open = Boolean(state.openFacts[storageKey(field)]);
    if (!text && field.required && !(field.fact && open)) {
      return field.fact ? 'Bitte eintragen oder als offen markieren.' : 'Bitte ausfüllen.';
    }
    if (text && field.maxLength && text.length > field.maxLength) {
      return `Höchstens ${field.maxLength} Zeichen.`;
    }
    if (text && field.inputMode === 'url' && /\s/.test(text)) {
      return 'Bitte eine Adresse ohne Leerzeichen eingeben.';
    }
    return null;
  }

  if (field.kind === 'single') {
    const v = asText(value);
    if (!v) return field.required ? 'Bitte wähle eine Option.' : null;
    if (v === CUSTOM) {
      if (!custom) return 'Bitte gib deine eigene Angabe ein.';
      if (field.id === 'video.duration') {
        const seconds = Number(custom);
        if (!Number.isInteger(seconds) || seconds < 1 || seconds > 600) {
          return 'Bitte eine ganze Zahl zwischen 1 und 600 Sekunden eingeben.';
        }
      }
      if (field.id.endsWith('.aspect') && !ASPECT_PATTERN.test(custom)) {
        return 'Bitte im Format Breite:Höhe angeben, z. B. 21:9.';
      }
    }
    return null;
  }

  const list = asList(value);
  if (list.length === 0) return field.required ? 'Bitte wähle mindestens eine Option.' : null;
  if (list.includes(CUSTOM) && !custom) return 'Bitte gib deine eigene Angabe ein.';
  return null;
}

/** Fehler je Feld-ID für einen Schritt (0 = Formatwahl). */
export function validateStep(state: PromptMakerState, stepIndex: number): Record<string, string> {
  if (stepIndex === 0) return state.format ? {} : { format: 'Bitte wähle aus, was du erstellen möchtest.' };
  const format = state.format;
  if (!format) return { format: 'Bitte wähle zuerst ein Format.' };
  const step = STEPS_BY_FORMAT[format][stepIndex - 1];
  if (!step) return {};
  const ctx = contextFor(state, format);
  const errors: Record<string, string> = {};
  for (const field of step.fields) {
    if (!isVisible(field, ctx)) continue;
    const error = validateField(state, format, field);
    if (error) errors[field.id] = error;
  }
  return errors;
}

// ── Widersprüche ───────────────────────────────────────────────────────────

export interface ConflictFix {
  label: string;
  fieldId: string;
  value: AnswerValue;
}

export interface Conflict {
  key: string;
  stepNumber: number;
  fieldId: string;
  message: string;
  fixes: ConflictFix[];
  /** Beschriftung für „bewusst beibehalten“. Fehlt sie, muss der Widerspruch aufgelöst werden. */
  ackLabel?: string;
}

function labelFor(format: PromptFormat, fieldId: string, value: AnswerValue | undefined): string {
  const field = findField(format, fieldId);
  if (Array.isArray(value)) return value.map((v) => optionLabel(field, v)).join(', ');
  return optionLabel(field, String(value ?? ''));
}

function crossConflicts(state: PromptMakerState, format: PromptFormat): Conflict[] {
  const a = state.answersByFormat[format];
  const out: Conflict[] = [];

  if (format === 'video') {
    const delivery = asList(a['video.delivery']);
    if (delivery.includes('visuals') && a['video.music'] === 'none') {
      out.push({
        key: 'video:visuals-without-music',
        stepNumber: 6,
        fieldId: 'video.music',
        message: '„Nur Bilder und Musik“ ist gewählt, die Musikstimmung steht aber auf „Keine Musik“.',
        fixes: [
          { label: 'Musikstimmung vorschlagen lassen', fieldId: 'video.music', value: SUGGEST },
          { label: 'Sprecherstimme statt „Nur Bilder“', fieldId: 'video.delivery', value: ['voiceover'] },
        ],
      });
    }
  }

  if (format === 'landing') {
    const offerType = asText(a['landing.offerType']);
    if (a['landing.hero'] === 'app' && offerType && offerType !== 'app') {
      out.push({
        key: `landing:app-hero:${offerType}`,
        stepNumber: 5,
        fieldId: 'landing.hero',
        message: `Im Hero ist eine App-Vorschau gewählt, das Angebot ist aber „${labelFor(format, 'landing.offerType', offerType)}“.`,
        fixes: [{ label: 'Produktfoto statt App-Vorschau', fieldId: 'landing.hero', value: 'photo' }],
        ackLabel: 'App-Vorschau beibehalten',
      });
    }
  }

  if (format === 'website') {
    const features = asList(a['website.features']);
    const pages = asList(a['website.pages']);
    if (features.length > 0) {
      const withFeature = (value: string) => [...features.filter((f) => f !== 'none' && f !== value), value];
      const shopReasons = [
        a['website.type'] === 'shop' ? 'die Website-Art ist „Onlineshop“' : null,
        a['website.visitorGoal'] === 'buy' ? 'Besucher sollen Produkte kaufen' : null,
        pages.includes('shop') ? 'der Bereich „Shop“ ist gewählt' : null,
      ].filter(Boolean);
      if (shopReasons.length > 0 && !features.includes('shop')) {
        out.push({
          key: `website:shop:${shopReasons.join('|')}`,
          stepNumber: 7,
          fieldId: 'website.features',
          message: `Die Funktion „Shop“ fehlt, obwohl ${shopReasons.join(' und ')}.`,
          fixes: [{ label: 'Shop-Funktion hinzufügen', fieldId: 'website.features', value: withFeature('shop') }],
          ackLabel: 'Ohne Shop-Funktion fortfahren',
        });
      }
      const accountReasons = [
        a['website.type'] === 'members' ? 'die Website-Art ist „Mitgliederbereich“' : null,
        pages.includes('members') ? 'der Bereich „Mitgliederbereich“ ist gewählt' : null,
      ].filter(Boolean);
      if (accountReasons.length > 0 && !features.includes('account')) {
        out.push({
          key: `website:account:${accountReasons.join('|')}`,
          stepNumber: 7,
          fieldId: 'website.features',
          message: `Die Funktion „Kundenkonto“ fehlt, obwohl ${accountReasons.join(' und ')}.`,
          fixes: [{ label: 'Kundenkonto hinzufügen', fieldId: 'website.features', value: withFeature('account') }],
          ackLabel: 'Ohne Anmeldung fortfahren',
        });
      }
    }
  }
  return out;
}

/** Offene Widersprüche des aktiven Pfades (bereits bewusst beibehaltene fehlen). */
export function findConflicts(state: PromptMakerState): Conflict[] {
  const format = state.format;
  if (!format) return [];
  const answers = state.answersByFormat[format];
  const ctx = contextFor(state, format);
  const out: Conflict[] = [];

  for (const rule of DERIVE_RULES[format]) {
    if (!rule.conflictOnMismatch) continue;
    const sourceValue = answers[rule.source];
    const suggestion = rule.suggest(sourceValue);
    const targetValue = answers[rule.target];
    if (suggestion === undefined || targetValue === undefined || targetValue === '') continue;
    if (!state.touched[`${format}:${rule.target}`] || String(targetValue) === String(suggestion)) continue;
    const key = deriveKey(rule.target, sourceValue, targetValue);
    if (state.acks[key]) continue;
    const targetLabel = labelFor(format, rule.target, targetValue);
    const suggestionLabel = labelFor(format, rule.target, suggestion);
    out.push({
      key,
      stepNumber: stepOfField(format, rule.target)?.number ?? 2,
      fieldId: rule.target,
      message: `${targetLabel} weicht vom Vorschlag ab. ${rule.describe(labelFor(format, rule.source, sourceValue), suggestionLabel)}`,
      fixes: [{ label: `${suggestionLabel} übernehmen`, fieldId: rule.target, value: suggestion }],
      ackLabel: `${targetLabel} beibehalten`,
    });
  }

  for (const step of STEPS_BY_FORMAT[format]) {
    for (const field of step.fields) {
      if (field.kind === 'text' || !isVisible(field, ctx)) continue;
      const selected = field.kind === 'multi' ? asList(answers[field.id]) : [asText(answers[field.id])].filter(Boolean);
      for (const value of selected) {
        const option = field.options.find((o) => o.value === value);
        if (option?.availableIf && !option.availableIf(ctx)) {
          out.push({
            key: `unavailable:${field.id}:${value}`,
            stepNumber: step.number,
            fieldId: field.id,
            message: `„${option.label}“ passt nicht mehr zu einer früheren Auswahl.`,
            fixes: [{
              label: `„${option.label}“ entfernen`,
              fieldId: field.id,
              value: field.kind === 'multi' ? selected.filter((v) => v !== value) : '',
            }],
          });
        }
      }
    }
  }

  return [...out, ...crossConflicts(state, format).filter((c) => !state.acks[c.key])];
}

export function conflictsForStep(state: PromptMakerState, stepNumber: number): Conflict[] {
  return findConflicts(state).filter((c) => c.stepNumber === stepNumber);
}

/** Liefert den ersten Schritt (1–6), der noch Fehler oder Widersprüche hat, sonst `null`. */
export function firstIncompleteStep(state: PromptMakerState): number | null {
  if (!state.format) return 0;
  const conflicts = findConflicts(state);
  for (let i = 1; i <= 6; i += 1) {
    if (Object.keys(validateStep(state, i)).length > 0) return i;
    if (conflicts.some((c) => c.stepNumber === i + 1)) return i;
  }
  return null;
}

// ── Zusammenfassung ────────────────────────────────────────────────────────

export interface SummaryEntry {
  fieldId: string;
  label: string;
  display: string;
  prefilled: boolean;
  open: boolean;
  assumption: boolean;
}

export interface SummaryStep {
  stepIndex: number;
  number: number;
  question: string;
  entries: SummaryEntry[];
}

export function displayValue(entry: ActiveValue): { display: string; assumption: boolean } {
  const { field, value, custom, open } = entry;
  if (field.kind === 'text') {
    const text = asText(value);
    if (text) return { display: text, assumption: false };
    return { display: open ? 'offen – wird im Prompt markiert' : '—', assumption: false };
  }
  const values = field.kind === 'multi' ? asList(value) : [asText(value)].filter(Boolean);
  if (values.length === 0) return { display: '—', assumption: false };
  let assumption = false;
  const parts = values.map((v) => {
    if (v === CUSTOM) return custom.trim() || 'Eigene Angabe';
    if (v === SUGGEST) {
      assumption = true;
      return 'Passender Vorschlag (Annahme)';
    }
    return optionLabel(field, v);
  });
  return { display: parts.join(', '), assumption };
}

export function summarize(state: PromptMakerState): SummaryStep[] {
  const format = state.format;
  if (!format) return [];
  const values = activeValues(state);
  return STEPS_BY_FORMAT[format].map((step, i) => ({
    stepIndex: i + 1,
    number: step.number,
    question: step.question,
    entries: step.fields
      .filter((f) => values.has(f.id))
      .map((f) => {
        const entry = values.get(f.id)!;
        const { display, assumption } = displayValue(entry);
        return {
          fieldId: f.id,
          label: f.label,
          display,
          prefilled: Boolean(f.sharedKey && state.prefilled[f.sharedKey]),
          open: entry.open && !asText(entry.value),
          assumption,
        };
      }),
  }));
}

/** Hat der Nutzer schon etwas eingegeben, das ein „Neues Projekt“ verwerfen würde? */
export function hasUserInput(state: PromptMakerState): boolean {
  if (state.format) return true;
  const sharedTyped = (Object.keys(state.shared) as SharedKey[]).some(
    (k) => Boolean(state.shared[k]?.trim()) && !state.prefilled[k],
  );
  return sharedTyped || Object.values(state.answersByFormat).some((a) => Object.keys(a).length > 0);
}
