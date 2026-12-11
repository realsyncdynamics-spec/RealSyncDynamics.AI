/** CSV transport helpers for the dashboard CRM. No storage or authorization side effects.
 * Import mapping, duplicate resolution and authorization belong to the CRM service.
 */
export type CrmCsvDelimiter = ',' | ';';
export type CrmCsvRow = { line: number; cells: string[] };
export class CrmCsvError extends Error {
  constructor(public readonly line: number, message: string) {
    super('Zeile ' + line + ': ' + message);
    this.name = 'CrmCsvError';
  }
}

const MAX_CHARS = 2_000_000;
const MAX_ROWS = 10_001; // header + data rows
const MAX_COLUMNS = 100;
const MAX_CELL_CHARS = 32_000;

/** Strict CSV syntax; accepts quoted multiline values, CRLF, LF and optional BOM.
 * Malformed syntax is fatal; variable row widths remain available for the preview
 * to report as individual invalid rows. The caller must not write on parse errors.
 */
export function parseCrmCsv(input: string, delimiter: CrmCsvDelimiter = ';'): CrmCsvRow[] {
  if (delimiter !== ',' && delimiter !== ';') throw new CrmCsvError(1, 'Ungültiges Trennzeichen');
  if (input.length > MAX_CHARS) throw new CrmCsvError(1, 'Datei zu groß');
  const text = input.replace(/^\uFEFF/, '');
  const rows: CrmCsvRow[] = [];
  let cells: string[] = [];
  let cell = '';
  let line = 1;
  let rowLine = 1;
  let state: 'start' | 'plain' | 'quoted' | 'closed' = 'start';
  const append = (value: string) => {
    cell += value;
    if (cell.length > MAX_CELL_CHARS) throw new CrmCsvError(line, 'Feld zu lang');
  };
  const pushCell = () => {
    cells.push(cell);
    if (cells.length > MAX_COLUMNS) throw new CrmCsvError(rowLine, 'Zu viele Spalten');
    cell = '';
    state = 'start';
  };
  const pushRow = () => {
    pushCell();
    rows.push({ line: rowLine, cells });
    if (rows.length > MAX_ROWS) throw new CrmCsvError(rowLine, 'Zu viele Datensätze');
    cells = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === '\0') throw new CrmCsvError(line, 'Ungültiges Nullzeichen');
    if (state === 'quoted') {
      if (ch === '"') {
        if (text[i + 1] === '"') { append('"'); i++; }
        else state = 'closed';
      } else if (ch === '\r' || ch === '\n') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        append('\n');
        line++;
      } else append(ch);
      continue;
    }
    if (ch === delimiter) { pushCell(); continue; }
    if (ch === '\r' || ch === '\n') {
      pushRow();
      if (ch === '\r' && text[i + 1] === '\n') i++;
      line++;
      rowLine = line;
      continue;
    }
    if (state === 'closed') throw new CrmCsvError(line, 'Zeichen nach geschlossenem Anführungszeichen');
    if (ch === '"') {
      if (state !== 'start') throw new CrmCsvError(line, 'Anführungszeichen in unmaskiertem Feld');
      state = 'quoted';
    } else {
      append(ch);
      state = 'plain';
    }
  }
  if (state === 'quoted') throw new CrmCsvError(line, 'Nicht geschlossenes Anführungszeichen');
  if (state !== 'start' || cells.length > 0) pushRow();
  return rows;
}

/** Neutralize formula prefixes, including whitespace/control-prefixed variants.
 * Always quote and double inner quotes to prevent delimiter/row escape.
 * The apostrophe is an intentional data change for spreadsheet-safe export;
 * this is not a lossless backup format.
 */
export function encodeCrmCsvCell(value: string | null | undefined): string {
  const raw = value ?? '';
  const dangerous = /^[\s\u0000-\u001f\u007f\uFEFF\u200B-\u200F\u202A-\u202E\u2060-\u206F]*[=+\-@＝＋－＠]/u.test(raw)
    || /^[\t\r\n]/u.test(raw);
  const safe = dangerous ? "'" + raw : raw;
  return '"' + safe.replace(/"/g, '""') + '"';
}

export function serializeCrmCsv(rows: readonly (readonly (string | null | undefined)[])[], delimiter: CrmCsvDelimiter = ';'): string {
  if (delimiter !== ',' && delimiter !== ';') throw new CrmCsvError(1, 'Ungültiges Trennzeichen');
  return rows.map(row => row.map(encodeCrmCsvCell).join(delimiter)).join('\r\n');
}
