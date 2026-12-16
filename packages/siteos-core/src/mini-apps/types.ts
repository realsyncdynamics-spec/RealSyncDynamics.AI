// Mini-App-Vorlagen (MA-02) — Datenmodell.
//
// Eine Mini-App ist eine deklarative Vorlage: Eingabefelder → Rechenschritte
// → Ergebnis. Sie enthält keinen ausführbaren Code. Rechenschritte sind ein
// kleiner, geschlossener Ausdrucksbaum (keine Zeichenketten-Formeln, kein
// `eval`), den `evaluateMiniApp` deterministisch und ganzzahlig auswertet.
//
// Einordnung (E-MA-1, 13.12.2026): Mini Apps sind ein Modul von SYNC Pages,
// keine eigene Produktkategorie. Dieses Modell ist reine Logik ohne UI,
// ohne Datenbank und ohne KI-Aufruf.

/** Feldarten. Alle Zahlen werden als Festkomma mit zwei Nachkommastellen geführt. */
export type MiniAppFieldKind = 'number' | 'currency' | 'percent' | 'select';

export interface MiniAppSelectOption {
  /** Stabiler Schlüssel, der im Formular übertragen wird. */
  value: string;
  label: string;
  /** Zahlenwert der Option (z. B. 19 für 19 %). */
  amount: number;
}

export interface MiniAppField {
  id: string;
  label: string;
  kind: MiniAppFieldKind;
  /** Einheit für die Anzeige, z. B. „Std.", „m²", „km". */
  unit?: string;
  help?: string;
  /** Untergrenze (inklusive). Standard 0 — negative Eingaben sind nie erlaubt. */
  min?: number;
  /** Obergrenze (inklusive). Standard `MINI_APP_LIMITS.valueMax`. */
  max?: number;
  /** Vorbelegung. Bei `select` der `value` einer Option. */
  default?: number | string;
  /** Pflichtfeld. Ohne Vorbelegung muss der Besucher selbst wählen. */
  required: boolean;
  options?: MiniAppSelectOption[];
}

/** Rechenoperationen. Bewusst klein gehalten; Erweiterung nur mit Test. */
export type MiniAppOp =
  | 'add' // Summe aller Argumente
  | 'sub' // erstes minus alle weiteren
  | 'mul' // Produkt aller Argumente
  | 'div' // erstes geteilt durch zweites; Division durch 0 ⇒ Fehler
  | 'percent' // args[0] * args[1] / 100
  | 'min'
  | 'max'
  | 'ceilTo'; // args[0] auf das nächste Vielfache von args[1] aufrunden

export type MiniAppExpr =
  | { const: number }
  | { field: string }
  | { ref: string }
  | { op: MiniAppOp; args: MiniAppExpr[] };

export type MiniAppValueFormat = 'currency' | 'number' | 'percent';

export interface MiniAppStep {
  id: string;
  label: string;
  expr: MiniAppExpr;
  format: MiniAppValueFormat;
  unit?: string;
}

export interface MiniAppTemplate {
  id: string;
  /** Wird bei jeder inhaltlichen Änderung erhöht; Seiten speichern die Version mit. */
  version: number;
  name: string;
  summary: string;
  /** Zielgruppe in Klartext, z. B. „Handwerksbetriebe". */
  audience: string;
  fields: MiniAppField[];
  /** Rechenschritte in Reihenfolge; ein Schritt darf nur frühere Schritte referenzieren. */
  steps: MiniAppStep[];
  result: {
    /** Hauptergebnis (Schritt-ID). */
    primary: string;
    /** Zusätzlich angezeigte Zwischenwerte (Schritt-IDs), in Reihenfolge. */
    lines: string[];
  };
  /** Fester Hinweis am Ergebnis. Nicht leer. */
  notice: string;
}

export interface MiniAppResultLine {
  id: string;
  label: string;
  /** Festkomma: Wert × 100. */
  scaled: number;
  formatted: string;
}

export type MiniAppEvaluation =
  | { ok: true; primary: MiniAppResultLine; lines: MiniAppResultLine[]; notice: string }
  | { ok: false; errors: MiniAppError[] };

export interface MiniAppError {
  /** Feld- oder Schritt-ID, sonst `template`. */
  at: string;
  code:
    | 'missing'
    | 'invalid_number'
    | 'out_of_range'
    | 'unknown_option'
    | 'division_by_zero'
    | 'overflow'
    | 'invalid_template';
  message: string;
}
