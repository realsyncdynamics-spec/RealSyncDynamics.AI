// Export und Fristen der Anfragen-Inbox (P1-09, SYNC Pages).
//
// Reine Funktionen ohne Netz- oder DOM-Zugriff, damit sie einzeln testbar
// sind (test/features/site-inbox-export.test.ts). Die Daten kommen aus den
// RLS-gefilterten Lesezugriffen in ./api.ts — der Export enthält nie mehr,
// als der angemeldete Nutzer ohnehin lesen darf.

import type { SiteInquiry } from './api';

/** Erlaubte Aufbewahrungsfristen in Tagen — Spiegel des DB-CHECK in 20261207191500. */
export const RETENTION_OPTIONS = [30, 60, 90, 180, 365] as const;
export type RetentionDays = (typeof RETENTION_OPTIONS)[number];
export const DEFAULT_RETENTION_DAYS: RetentionDays = 180;

export function isRetentionDays(n: unknown): n is RetentionDays {
  return typeof n === 'number' && (RETENTION_OPTIONS as readonly number[]).includes(n);
}

export const CSV_SEPARATOR = ';';

// Zeichen, mit denen Tabellenprogramme eine Zelle als Formel deuten
// (OWASP „CSV Injection“): = + - @ sowie Tab und Wagenrücklauf.
const FORMULA_START = /^[=+\-@\t\r]/;

/**
 * Eine Zelle sicher für CSV aufbereiten:
 *   1. Formelanfang durch vorangestelltes Apostroph entschärfen.
 *   2. Immer in Anführungszeichen setzen, innere `"` verdoppeln (RFC 4180).
 */
export function escapeCsvCell(value: unknown): string {
  let s = value === null || value === undefined ? '' : String(value);
  if (FORMULA_START.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

const BASE_COLUMNS: ReadonlyArray<{ header: string; get: (q: SiteInquiry) => unknown }> = [
  { header: 'id', get: (q) => q.id },
  { header: 'eingegangen_am', get: (q) => q.created_at },
  { header: 'formular', get: (q) => q.form_kind },
  { header: 'website_projekt_id', get: (q) => q.website_project_id },
  { header: 'name', get: (q) => q.contact_name },
  { header: 'e_mail', get: (q) => q.contact_email },
  { header: 'telefon', get: (q) => q.contact_phone },
  { header: 'nachricht', get: (q) => q.message },
  { header: 'wunschtermin', get: (q) => q.preferred_slot },
  { header: 'einwilligung_am', get: (q) => q.consent_at },
  { header: 'loeschfrist', get: (q) => q.delete_after },
];

/**
 * CSV mit Semikolon (Standard deutscher Tabellenprogramme), CRLF-Zeilenenden
 * und UTF-8-BOM. Zusatzfelder aus dem Blueprint werden zu eigenen Spalten
 * `feld_<name>`; auch Kopfzeilen werden entschärft.
 */
export function inquiriesToCsv(rows: readonly SiteInquiry[]): string {
  const extraKeys = [...new Set(rows.flatMap((r) => Object.keys(r.extra_fields ?? {})))].sort();
  const header = [...BASE_COLUMNS.map((c) => c.header), ...extraKeys.map((k) => `feld_${k}`)];
  const lines = [header.map(escapeCsvCell).join(CSV_SEPARATOR)];
  for (const r of rows) {
    const cells = [
      ...BASE_COLUMNS.map((c) => c.get(r)),
      ...extraKeys.map((k) => r.extra_fields?.[k] ?? ''),
    ];
    lines.push(cells.map(escapeCsvCell).join(CSV_SEPARATOR));
  }
  return `﻿${lines.join('\r\n')}\r\n`;
}

export function inquiriesToJson(
  rows: readonly SiteInquiry[],
  meta: { tenantId: string; exportedAt: string },
): string {
  return `${JSON.stringify(
    { exported_at: meta.exportedAt, tenant_id: meta.tenantId, count: rows.length, inquiries: rows },
    null,
    2,
  )}\n`;
}

export function exportFileName(format: 'csv' | 'json', now: Date): string {
  const stamp = now.toISOString().slice(0, 19).replace(/[:T]/g, '-');
  return `anfragen-${stamp}.${format}`;
}
