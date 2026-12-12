/**
 * Prompt Maker — Feldbausteine. Native Radio-/Checkbox-Eingaben (Pfeiltasten,
 * Leertaste, sichtbare Labels), Fehler per `aria-describedby`.
 */
import type { Dispatch } from 'react';
import { AlertTriangle, Check } from 'lucide-react';
import {
  contextFor,
  readCustom,
  readValue,
  storageKey,
  type Conflict,
  type PromptMakerAction,
} from './engine';
import {
  CUSTOM,
  SUGGEST,
  type ChoiceField,
  type ChoiceOption,
  type FieldDef,
  type PromptMakerState,
  type TextField,
} from './types';

export const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-security-400';
export const BTN_PRIMARY =
  `inline-flex items-center justify-center gap-2 rounded-none bg-security-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-security-600 disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;
export const BTN_SECONDARY =
  `inline-flex items-center justify-center gap-2 rounded-none border border-titanium-800 bg-obsidian-900 px-4 py-2.5 text-sm font-medium text-titanium-100 hover:bg-obsidian-800 disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;
const INPUT =
  'w-full min-w-0 rounded-none border border-titanium-800 bg-obsidian-950 px-3 py-2 text-base sm:text-sm text-titanium-100 placeholder:text-titanium-500 focus:border-security-500 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-security-400';

const domId = (id: string) => `pm-${id.replace(/[^a-zA-Z0-9-]/g, '-')}`;

interface FieldProps {
  state: PromptMakerState;
  dispatch: Dispatch<PromptMakerAction>;
  field: FieldDef;
  error?: string;
}

export function FieldView(props: FieldProps) {
  return props.field.kind === 'text' ? <TextFieldView {...props} field={props.field} /> : <ChoiceFieldView {...props} field={props.field} />;
}

function OptionCard(props: {
  id: string;
  name: string;
  type: 'radio' | 'checkbox';
  checked: boolean;
  disabled?: boolean;
  label: string;
  hint?: string;
  describedBy?: string;
  onChange: () => void;
}) {
  return (
    <div className="min-w-0">
      <input
        id={props.id}
        name={props.name}
        type={props.type}
        className="peer sr-only"
        checked={props.checked}
        disabled={props.disabled}
        aria-describedby={props.describedBy}
        onChange={props.onChange}
      />
      <label
        htmlFor={props.id}
        className={`flex h-full cursor-pointer items-start gap-2 rounded-none border px-3 py-2.5 text-sm break-words peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-security-400 peer-disabled:cursor-not-allowed peer-disabled:opacity-50 ${
          props.checked
            ? 'border-security-500 bg-security-500/10 text-titanium-50'
            : 'border-titanium-800 bg-obsidian-900 text-titanium-200 hover:border-titanium-600'
        }`}
      >
        <span
          aria-hidden="true"
          className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center border ${
            props.type === 'radio' ? 'rounded-full' : 'rounded-none'
          } ${props.checked ? 'border-security-400 bg-security-500 text-white' : 'border-titanium-600'}`}
        >
          {props.checked && <Check className="h-3 w-3" />}
        </span>
        <span className="min-w-0">
          <span className="block font-medium">{props.label}</span>
          {props.hint && <span className="mt-0.5 block text-xs text-titanium-400">{props.hint}</span>}
        </span>
      </label>
    </div>
  );
}

function incompatibleReason(field: ChoiceField, option: ChoiceOption, selected: string[]): string | undefined {
  if (selected.includes(option.value)) return undefined;
  const blocker = field.options.find(
    (o) =>
      selected.includes(o.value) &&
      (o.incompatibleWith?.includes(option.value) || option.incompatibleWith?.includes(o.value)),
  );
  return blocker ? `Nicht zusammen mit „${blocker.label}“` : undefined;
}

function ChoiceFieldView({ state, dispatch, field, error }: FieldProps & { field: ChoiceField }) {
  const format = state.format!;
  const ctx = contextFor(state, format);
  const raw = readValue(state, format, field);
  const selected = field.kind === 'multi' ? (Array.isArray(raw) ? raw : []) : typeof raw === 'string' && raw ? [raw] : [];
  const custom = readCustom(state, format, field.id);
  const base = domId(field.id);
  const errorId = `${base}-error`;
  const type = field.kind === 'multi' ? 'checkbox' : 'radio';

  const select = (value: string) => {
    if (field.kind === 'multi') dispatch({ type: 'toggleMulti', fieldId: field.id, value });
    else dispatch({ type: 'setValue', fieldId: field.id, value });
  };

  const visibleOptions = field.options.filter((o) => !o.availableIf || o.availableIf(ctx) || selected.includes(o.value));

  return (
    <fieldset className="min-w-0" aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined}>
      <legend className="mb-2 text-xs font-semibold uppercase tracking-wider text-titanium-300">
        {field.label}
        {field.required && <span className="sr-only"> (Pflichtangabe)</span>}
      </legend>
      {field.help && <p className="-mt-1 mb-2 text-xs text-titanium-400">{field.help}</p>}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {visibleOptions.map((option) => {
          const reason = field.kind === 'multi' ? incompatibleReason(field, option, selected) : undefined;
          return (
            <OptionCard
              key={option.value}
              id={`${base}-${option.value.replace(/[^a-zA-Z0-9-]/g, '-')}`}
              name={base}
              type={type}
              checked={selected.includes(option.value)}
              disabled={Boolean(reason)}
              label={option.label}
              hint={reason ?? option.hint}
              describedBy={error ? errorId : undefined}
              onChange={() => select(option.value)}
            />
          );
        })}
        {field.allowCustom && (
          <OptionCard
            id={`${base}-custom`}
            name={base}
            type={type}
            checked={selected.includes(CUSTOM)}
            label={field.customLabel ?? 'Eigene Angabe'}
            onChange={() => select(CUSTOM)}
          />
        )}
        {field.allowSuggest && (
          <OptionCard
            id={`${base}-suggest`}
            name={base}
            type={type}
            checked={selected.includes(SUGGEST)}
            label="Passenden Vorschlag machen"
            hint="Wird als Annahme ausgewiesen"
            onChange={() => select(SUGGEST)}
          />
        )}
      </div>
      {selected.includes(CUSTOM) && (
        <div className="mt-2">
          <label htmlFor={`${base}-custom-text`} className="mb-1 block text-xs text-titanium-300">
            {field.customLabel ?? 'Eigene Angabe'}
          </label>
          <input
            id={`${base}-custom-text`}
            className={INPUT}
            value={custom}
            inputMode={field.id === 'video.duration' ? 'numeric' : undefined}
            maxLength={field.id === 'video.duration' ? 3 : 200}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            onChange={(e) => dispatch({ type: 'setCustom', fieldId: field.id, text: e.target.value })}
          />
        </div>
      )}
      {error && (
        <p id={errorId} className="mt-2 text-xs font-medium text-red-400">
          {error}
        </p>
      )}
    </fieldset>
  );
}

function TextFieldView({ state, dispatch, field, error }: FieldProps & { field: TextField }) {
  const format = state.format!;
  const raw = readValue(state, format, field);
  const value = typeof raw === 'string' ? raw : '';
  const open = Boolean(state.openFacts[storageKey(field)]);
  const prefilled = Boolean(field.sharedKey && state.prefilled[field.sharedKey]);
  const base = domId(field.id);
  const errorId = `${base}-error`;
  const helpId = `${base}-help`;
  const describedBy = [field.help ? helpId : '', prefilled ? `${base}-prefilled` : '', error ? errorId : '']
    .filter(Boolean)
    .join(' ') || undefined;
  const common = {
    id: base,
    className: INPUT,
    value,
    maxLength: field.maxLength,
    placeholder: field.placeholder,
    required: field.required && !(field.fact && open),
    'aria-invalid': error ? true : undefined,
    'aria-describedby': describedBy,
  } as const;

  return (
    <div className="min-w-0">
      <label htmlFor={base} className="mb-1 block text-xs font-semibold uppercase tracking-wider text-titanium-300">
        {field.label}
      </label>
      {field.help && (
        <p id={helpId} className="mb-1 text-xs text-titanium-400">
          {field.help}
        </p>
      )}
      {field.multiline ? (
        <textarea
          {...common}
          rows={3}
          onChange={(e) => dispatch({ type: 'setValue', fieldId: field.id, value: e.target.value })}
        />
      ) : (
        <input
          {...common}
          type="text"
          inputMode={field.inputMode === 'url' ? 'url' : undefined}
          onChange={(e) => dispatch({ type: 'setValue', fieldId: field.id, value: e.target.value })}
        />
      )}
      {prefilled && (
        <p id={`${base}-prefilled`} className="mt-1 font-mono text-[11px] text-titanium-400">
          Aus dem Workspace-Branding übernommen – bitte prüfen und bei Bedarf ändern.
        </p>
      )}
      {field.fact && !value.trim() && (
        <label className="mt-2 flex items-start gap-2 text-xs text-titanium-300">
          <input
            type="checkbox"
            className={`mt-0.5 ${FOCUS_RING}`}
            checked={open}
            onChange={(e) => dispatch({ type: 'setOpen', fieldId: field.id, open: e.target.checked })}
          />
          <span>Noch offen – im Prompt als offen markieren statt erfinden</span>
        </label>
      )}
      {error && (
        <p id={errorId} className="mt-1 text-xs font-medium text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}

export function ConflictList(props: {
  conflicts: Conflict[];
  dispatch: Dispatch<PromptMakerAction>;
  onEdit?: (stepNumber: number) => void;
}) {
  if (props.conflicts.length === 0) return null;
  return (
    <div role="alert" className="space-y-3 border border-amber-500/60 bg-amber-500/10 p-3">
      {props.conflicts.map((c) => (
        <div key={c.key} className="text-sm text-titanium-100">
          <p className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
            <span className="min-w-0 break-words">
              <span className="font-mono text-[11px] uppercase text-amber-300">Widerspruch · Frage {c.stepNumber}</span>
              <br />
              {c.message}
            </span>
          </p>
          <div className="mt-2 flex flex-wrap gap-2 pl-6">
            {c.fixes.map((fix) => (
              <button
                key={fix.label}
                type="button"
                className={BTN_SECONDARY}
                onClick={() => props.dispatch({ type: 'setValue', fieldId: fix.fieldId, value: fix.value })}
              >
                {fix.label}
              </button>
            ))}
            {c.ackLabel && (
              <button type="button" className={BTN_SECONDARY} onClick={() => props.dispatch({ type: 'acknowledge', key: c.key })}>
                {c.ackLabel}
              </button>
            )}
            {props.onEdit && (
              <button type="button" className={BTN_SECONDARY} onClick={() => props.onEdit?.(c.stepNumber)}>
                Zu Frage {c.stepNumber}
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
