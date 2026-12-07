/**
 * P1-09 Export der Anfragen: CSV-Injection wird entschärft, Quoting nach
 * RFC 4180, Zusatzfelder als eigene Spalten, JSON vollständig.
 */
import { describe, expect, it } from 'vitest';
import {
  escapeCsvCell,
  exportFileName,
  inquiriesToCsv,
  inquiriesToJson,
  isRetentionDays,
  RETENTION_OPTIONS,
} from '../../src/features/site-inbox/export';
import type { SiteInquiry } from '../../src/features/site-inbox/api';

function inquiry(over: Partial<SiteInquiry> = {}): SiteInquiry {
  return {
    id: 'i-1',
    website_project_id: 'p-1',
    form_kind: 'contact-form',
    contact_name: 'Erika Muster',
    contact_email: 'erika@kunde.example',
    contact_phone: null,
    message: 'Hallo',
    preferred_slot: null,
    extra_fields: {},
    consent_at: null,
    created_at: '2026-12-01T10:00:00Z',
    delete_after: '2027-05-30T10:00:00Z',
    ...over,
  };
}

describe('escapeCsvCell', () => {
  it.each(['=1+1', '+49 170', '-2+3', '@SUM(A1)', '\t=cmd', '\r=cmd', '=HYPERLINK("http://x")'])(
    'entschärft Formelanfang %j',
    (v) => {
      const out = escapeCsvCell(v);
      expect(out.startsWith(`"'`)).toBe(true);
    },
  );

  it('quotet immer und verdoppelt Anführungszeichen', () => {
    expect(escapeCsvCell('a"b')).toBe('"a""b"');
    expect(escapeCsvCell('a;b\nc')).toBe('"a;b\nc"');
    expect(escapeCsvCell('=x"y')).toBe(`"'=x""y"`);
  });

  it('lässt harmlose Werte unverändert und macht aus null eine leere Zelle', () => {
    expect(escapeCsvCell('Hallo')).toBe('"Hallo"');
    expect(escapeCsvCell('1+1')).toBe('"1+1"');
    expect(escapeCsvCell(null)).toBe('""');
    expect(escapeCsvCell(undefined)).toBe('""');
    expect(escapeCsvCell(42)).toBe('"42"');
  });
});

describe('inquiriesToCsv', () => {
  it('BOM, Semikolon, CRLF; Zusatzfelder als feld_<name>, Kopfzeilen entschärft', () => {
    const csv = inquiriesToCsv([
      inquiry({ message: '=IMPORTXML("http://evil")', extra_fields: { firma: '@ACME', '=kopf': 'x' } }),
      inquiry({ id: 'i-2', contact_name: '-Max', extra_fields: {} }),
    ]);
    expect(csv.startsWith('﻿')).toBe(true);
    const lines = csv.slice(1).split('\r\n');
    expect(lines.at(-1)).toBe('');
    const header = lines[0]!.split(';');
    expect(header[0]).toBe('"id"');
    expect(header).toContain('"feld_firma"');
    expect(header).toContain('"feld_=kopf"');
    expect(lines[1]).toContain(`"'=IMPORTXML(""http://evil"")"`);
    expect(lines[1]).toContain(`"'@ACME"`);
    expect(lines[2]).toContain(`"'-Max"`);
    // Kein Feld beginnt nach dem Quote ungeschützt mit einem Formelzeichen.
    for (const line of lines.filter(Boolean)) {
      for (const cell of line.split(';')) expect(cell).not.toMatch(/^"[=+\-@]/);
    }
  });

  it('leere Liste ergibt nur die Kopfzeile', () => {
    const csv = inquiriesToCsv([]);
    expect(csv.slice(1).split('\r\n').filter(Boolean)).toHaveLength(1);
  });
});

describe('inquiriesToJson', () => {
  it('enthält alle Anfragen unverändert plus Metadaten', () => {
    const rows = [inquiry({ extra_fields: { firma: '=x' } })];
    const parsed = JSON.parse(inquiriesToJson(rows, { tenantId: 't-1', exportedAt: '2026-12-07T00:00:00Z' }));
    expect(parsed).toEqual({ exported_at: '2026-12-07T00:00:00Z', tenant_id: 't-1', count: 1, inquiries: rows });
  });
});

describe('Fristen und Dateiname', () => {
  it('nur erlaubte Fristen', () => {
    expect([...RETENTION_OPTIONS]).toEqual([30, 60, 90, 180, 365]);
    expect(isRetentionDays(180)).toBe(true);
    expect(isRetentionDays(45)).toBe(false);
    expect(isRetentionDays('180')).toBe(false);
  });

  it('Dateiname ohne Doppelpunkte', () => {
    expect(exportFileName('csv', new Date('2026-12-07T08:09:10Z'))).toBe('anfragen-2026-12-07-08-09-10.csv');
  });
});
