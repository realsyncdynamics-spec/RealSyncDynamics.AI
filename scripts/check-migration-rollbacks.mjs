#!/usr/bin/env node
// Rollback-Pflicht fuer neue Migrationen (DB-ROLLBACK-01).
//
// Jede Migration unter supabase/migrations/ mit einer Version NACH
// REQUIRED_AFTER braucht eine gleichnamige Datei unter supabase/rollback/.
// Ein Skelett erzeugt `npm run migrate:rollback-skeleton -- <migration>`.
//
// Altbestand bis einschliesslich REQUIRED_AFTER (Stand main bei Einfuehrung:
// 20261207150000_sync_action_approvals) ist ausgenommen und wird nur gezaehlt.
// Die Grenze ist bewusst eine feste Version und kein "neu gegenueber main":
// Sonst haengt das Ergebnis davon ab, gegen welchen Stand man vergleicht, und
// eine Migration verliert die Pflicht in dem Moment, in dem sie gemergt ist.
//
// Ausnahme je Migration (z. B. reine Datenkorrektur, die sich nicht umkehren
// laesst) — als Vermerk in der Migration selbst, mit Begruendung:
//
//   -- rollback: none — <Begruendung, mind. 10 Zeichen>
//
// Geprueft wird:
//   1) Pflicht-Migration ohne Rollback und ohne Vermerk        → FEHLER
//   2) Rollback-Datei ohne ausfuehrbaren Inhalt (nur Kommentar) → FEHLER
//   3) Vermerk ohne ausreichende Begruendung                    → FEHLER
//   4) Rollback ohne gleichnamige Migration (verwaist)          → WARNUNG
//   5) Rollback mit `review-status: UNGEPRÜFT` (Generator-Skelett) → WARNUNG
//
// Der Check liest nur Dateien. Er fuehrt nichts gegen eine Datenbank aus.
//
// Exit: 0 = ok (ggf. mit Warnungen) · 1 = Befund · 2 = Fehlbedienung.
//
// Nutzung:
//   npm run check:migration-rollbacks

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MIGRATIONS_DIR, REVIEW_MARKER, ROLLBACK_DIR, maskSql, versionOf } from './generate-migration-rollback.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Hoechste Version auf main bei Einfuehrung des Checks. Danach gilt die Pflicht. */
export const REQUIRED_AFTER = '20261207150000';

const OPT_OUT = /^[ \t]*--[ \t]*rollback:[ \t]*none\b[ \t]*[—–:-]?[ \t]*(.*)$/im;

/** Vermerk `-- rollback: none — Grund`; null wenn keiner. */
export function optOut(sql) {
  const m = OPT_OUT.exec(sql);
  return m ? { reason: m[1].trim() } : null;
}

/** Hat die Rollback-Datei mindestens eine Anweisung ausser BEGIN/COMMIT? */
export function hasStatements(sql) {
  return maskSql(sql)
    .split(';')
    .map((s) => s.trim())
    .some((s) => s && !/^(BEGIN|COMMIT|START\s+TRANSACTION|END)$/i.test(s));
}

/**
 * Reine Pruefung, ohne Dateisystem.
 * @param {{ migrations: Array<{file:string, sql:string}>, rollbacks: Array<{file:string, sql:string}>, requiredAfter?: string }} input
 */
export function evaluate({ migrations, rollbacks, requiredAfter = REQUIRED_AFTER }) {
  const errors = [];
  const warnings = [];
  const rb = new Map(rollbacks.map((r) => [r.file, r.sql]));
  const migFiles = new Set(migrations.map((m) => m.file));
  let legacyWithout = 0;
  let checked = 0;

  for (const { file, sql } of migrations) {
    const v = versionOf(file);
    if (!v || v <= requiredAfter) {
      if (!rb.has(file)) legacyWithout++;
      continue;
    }
    checked++;
    const opt = optOut(sql);
    if (rb.has(file)) {
      if (!hasStatements(rb.get(file))) errors.push(`${ROLLBACK_DIR}/${file}: keine ausfuehrbare Anweisung.`);
      continue;
    }
    if (opt) {
      if (opt.reason.length < 10) errors.push(`${MIGRATIONS_DIR}/${file}: "-- rollback: none" ohne Begruendung (mind. 10 Zeichen).`);
      continue;
    }
    errors.push(`${MIGRATIONS_DIR}/${file}: Rollback fehlt — erwartet ${ROLLBACK_DIR}/${file}.`);
  }

  for (const { file, sql } of rollbacks) {
    if (!migFiles.has(file)) warnings.push(`${ROLLBACK_DIR}/${file}: keine gleichnamige Migration (umbenannt?).`);
    if (sql.includes(REVIEW_MARKER)) warnings.push(`${ROLLBACK_DIR}/${file}: Generator-Skelett, noch nicht von Hand geprueft.`);
  }

  return { errors, warnings, legacyWithout, checked };
}

function readDir(rel) {
  const dir = join(ROOT, rel);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((file) => ({ file, sql: readFileSync(join(dir, file), 'utf8') }));
}

function main() {
  const migrations = readDir(MIGRATIONS_DIR);
  if (!migrations.length) {
    console.error(`❌ ${MIGRATIONS_DIR} leer oder nicht gefunden.`);
    process.exit(2);
  }
  const { errors, warnings, legacyWithout, checked } = evaluate({ migrations, rollbacks: readDir(ROLLBACK_DIR) });
  const annotate = (level, msg) => {
    if (process.env.GITHUB_ACTIONS) console.log(`::${level} title=Migrations-Rollback::${msg}`);
  };

  console.log(`Rollback-Pflicht ab Version > ${REQUIRED_AFTER}: ${checked} Migration(en) geprueft. ` +
    `Altbestand ohne Rollback (ausgenommen): ${legacyWithout}.`);
  for (const w of warnings) { console.warn(`⚠️  ${w}`); annotate('warning', w); }

  if (errors.length) {
    console.error('\n❌ Migrations-Rollback-Check FEHLER:');
    for (const e of errors) { console.error(`   - ${e}`); annotate('error', e); }
    console.error('\nBehebung: Skelett erzeugen und von Hand pruefen:\n' +
      '   npm run migrate:rollback-skeleton -- supabase/migrations/<datei>.sql\n' +
      'Laesst sich die Migration nicht umkehren, traegt sie den Vermerk\n' +
      '   -- rollback: none — <Begruendung>');
    process.exit(1);
  }
  console.log('✅ Jede pflichtige Migration hat ein Rollback.');
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) main();
