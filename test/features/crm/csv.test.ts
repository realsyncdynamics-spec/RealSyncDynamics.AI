import { describe, expect, it } from 'vitest';
import { CrmCsvError, encodeCrmCsvCell, parseCrmCsv, serializeCrmCsv } from '../../../src/features/crm/csv';

describe('CRM CSV transport', () => {
  it('reads German delimiter, BOM, quoted fields and multiline records', () => {
    expect(parseCrmCsv('\uFEFFName;Notiz\r\n"Muster; GmbH";"Zeile 1\r\nZeile ""2"""\r\nA;B')).toEqual([
      { line: 1, cells: ['Name', 'Notiz'] },
      { line: 2, cells: ['Muster; GmbH', 'Zeile 1\nZeile "2"'] },
      { line: 4, cells: ['A', 'B'] },
    ]);
  });
  it('preserves empty cells and mismatched row widths for preview validation', () => {
    expect(parseCrmCsv('Name,E-Mail\nA,\nB', ',')).toEqual([
      { line: 1, cells: ['Name', 'E-Mail'] }, { line: 2, cells: ['A', ''] }, { line: 3, cells: ['B'] },
    ]);
  });
  it('does not invent a trailing empty row', () => {
    expect(parseCrmCsv('A;B\n')).toHaveLength(1);
    expect(parseCrmCsv('')).toEqual([]);
  });
  it.each(['"offen', 'a"b', '"a"x', 'a\0b'])('rejects invalid CSV syntax: %s', value => {
    expect(() => parseCrmCsv(value)).toThrow(CrmCsvError);
  });
  it('enforces input, row, column and field bounds', () => {
    expect(() => parseCrmCsv('a'.repeat(2_000_001))).toThrow(CrmCsvError);
    expect(() => parseCrmCsv('x\n'.repeat(10_002))).toThrow(CrmCsvError);
    expect(() => parseCrmCsv(Array(101).fill('x').join(';'))).toThrow(CrmCsvError);
    expect(() => parseCrmCsv('a'.repeat(32_001))).toThrow(CrmCsvError);
  });
  it.each(['=1+1', '+491234', '-1', '@SUM(A1)', '  =1', '\ttext', '\rtext', '\ntext', '＝1', '\u200B=1'])('neutralizes risky cells: %s', value => {
    expect(encodeCrmCsvCell(value)).toBe('"' + "'" + value + '"');
  });
  it('keeps delimiters and quotes inside the cell', () => {
    expect(parseCrmCsv(serializeCrmCsv([['Muster; GmbH', 'A "B"', null]]))).toEqual([
      { line: 1, cells: ['Muster; GmbH', 'A "B"', ''] },
    ]);
  });
});
