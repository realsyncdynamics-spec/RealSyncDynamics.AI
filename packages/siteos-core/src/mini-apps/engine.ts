// Mini-App-Vorlagen (MA-02) — Prüfung und Auswertung.
//
// Grundsätze:
//   • Kein `eval`, keine Zeichenketten-Formeln: Rechenschritte sind ein
//     geschlossener Ausdrucksbaum (`MiniAppExpr`).
//   • Eingaben mit höchstens zwei Nachkommastellen. Gerechnet wird intern
//     mit zehn Nachkommastellen in BigInt (bit-identisch in Browser, Deno,
//     Node). Geldschritte (`format: 'currency'`) werden je Schritt
//     kaufmännisch auf Cent gerundet; Mengen bleiben ungerundet, damit z. B.
//     ein Aufrunden auf ganze Gebinde nicht an einer Zwischenrundung scheitert.
//     Angezeigt wird immer auf zwei Nachkommastellen.
//   • Fail-closed: ungültige Vorlage, fehlende Pflichtangabe, Bereichs-
//     verletzung, Division durch 0 oder Überlauf ergeben KEIN Ergebnis.
//   • Keine personenbezogenen Daten: Felder sind ausschließlich Zahlen bzw.
//     Auswahl aus festen Optionen. Freitext ist im Modell nicht vorgesehen.

import type {
  MiniAppError,
  MiniAppEvaluation,
  MiniAppExpr,
  MiniAppField,
  MiniAppOp,
  MiniAppResultLine,
  MiniAppStep,
  MiniAppTemplate,
  MiniAppValueFormat,
} from './types.ts';

export const MINI_APP_LIMITS = Object.freeze({
  fields: 20,
  steps: 30,
  options: 20,
  idMax: 40,
  labelMax: 120,
  noticeMax: 400,
  exprDepth: 8,
  exprArgs: 8,
  /** Betragsgrenze jedes Werts (Eingabe, Zwischen- und Endergebnis) in Einheiten. */
  valueMax: 1_000_000_000,
});

/** Skala der Ein- und Ausgabe (Cent bzw. Hundertstel). */
const SCALE = 100n;
/** Faktor von der Ein-/Ausgabeskala zur internen Rechenskala. */
const K = 100_000_000n;
/** Interne Rechenskala: zehn Nachkommastellen. */
const ISCALE = SCALE * K;
const VALUE_MAX_INTERNAL = BigInt(MINI_APP_LIMITS.valueMax) * ISCALE;
const ID_PATTERN = /^[a-z][a-z0-9_]*$/;
const OPS: ReadonlySet<MiniAppOp> = new Set<MiniAppOp>(['add', 'sub', 'mul', 'div', 'percent', 'min', 'max', 'ceilTo']);

// ── Festkomma ────────────────────────────────────────────────────────────

/** Zahl ⇒ Festkomma (× 100), höchstens zwei Nachkommastellen. Sonst `null`. */
export function toScaled(value: unknown): bigint | null {
  let text: string;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    text = String(value);
  } else if (typeof value === 'string') {
    text = value.trim().replace(/\s/g, '').replace(',', '.');
  } else return null;
  const m = /^(-?)(\d{1,10})(?:\.(\d{1,2}))?$/.exec(text);
  if (!m) return null;
  const frac = (m[3] ?? '').padEnd(2, '0');
  const abs = BigInt(m[2]) * SCALE + BigInt(frac);
  return m[1] === '-' ? -abs : abs;
}

/** Ganzzahlige Division mit kaufmännischer Rundung (halb vom Nullpunkt weg). */
function divRound(a: bigint, b: bigint): bigint {
  const negative = (a < 0n) !== (b < 0n);
  const absA = a < 0n ? -a : a;
  const absB = b < 0n ? -b : b;
  const q = (absA * 2n + absB) / (absB * 2n);
  return negative ? -q : q;
}

function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** Festkomma ⇒ „12.345,67" (deutsch, ohne `Intl`). */
export function formatScaled(scaled: number | bigint, decimals: 0 | 2 = 2): string {
  let v = BigInt(scaled);
  const negative = v < 0n;
  if (negative) v = -v;
  if (decimals === 0) {
    const whole = divRound(v, SCALE);
    return `${negative && whole !== 0n ? '-' : ''}${groupThousands(whole.toString())}`;
  }
  const whole = v / SCALE;
  const rest = Number(v % SCALE);
  return `${negative ? '-' : ''}${groupThousands(whole.toString())},${rest < 10 ? '0' : ''}${rest}`;
}

function formatValue(scaled: bigint, format: MiniAppValueFormat, unit?: string): string {
  if (format === 'currency') return `${formatScaled(scaled)} €`;
  if (format === 'percent') return `${formatScaled(scaled)} %`;
  const isWhole = scaled % SCALE === 0n;
  const text = isWhole ? formatScaled(scaled, 0) : formatScaled(scaled);
  return unit ? `${text} ${unit}` : text;
}

// ── Vorlagen-Prüfung ─────────────────────────────────────────────────────

function templateError(message: string): MiniAppError {
  return { at: 'template', code: 'invalid_template', message };
}

function checkText(value: unknown, max: number): boolean {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max;
}

function checkExpr(
  expr: MiniAppExpr,
  fieldIds: ReadonlySet<string>,
  earlierSteps: ReadonlySet<string>,
  depth: number,
  errors: MiniAppError[],
  at: string,
): void {
  if (depth > MINI_APP_LIMITS.exprDepth) {
    errors.push(templateError(`${at}: Ausdruck zu tief verschachtelt`));
    return;
  }
  if (typeof expr !== 'object' || expr === null) {
    errors.push(templateError(`${at}: Ausdruck fehlt`));
    return;
  }
  if ('const' in expr) {
    const c = toScaled(expr.const);
    if (c === null || c > BigInt(MINI_APP_LIMITS.valueMax) * SCALE || c < -BigInt(MINI_APP_LIMITS.valueMax) * SCALE) {
      errors.push(templateError(`${at}: Konstante ungültig`));
    }
    return;
  }
  if ('field' in expr) {
    if (!fieldIds.has(expr.field)) errors.push(templateError(`${at}: unbekanntes Feld „${expr.field}"`));
    return;
  }
  if ('ref' in expr) {
    if (!earlierSteps.has(expr.ref)) errors.push(templateError(`${at}: „${expr.ref}" ist kein früherer Schritt`));
    return;
  }
  if (!('op' in expr) || !OPS.has(expr.op) || !Array.isArray(expr.args)) {
    errors.push(templateError(`${at}: unbekannte Operation`));
    return;
  }
  const n = expr.args.length;
  const binary = expr.op === 'div' || expr.op === 'percent' || expr.op === 'ceilTo';
  if ((binary && n !== 2) || (!binary && (n < 2 || n > MINI_APP_LIMITS.exprArgs))) {
    errors.push(templateError(`${at}: falsche Anzahl Argumente für ${expr.op}`));
    return;
  }
  for (const arg of expr.args) checkExpr(arg, fieldIds, earlierSteps, depth + 1, errors, at);
}

function checkField(field: MiniAppField, errors: MiniAppError[]): void {
  const at = `Feld ${field.id}`;
  if (!checkText(field.label, MINI_APP_LIMITS.labelMax)) errors.push(templateError(`${at}: Bezeichnung fehlt`));
  const min = field.min ?? 0;
  const max = field.max ?? MINI_APP_LIMITS.valueMax;
  const minS = toScaled(min);
  const maxS = toScaled(max);
  const boundsValid = minS !== null && maxS !== null && min >= 0 && max <= MINI_APP_LIMITS.valueMax && min <= max;
  if (!boundsValid) errors.push(templateError(`${at}: Wertebereich ungültig`));
  /** Liegt ein Festkommawert im Wertebereich des Felds? Bei ungültigem Bereich nie. */
  const inRange = (v: bigint | null): boolean => boundsValid && v !== null && v >= (minS as bigint) && v <= (maxS as bigint);
  if (field.kind === 'select') {
    const options = field.options ?? [];
    if (options.length < 1 || options.length > MINI_APP_LIMITS.options) {
      errors.push(templateError(`${at}: Auswahl braucht 1–${MINI_APP_LIMITS.options} Optionen`));
    }
    const values = new Set<string>();
    for (const option of options) {
      if (!ID_PATTERN.test(option.value) || values.has(option.value)) errors.push(templateError(`${at}: Optionsschlüssel ungültig`));
      values.add(option.value);
      if (!checkText(option.label, MINI_APP_LIMITS.labelMax)) errors.push(templateError(`${at}: Optionsbezeichnung fehlt`));
      if (!inRange(toScaled(option.amount))) errors.push(templateError(`${at}: Optionswert ungültig oder außerhalb des Wertebereichs`));
    }
    if (field.default !== undefined && !values.has(String(field.default))) {
      errors.push(templateError(`${at}: Vorbelegung ist keine Option`));
    }
  } else if (field.options !== undefined) {
    errors.push(templateError(`${at}: Optionen nur bei Auswahlfeldern`));
  } else if (field.default !== undefined) {
    if (!inRange(toScaled(field.default))) {
      errors.push(templateError(`${at}: Vorbelegung außerhalb des Wertebereichs`));
    }
  }
}

/**
 * Prüft eine Vorlage vollständig. Eine Vorlage mit Fehlern wird nie
 * ausgewertet (`evaluateMiniApp` ruft diese Prüfung selbst auf).
 */
export function validateMiniAppTemplate(template: MiniAppTemplate): MiniAppError[] {
  const errors: MiniAppError[] = [];
  if (typeof template !== 'object' || template === null) return [templateError('Vorlage fehlt')];
  if (!ID_PATTERN.test(template.id ?? '') || template.id.length > MINI_APP_LIMITS.idMax) errors.push(templateError('ID ungültig'));
  if (!Number.isInteger(template.version) || template.version < 1) errors.push(templateError('Version ungültig'));
  if (!checkText(template.name, MINI_APP_LIMITS.labelMax)) errors.push(templateError('Name fehlt'));
  if (!checkText(template.summary, MINI_APP_LIMITS.noticeMax)) errors.push(templateError('Beschreibung fehlt'));
  if (!checkText(template.audience, MINI_APP_LIMITS.labelMax)) errors.push(templateError('Zielgruppe fehlt'));
  if (!checkText(template.notice, MINI_APP_LIMITS.noticeMax)) errors.push(templateError('Hinweis am Ergebnis fehlt'));

  const fields = Array.isArray(template.fields) ? template.fields : [];
  const steps = Array.isArray(template.steps) ? template.steps : [];
  if (fields.length < 1 || fields.length > MINI_APP_LIMITS.fields) errors.push(templateError(`1–${MINI_APP_LIMITS.fields} Felder erlaubt`));
  if (steps.length < 1 || steps.length > MINI_APP_LIMITS.steps) errors.push(templateError(`1–${MINI_APP_LIMITS.steps} Rechenschritte erlaubt`));

  const ids = new Set<string>();
  const fieldIds = new Set<string>();
  for (const field of fields) {
    if (!ID_PATTERN.test(field.id ?? '') || field.id.length > MINI_APP_LIMITS.idMax || ids.has(field.id)) {
      errors.push(templateError(`Feld-ID „${String(field.id)}" ungültig oder doppelt`));
    }
    ids.add(field.id);
    fieldIds.add(field.id);
    checkField(field, errors);
  }

  const earlier = new Set<string>();
  for (const step of steps) {
    if (!ID_PATTERN.test(step.id ?? '') || step.id.length > MINI_APP_LIMITS.idMax || ids.has(step.id)) {
      errors.push(templateError(`Schritt-ID „${String(step.id)}" ungültig oder doppelt`));
    }
    ids.add(step.id);
    if (!checkText(step.label, MINI_APP_LIMITS.labelMax)) errors.push(templateError(`Schritt ${step.id}: Bezeichnung fehlt`));
    if (!['currency', 'number', 'percent'].includes(step.format)) errors.push(templateError(`Schritt ${step.id}: Format ungültig`));
    checkExpr(step.expr, fieldIds, earlier, 1, errors, `Schritt ${step.id}`);
    earlier.add(step.id);
  }

  const shown = [template.result?.primary, ...(template.result?.lines ?? [])];
  for (const id of shown) {
    if (typeof id !== 'string' || !earlier.has(id)) errors.push(templateError(`Ergebnis verweist auf unbekannten Schritt „${String(id)}"`));
  }
  return errors;
}

// ── Eingaben ─────────────────────────────────────────────────────────────

/**
 * Liest die Eingaben eines Besuchers. Nur Felder der Vorlage werden
 * gelesen; zusätzliche Schlüssel werden ignoriert. Werte sind Festkomma.
 */
export function parseMiniAppInputs(
  template: MiniAppTemplate,
  raw: Record<string, unknown>,
): { ok: true; values: Map<string, bigint> } | { ok: false; errors: MiniAppError[] } {
  const errors: MiniAppError[] = [];
  const values = new Map<string, bigint>();
  const source = typeof raw === 'object' && raw !== null ? raw : {};

  for (const field of template.fields) {
    const given = Object.prototype.hasOwnProperty.call(source, field.id) ? source[field.id] : undefined;
    const empty = given === undefined || given === null || (typeof given === 'string' && given.trim() === '');
    const input = empty ? field.default : given;

    if (input === undefined) {
      if (field.required) errors.push({ at: field.id, code: 'missing', message: `${field.label}: Angabe fehlt` });
      else values.set(field.id, 0n);
      continue;
    }

    if (field.kind === 'select') {
      const option = (field.options ?? []).find((o) => o.value === String(input));
      if (!option) {
        errors.push({ at: field.id, code: 'unknown_option', message: `${field.label}: Auswahl ungültig` });
        continue;
      }
      values.set(field.id, toScaled(option.amount) as bigint);
      continue;
    }

    const scaled = toScaled(input);
    if (scaled === null) {
      errors.push({ at: field.id, code: 'invalid_number', message: `${field.label}: keine gültige Zahl (höchstens zwei Nachkommastellen)` });
      continue;
    }
    const min = toScaled(field.min ?? 0) as bigint;
    const max = toScaled(field.max ?? MINI_APP_LIMITS.valueMax) as bigint;
    if (scaled < min || scaled > max) {
      errors.push({ at: field.id, code: 'out_of_range', message: `${field.label}: Wert außerhalb ${formatScaled(min)} – ${formatScaled(max)}` });
      continue;
    }
    values.set(field.id, scaled);
  }
  return errors.length ? { ok: false, errors } : { ok: true, values };
}

// ── Auswertung ───────────────────────────────────────────────────────────

class EvalError extends Error {
  readonly code: 'division_by_zero' | 'overflow';
  constructor(code: 'division_by_zero' | 'overflow') {
    super(code);
    this.code = code;
  }
}

function guard(v: bigint): bigint {
  if (v > VALUE_MAX_INTERNAL || v < -VALUE_MAX_INTERNAL) throw new EvalError('overflow');
  return v;
}

/** Interner Wert ⇒ Ein-/Ausgabeskala (kaufmännisch gerundet). */
function toOuter(v: bigint): bigint {
  return divRound(v, K);
}

function evalExpr(expr: MiniAppExpr, inputs: Map<string, bigint>, steps: Map<string, bigint>): bigint {
  if ('const' in expr) return guard((toScaled(expr.const) as bigint) * K);
  if ('field' in expr) return inputs.get(expr.field) ?? 0n;
  if ('ref' in expr) return steps.get(expr.ref) ?? 0n;
  const args = expr.args.map((a) => evalExpr(a, inputs, steps));
  switch (expr.op) {
    case 'add':
      return guard(args.reduce((a, b) => a + b, 0n));
    case 'sub':
      return guard(args.slice(1).reduce((a, b) => a - b, args[0]));
    case 'mul':
      return guard(args.slice(1).reduce((a, b) => guard(divRound(a * b, ISCALE)), args[0]));
    case 'div':
      if (args[1] === 0n) throw new EvalError('division_by_zero');
      return guard(divRound(args[0] * ISCALE, args[1]));
    case 'percent':
      return guard(divRound(args[0] * args[1], ISCALE * 100n));
    case 'min':
      return args.reduce((a, b) => (b < a ? b : a));
    case 'max':
      return args.reduce((a, b) => (b > a ? b : a));
    case 'ceilTo': {
      const [value, step] = args;
      if (step <= 0n) throw new EvalError('division_by_zero');
      const q = value / step;
      const r = value % step;
      return guard((r > 0n ? q + 1n : q) * step);
    }
  }
}

function line(step: MiniAppStep, internal: bigint): MiniAppResultLine {
  const scaled = toOuter(internal);
  return { id: step.id, label: step.label, scaled: Number(scaled), formatted: formatValue(scaled, step.format, step.unit) };
}

/**
 * Wertet eine Vorlage mit den Eingaben eines Besuchers aus. Dieselbe
 * Funktion läuft im Browser (Vorschau) und serverseitig (Neuberechnung bei
 * einer Anfrage) — ein Ergebnis aus dem Request-Body wird nie übernommen.
 */
export function evaluateMiniApp(template: MiniAppTemplate, raw: Record<string, unknown>): MiniAppEvaluation {
  const templateErrors = validateMiniAppTemplate(template);
  if (templateErrors.length) return { ok: false, errors: templateErrors };

  const parsed = parseMiniAppInputs(template, raw);
  if (!parsed.ok) return parsed;

  const inputs = new Map<string, bigint>();
  for (const [id, v] of parsed.values) inputs.set(id, v * K);
  const results = new Map<string, bigint>();
  for (const step of template.steps) {
    try {
      const raw = evalExpr(step.expr, inputs, results);
      // Geldschritte je Schritt auf Cent (kaufmännisch), Mengen ungerundet.
      results.set(step.id, step.format === 'currency' ? toOuter(raw) * K : raw);
    } catch (error) {
      const code = error instanceof EvalError ? error.code : 'overflow';
      const message = code === 'division_by_zero' ? `${step.label}: Division durch 0` : `${step.label}: Wert zu groß`;
      return { ok: false, errors: [{ at: step.id, code, message }] };
    }
  }

  const byId = new Map(template.steps.map((s) => [s.id, s]));
  const primaryStep = byId.get(template.result.primary) as MiniAppStep;
  return {
    ok: true,
    primary: line(primaryStep, results.get(primaryStep.id) as bigint),
    lines: template.result.lines.map((id) => line(byId.get(id) as MiniAppStep, results.get(id) as bigint)),
    notice: template.notice,
  };
}
