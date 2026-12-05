/**
 * Prompt Maker — Typen der Fragenkonfiguration und des Zustands.
 *
 * Genau sieben Hauptfragen: Frage 1 wählt das Format, danach folgen die
 * Fragen 2–7 des gewählten Pfades. Bedingte Details sind Felder innerhalb
 * eines Schritts, keine eigenen Fragen.
 */

export type PromptFormat = 'video' | 'image' | 'landing' | 'website';
export type PromptLanguage = 'de' | 'en';
export type ContentLanguage = 'de' | 'en' | 'fr' | 'es' | 'it' | 'other';

/** Auswahlwert „Eigene Angabe“ (Text steht unter `<feldId>.custom`). */
export const CUSTOM = '__custom';
/** Auswahlwert „Passenden Vorschlag machen“ — wird als Annahme ausgewiesen. */
export const SUGGEST = '__suggest';

/** Konkrete Prompt-Anforderung einer Auswahl in beiden Prompt-Sprachen. */
export interface Directive {
  de: string;
  en: string;
}

/** Gemeinsame Angaben, die beim Formatwechsel erhalten bleiben. */
export type SharedKey = 'audience' | 'brandName' | 'offer' | 'brandColors' | 'references';

export type AnswerValue = string | string[];
export type Answers = Record<string, AnswerValue | undefined>;

export interface AnswerContext {
  answers: Answers;
  shared: Partial<Record<SharedKey, string>>;
}

export interface ChoiceOption {
  value: string;
  label: string;
  hint?: string;
  directive?: Directive;
  /** Mehrfachauswahl: schließt alle anderen Werte aus (z. B. „Keine“). */
  exclusive?: boolean;
  /** Mehrfachauswahl: nicht zusammen mit diesen Werten wählbar. */
  incompatibleWith?: readonly string[];
  /** Nur anbieten, wenn die Bedingung erfüllt ist. */
  availableIf?: (ctx: AnswerContext) => boolean;
}

interface BaseField {
  /** Stabile ID, z. B. `video.placement`. */
  id: string;
  label: string;
  help?: string;
  sharedKey?: SharedKey;
  showIf?: (ctx: AnswerContext) => boolean;
  required?: boolean;
}

export interface ChoiceField extends BaseField {
  kind: 'single' | 'multi';
  options: readonly ChoiceOption[];
  allowCustom?: boolean;
  customLabel?: string;
  allowSuggest?: boolean;
}

export interface TextField extends BaseField {
  kind: 'text';
  placeholder?: string;
  multiline?: boolean;
  maxLength?: number;
  inputMode?: 'text' | 'url' | 'numeric';
  /** Geschäftsfakt: muss eingegeben oder ausdrücklich als offen markiert werden. */
  fact?: boolean;
}

export type FieldDef = ChoiceField | TextField;

export interface StepDef {
  id: string;
  /** Fragenummer 2–7 (Frage 1 ist die Formatwahl). */
  number: 2 | 3 | 4 | 5 | 6 | 7;
  question: string;
  /** `fields[0]` ist die Hauptfrage, weitere Felder sind kurze Ergänzungen. */
  fields: readonly FieldDef[];
}

/**
 * Abgeleiteter Vorschlag: Ändert sich `source`, wird `target` neu
 * vorgeschlagen — aber nur, solange der Nutzer `target` nicht selbst gesetzt
 * hat. Sonst entsteht ein sichtbarer Widerspruch statt stiller Übernahme.
 */
export interface DeriveRule {
  source: string;
  target: string;
  suggest: (sourceValue: AnswerValue | undefined) => AnswerValue | undefined;
  /** Abweichung als Widerspruch melden (Seitenverhältnis) oder nur Vorschlag anbieten (Seitenliste). */
  conflictOnMismatch: boolean;
  describe: (sourceLabel: string, suggestionLabel: string) => string;
}

export interface PromptSettings {
  promptLanguage: PromptLanguage;
  contentLanguage: ContentLanguage;
  contentLanguageOther: string;
  targetTool: Record<PromptFormat, string>;
}

export interface PromptMakerState {
  format: PromptFormat | null;
  /** 0 = Frage 1, 1–6 = Fragen 2–7, 7 = Zusammenfassung, 8 = Ergebnis. */
  stepIndex: number;
  shared: Partial<Record<SharedKey, string>>;
  answersByFormat: Record<PromptFormat, Answers>;
  /** Als „offen“ markierte Fakten, Schlüssel = Speicherschlüssel des Feldes. */
  openFacts: Record<string, boolean>;
  /** Vom Nutzer selbst gesetzte Felder (`<format>:<feldId>`). */
  touched: Record<string, boolean>;
  /** Bewusst beibehaltene Abweichungen (Konfliktschlüssel). */
  acks: Record<string, boolean>;
  settings: PromptSettings;
  /** Aus dem Workspace-Branding vorausgefüllte gemeinsame Werte. */
  prefilled: Partial<Record<SharedKey, boolean>>;
}
