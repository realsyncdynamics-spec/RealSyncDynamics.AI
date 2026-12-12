#!/usr/bin/env node
// Rollback-Skelett fuer eine neue Migration erzeugen (DB-ROLLBACK-01).
//
// Liest eine Migration aus supabase/migrations/ und schreibt ein Skelett nach
// supabase/rollback/<gleicher Dateiname>. Das Skelett entfernt die Objekte,
// die die Migration NEU anlegt, in umgekehrter Reihenfolge:
//
//   Funktionen/Prozeduren, Tabellen, Views, Trigger, Policies (auf fremden
//   Tabellen), Indizes (auf fremden Tabellen), Typen, Domains, Sequenzen,
//   Schemas, per ALTER TABLE ergaenzte Spalten und Constraints, cron-Jobs.
//
// Was sich nicht mechanisch umkehren laesst, steht als "MANUELL"-Hinweis im
// Kopf: Datenaenderungen (INSERT/UPDATE/DELETE), GRANT/REVOKE auf bestehende
// Objekte, ALTER auf bestehende Spalten, DROP im Vorwaertslauf, DO-Bloecke,
// sowie CREATE OR REPLACE auf Objekte, die eine fruehere Migration schon
// angelegt hat. Bei letzteren wird NICHT gedroppt — ein DROP wuerde den
// Altbestand zerstoeren; der Hinweis nennt die Migration mit der alten
// Definition.
//
// Das Ergebnis ist ein SKELETT. Es traegt `review-status: UNGEPRUEFT` und muss
// von Hand geprueft werden. Das Skript fuehrt nichts gegen eine Datenbank aus.
//
// Nutzung:
//   npm run migrate:rollback-skeleton -- supabase/migrations/<datei>.sql
//   npm run migrate:rollback-skeleton -- <datei>.sql --stdout   (nur anzeigen)
//   npm run migrate:rollback-skeleton -- <datei>.sql --force    (ueberschreiben)
//
// Exit: 0 = geschrieben/ausgegeben · 1 = Rollback existiert schon · 2 = Fehlbedienung.

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const MIGRATIONS_DIR = 'supabase/migrations';
export const ROLLBACK_DIR = 'supabase/rollback';
export const REVIEW_MARKER = 'review-status: UNGEPRÜFT';

// ─── Lexer ──────────────────────────────────────────────────────────────────
//
// Kommentare und Dollar-Quote-Koerper werden vor dem Parsen ersetzt. Sonst
// zaehlt ein `CREATE TABLE` im Kommentar oder im Funktionskoerper mit. String-
// Literale bleiben stehen (cron.schedule('name', …) braucht den Namen), ihr
// Inhalt beendet aber keine Anweisung.

/** SQL ohne Kommentare, Dollar-Quote-Koerper durch `$body$` ersetzt. */
export function maskSql(sql) {
  let out = '';
  let i = 0;
  const n = sql.length;
  while (i < n) {
    const c = sql[i];
    const c2 = sql.slice(i, i + 2);
    if (c2 === '--') {
      const end = sql.indexOf('\n', i);
      i = end === -1 ? n : end;
      out += ' ';
      continue;
    }
    if (c2 === '/*') {
      const end = sql.indexOf('*/', i + 2);
      i = end === -1 ? n : end + 2;
      out += ' ';
      continue;
    }
    if (c === "'") {
      let j = i + 1;
      while (j < n) {
        if (sql[j] === "'" && sql[j + 1] === "'") { j += 2; continue; }
        if (sql[j] === "'") break;
        j++;
      }
      out += sql.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    if (c === '$') {
      const m = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i));
      if (m) {
        const tag = m[0];
        const end = sql.indexOf(tag, i + tag.length);
        i = end === -1 ? n : end + tag.length;
        out += ' $body$ ';
        continue;
      }
    }
    out += c;
    i++;
  }
  return out;
}

/** Anweisungen (ohne `;`), leere entfernt, Whitespace normalisiert. */
export function splitStatements(masked) {
  // `;` in String-Literalen (COMMENT ON … IS '…; …') beendet nichts.
  return splitTopLevel(masked, ';')
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

// ─── Bezeichner ─────────────────────────────────────────────────────────────

const ID = String.raw`(?:"[^"]+"|[A-Za-z_][A-Za-z0-9_$]*)`;
const QID = String.raw`(${ID}(?:\s*\.\s*${ID})?)`;

/** `Public."Foo"` → `public."Foo"`; ohne Schema → `public.` vorangestellt. */
export function qualify(name) {
  const parts = name.split('.').map((p) => p.trim()).map((p) => (p.startsWith('"') ? p : p.toLowerCase()));
  return parts.length === 1 ? `public.${parts[0]}` : parts.join('.');
}

/** Vergleichsschluessel ohne Anfuehrungszeichen. */
const key = (name) => qualify(name).replace(/"/g, '').toLowerCase();

// ─── Funktionssignatur ──────────────────────────────────────────────────────

const MULTIWORD_TYPE_START = new Set(['double', 'character', 'bit', 'timestamp', 'time', 'interval', 'national']);
const MODES = new Set(['in', 'out', 'inout', 'variadic']);

function splitTopLevel(s, sep = ',') {
  const parts = [];
  let depth = 0;
  let cur = '';
  let inStr = false;
  for (const ch of s) {
    if (ch === "'") inStr = !inStr;
    if (!inStr) {
      if (ch === '(' || ch === '[') depth++;
      if (ch === ')' || ch === ']') depth--;
      if (ch === sep && depth === 0) { parts.push(cur); cur = ''; continue; }
    }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur);
  return parts.map((p) => p.trim()).filter(Boolean);
}

/** Argumenttypen fuer DROP FUNCTION aus der Parameterliste (ohne OUT). */
export function argTypes(paramList) {
  const types = [];
  for (const raw of splitTopLevel(paramList)) {
    const noDefault = raw.replace(/\s+(DEFAULT\b|=)[\s\S]*$/i, '').trim();
    let tokens = noDefault.split(/\s+/);
    let mode = 'in';
    if (MODES.has(tokens[0].toLowerCase()) && tokens.length > 1) {
      mode = tokens[0].toLowerCase();
      tokens = tokens.slice(1);
    }
    if (mode === 'out') continue;
    const first = tokens[0];
    const isName = tokens.length >= 2
      && !MULTIWORD_TYPE_START.has(first.toLowerCase())
      && !/[.([]/.test(first);
    const type = (isName ? tokens.slice(1) : tokens).join(' ');
    types.push(mode === 'variadic' ? `VARIADIC ${type}` : type);
  }
  return types;
}

/** Inhalt der ersten balancierten Klammer ab `from`. */
function balancedParens(s, from) {
  const start = s.indexOf('(', from);
  if (start === -1) return null;
  let depth = 0;
  for (let i = start; i < s.length; i++) {
    if (s[i] === '(') depth++;
    if (s[i] === ')') { depth--; if (depth === 0) return s.slice(start + 1, i); }
  }
  return null;
}

// ─── Parser ─────────────────────────────────────────────────────────────────

const RE = {
  table: new RegExp(String.raw`^CREATE\s+(?:(?:GLOBAL|LOCAL)\s+)?(?:TEMP(?:ORARY)?\s+|UNLOGGED\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?${QID}`, 'i'),
  index: new RegExp(String.raw`^CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:CONCURRENTLY\s+)?(?:IF\s+NOT\s+EXISTS\s+)?${QID}\s+ON\s+(?:ONLY\s+)?${QID}`, 'i'),
  func: new RegExp(String.raw`^CREATE\s+(OR\s+REPLACE\s+)?(FUNCTION|PROCEDURE)\s+${QID}\s*\(`, 'i'),
  trigger: new RegExp(String.raw`^CREATE\s+(?:OR\s+REPLACE\s+)?(?:CONSTRAINT\s+)?TRIGGER\s+${QID}\s[\s\S]*?\bON\s+${QID}`, 'i'),
  policy: new RegExp(String.raw`^CREATE\s+POLICY\s+(${ID})\s+ON\s+${QID}`, 'i'),
  view: new RegExp(String.raw`^CREATE\s+(OR\s+REPLACE\s+)?(MATERIALIZED\s+)?VIEW\s+(?:IF\s+NOT\s+EXISTS\s+)?${QID}`, 'i'),
  type: new RegExp(String.raw`^CREATE\s+TYPE\s+${QID}`, 'i'),
  domain: new RegExp(String.raw`^CREATE\s+DOMAIN\s+${QID}`, 'i'),
  sequence: new RegExp(String.raw`^CREATE\s+SEQUENCE\s+(?:IF\s+NOT\s+EXISTS\s+)?${QID}`, 'i'),
  schema: new RegExp(String.raw`^CREATE\s+SCHEMA\s+(?:IF\s+NOT\s+EXISTS\s+)?(${ID})`, 'i'),
  alterTable: new RegExp(String.raw`^ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?${QID}\s+([\s\S]*)$`, 'i'),
  cron: /cron\s*\.\s*schedule\s*\(\s*'([^']+)'\s*,/gi,
};

const ADD_COL = new RegExp(String.raw`^ADD\s+(?:COLUMN\s+)?(?:IF\s+NOT\s+EXISTS\s+)?(${ID})`, 'i');
const ADD_CON = new RegExp(String.raw`^ADD\s+CONSTRAINT\s+(${ID})`, 'i');
const ADD_KEYWORDS = /^ADD\s+(PRIMARY|UNIQUE|FOREIGN|CHECK|EXCLUDE|CONSTRAINT)\b/i;
// ALTER TABLE-Klauseln, die nur Objekte dieser Migration betreffen duerfen,
// ohne einen Hinweis auszuloesen (RLS an, Kommentar, Owner).
const HARMLESS_ALTER = /^(ENABLE|FORCE)\s+ROW\s+LEVEL\s+SECURITY$|^OWNER\s+TO\b/i;
// Anweisungen, die keinen Rollback brauchen.
const IGNORE = /^(BEGIN|COMMIT|SET\b|RESET\b|COMMENT\s+ON|NOTIFY\b|ANALYZE\b|SELECT\s+pg_notify)/i;

/**
 * Objekte in Anlage-Reihenfolge plus Hinweise.
 * @returns {{ ops: Array<object>, manual: string[] }}
 */
export function parseMigration(sql) {
  const ops = [];
  const manual = [];
  const created = new Set(); // "<kind>:<key>"
  const short = (s) => (s.length > 110 ? `${s.slice(0, 107)}…` : s);

  for (const st of splitStatements(maskSql(sql))) {
    let m;
    if ((m = RE.table.exec(st))) {
      ops.push({ kind: 'table', name: qualify(m[1]) });
      created.add(`table:${key(m[1])}`);
    } else if ((m = RE.index.exec(st))) {
      ops.push({ kind: 'index', name: qualify(m[1]), table: qualify(m[2]) });
    } else if ((m = RE.func.exec(st))) {
      const params = balancedParens(st, m.index + m[0].length - 1) ?? '';
      ops.push({
        kind: m[2].toLowerCase(),
        name: qualify(m[3]),
        args: argTypes(params),
        orReplace: Boolean(m[1]),
      });
      created.add(`func:${key(m[3])}`);
    } else if ((m = RE.trigger.exec(st))) {
      ops.push({ kind: 'trigger', name: m[1], table: qualify(m[2]) });
    } else if ((m = RE.policy.exec(st))) {
      ops.push({ kind: 'policy', name: m[1], table: qualify(m[2]) });
    } else if ((m = RE.view.exec(st))) {
      ops.push({ kind: m[2] ? 'materialized view' : 'view', name: qualify(m[3]), orReplace: Boolean(m[1]) });
    } else if ((m = RE.type.exec(st))) {
      ops.push({ kind: 'type', name: qualify(m[1]) });
    } else if ((m = RE.domain.exec(st))) {
      ops.push({ kind: 'domain', name: qualify(m[1]) });
    } else if ((m = RE.sequence.exec(st))) {
      ops.push({ kind: 'sequence', name: qualify(m[1]) });
    } else if ((m = RE.schema.exec(st))) {
      ops.push({ kind: 'schema', name: m[1] });
    } else if ((m = RE.alterTable.exec(st))) {
      const table = qualify(m[1]);
      const own = created.has(`table:${key(m[1])}`);
      for (const clause of splitTopLevel(m[2])) {
        let c;
        if (ADD_KEYWORDS.test(clause)) {
          if ((c = ADD_CON.exec(clause)) && !own) ops.push({ kind: 'constraint', name: c[1], table });
          else if (!own) manual.push(`Unbenannter Constraint auf ${table}: ${short(clause)}`);
        } else if ((c = ADD_COL.exec(clause))) {
          if (!own) ops.push({ kind: 'column', name: c[1], table });
        } else if (!own && !HARMLESS_ALTER.test(clause)) {
          manual.push(`ALTER TABLE ${table} ${short(clause)}`);
        }
      }
    } else if (/^(DROP\s+(POLICY|TRIGGER)\s+IF\s+EXISTS)/i.test(st)) {
      // Idempotenz-Muster vor CREATE POLICY/TRIGGER — nur melden, wenn danach
      // nichts Gleichnamiges angelegt wird (siehe unten).
      ops.push({ kind: 'dropGuard', stmt: st });
    } else if ((m = new RegExp(String.raw`^DROP\s+(FUNCTION|PROCEDURE|TABLE|VIEW|TYPE|SEQUENCE)\s+(?:IF\s+EXISTS\s+)?${QID}`, 'i').exec(st))
      && ops.some((o) => o.name && o.kind === m[1].toLowerCase() && key(o.name) === key(m[2]))) {
      // Hilfsobjekt, das dieselbe Migration anlegt und wieder entfernt
      // (z. B. ap2_replace_policy) — im Rollback nichts zu tun.
      const k = key(m[2]);
      for (let i = ops.length - 1; i >= 0; i--) {
        if (ops[i].name && ops[i].kind === m[1].toLowerCase() && key(ops[i].name) === k) ops.splice(i, 1);
      }
      created.delete(`${m[1].toLowerCase() === 'table' ? 'table' : 'func'}:${k}`);
    } else if (/^(GRANT|REVOKE)\b/i.test(st)) {
      ops.push({ kind: 'grant', stmt: st });
    } else if (IGNORE.test(st)) {
      // nichts
    } else if (/^SELECT\b/i.test(st) && RE.cron.test(st)) {
      RE.cron.lastIndex = 0;
      for (const c of st.matchAll(RE.cron)) ops.push({ kind: 'cron', name: c[1] });
    } else {
      manual.push(short(st));
    }
    RE.cron.lastIndex = 0;
  }

  // GRANT/REVOKE auf Objekte, die diese Migration anlegt, fallen mit dem
  // Objekt. Alles andere ist eine Rechteaenderung am Bestand → Hinweis.
  const ownNames = new Set(ops.filter((o) => o.name && o.kind !== 'cron').map((o) => key(o.name)));
  const kept = [];
  for (const o of ops) {
    if (o.kind === 'grant') {
      const target = /\bON\s+(?:TABLE\s+|FUNCTION\s+|PROCEDURE\s+|SEQUENCE\s+|SCHEMA\s+|TYPE\s+)?([A-Za-z0-9_."]+)/i.exec(o.stmt);
      if (!target || !ownNames.has(key(target[1]))) manual.push(`Rechte am Bestand: ${short(o.stmt)}`);
      continue;
    }
    if (o.kind === 'dropGuard') {
      const d = new RegExp(String.raw`^DROP\s+(POLICY|TRIGGER)\s+IF\s+EXISTS\s+(${ID})`, 'i').exec(o.stmt);
      const recreated = d && ops.some((x) => x.kind === d[1].toLowerCase() && x.name === d[2]);
      if (!recreated) manual.push(`Vorwaertslauf entfernt: ${short(o.stmt)}`);
      continue;
    }
    kept.push(o);
  }
  return { ops: kept, manual };
}

// ─── Altbestand ─────────────────────────────────────────────────────────────

/** Version aus dem Dateinamen (wie check-migration-collisions). */
export function versionOf(filename) {
  const m = /^(\d{8,14})_[a-z0-9_]+\.sql$/i.exec(filename);
  return m ? m[1] : null;
}

/**
 * Index: Objektschluessel → letzte fruehere Migration, die es anlegt.
 * @param {Array<{file:string, sql:string}>} prior  fruehere Migrationen, aufsteigend
 */
export function indexPrior(prior) {
  const idx = new Map();
  for (const { file, sql } of prior) {
    for (const o of parseMigration(sql).ops) {
      if (!o.name) continue;
      const k = o.kind === 'policy' || o.kind === 'trigger'
        ? `${o.kind}:${o.name.replace(/"/g, '').toLowerCase()}@${key(o.table)}`
        : `${o.kind === 'procedure' ? 'function' : o.kind}:${key(o.name)}`;
      idx.set(k, file);
    }
  }
  return idx;
}

function priorKey(o) {
  if (o.kind === 'policy' || o.kind === 'trigger') return `${o.kind}:${o.name.replace(/"/g, '').toLowerCase()}@${key(o.table)}`;
  if (o.kind === 'procedure') return `function:${key(o.name)}`;
  return `${o.kind}:${key(o.name)}`;
}

// ─── Ausgabe ────────────────────────────────────────────────────────────────

/**
 * Rollback-Skelett als Text.
 * @param {{ file: string, sql: string, prior?: Array<{file:string, sql:string}> }} input
 */
export function buildRollback({ file, sql, prior = [] }) {
  const { ops, manual } = parseMigration(sql);
  const before = indexPrior(prior);
  const ownTables = new Set(ops.filter((o) => o.kind === 'table').map((o) => key(o.name)));
  const lines = [];
  const dataLoss = [];
  const restore = [];

  for (const o of [...ops].reverse()) {
    const existed = before.get(priorKey(o));
    const onOwnTable = o.table && ownTables.has(key(o.table));
    switch (o.kind) {
      case 'table':
        if (existed) {
          restore.push(`Tabelle ${o.name} existierte schon (${existed}) — nicht gedroppt.`);
          lines.push(`-- MANUELL: ${o.name} stammt aus ${existed}; nicht entfernen.`);
        } else {
          dataLoss.push(o.name);
          lines.push(`DROP TABLE IF EXISTS ${o.name};  -- inkl. Indizes, Policies, Trigger, Grants`);
        }
        break;
      case 'function':
      case 'procedure': {
        const sig = `${o.name}(${o.args.join(', ')})`;
        const kw = o.kind.toUpperCase();
        if (existed) {
          restore.push(`${kw} ${sig}: alte Definition aus ${existed} wiederherstellen.`);
          lines.push(`-- MANUELL: ${kw} ${sig} existierte schon (${existed}) — alte Definition wiederherstellen statt DROP.`);
        } else {
          lines.push(`DROP ${kw} IF EXISTS ${sig};`);
        }
        break;
      }
      case 'trigger':
        if (existed) {
          restore.push(`Trigger ${o.name} auf ${o.table}: Stand aus ${existed} wiederherstellen.`);
          lines.push(`-- MANUELL: Trigger ${o.name} existierte schon (${existed}).`);
        } else {
          // Auch auf eigenen Tabellen explizit: die Trigger-Funktion wird
          // vor der Tabelle gedroppt und haengt sonst noch am Trigger.
          lines.push(`DROP TRIGGER IF EXISTS ${o.name} ON ${o.table};`);
        }
        break;
      case 'policy':
        if (onOwnTable) lines.push(`-- Policy ${o.name} faellt mit ${o.table}.`);
        else if (existed) {
          restore.push(`Policy ${o.name} auf ${o.table}: Stand aus ${existed} wiederherstellen.`);
          lines.push(`-- MANUELL: Policy ${o.name} auf ${o.table} existierte schon (${existed}).`);
        } else lines.push(`DROP POLICY IF EXISTS ${o.name} ON ${o.table};`);
        break;
      case 'index':
        if (onOwnTable) lines.push(`-- Index ${o.name} faellt mit ${o.table}.`);
        else if (existed) lines.push(`-- MANUELL: Index ${o.name} existierte schon (${existed}).`);
        else lines.push(`DROP INDEX IF EXISTS ${o.name};`);
        break;
      case 'view':
      case 'materialized view':
      case 'type':
      case 'domain':
      case 'sequence': {
        const kw = o.kind.toUpperCase();
        if (existed) {
          restore.push(`${kw} ${o.name}: Stand aus ${existed} wiederherstellen.`);
          lines.push(`-- MANUELL: ${kw} ${o.name} existierte schon (${existed}).`);
        } else lines.push(`DROP ${kw} IF EXISTS ${o.name};`);
        break;
      }
      case 'schema':
        lines.push(existed ? `-- MANUELL: Schema ${o.name} existierte schon (${existed}).` : `DROP SCHEMA IF EXISTS ${o.name};  -- schlaegt fehl, solange Objekte darin liegen`);
        break;
      case 'column':
        dataLoss.push(`${o.table}.${o.name}`);
        lines.push(`ALTER TABLE ${o.table} DROP COLUMN IF EXISTS ${o.name};`);
        break;
      case 'constraint':
        lines.push(`ALTER TABLE ${o.table} DROP CONSTRAINT IF EXISTS ${o.name};`);
        break;
      case 'cron':
        lines.push(
          `DO $unschedule$ BEGIN`,
          `  IF to_regclass('cron.job') IS NOT NULL AND EXISTS (SELECT 1 FROM cron.job WHERE jobname = '${o.name.replace(/'/g, "''")}') THEN`,
          `    PERFORM cron.unschedule('${o.name.replace(/'/g, "''")}');`,
          `  END IF;`,
          `END $unschedule$;`,
        );
        break;
      default:
        break;
    }
  }

  const head = [
    `-- Rollback zu ${file}`,
    `-- generated-by: scripts/generate-migration-rollback.mjs`,
    `-- ${REVIEW_MARKER} — Skelett. Vor Nutzung von Hand pruefen, ergaenzen und`,
    `--   diese Zeile durch "review-status: geprueft (<wer>, <Datum>)" ersetzen.`,
    `--`,
    `-- NICHT OHNE OWNER-FREIGABE ausfuehren (AGENTS.md → Freigaben). Liegt ausserhalb`,
    `-- von supabase/migrations und wird von \`supabase db push\` nicht angewendet.`,
    `-- Voraussetzung: die Vorwaerts-Migration wurde angewendet. Folgemigrationen,`,
    `-- die auf diesen Objekten aufbauen, vorher zurueckrollen.`,
  ];
  if (dataLoss.length) {
    head.push(`--`, `-- ACHTUNG DATENVERLUST — wird mit Inhalt geloescht (vorher exportieren):`);
    for (const d of dataLoss) head.push(`--   * ${d}`);
  }
  const todo = [...restore, ...manual];
  if (todo.length) {
    head.push(`--`, `-- MANUELL PRUEFEN — nicht automatisch umgekehrt:`);
    for (const t of todo) head.push(`--   * ${t}`);
  }
  if (!lines.length) lines.push('-- Keine neu angelegten Objekte erkannt. Rollback von Hand schreiben.');

  return [...head, '', 'BEGIN;', '', ...lines, '', 'COMMIT;', ''].join('\n');
}

// ─── CLI ────────────────────────────────────────────────────────────────────

/** Fruehere Migrationen (Version < version), aufsteigend. */
export function loadPrior(version, dir = join(ROOT, MIGRATIONS_DIR)) {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .filter((f) => { const v = versionOf(f); return v === null || v < version; })
    .map((f) => ({ file: f, sql: readFileSync(join(dir, f), 'utf8') }));
}

function main() {
  const args = process.argv.slice(2);
  const flags = new Set(args.filter((a) => a.startsWith('--')));
  const input = args.find((a) => !a.startsWith('--'));
  if (!input) {
    console.error('Nutzung: npm run migrate:rollback-skeleton -- supabase/migrations/<datei>.sql [--stdout] [--force]');
    process.exit(2);
  }
  const abs = resolve(input);
  if (!existsSync(abs)) { console.error(`Datei fehlt: ${input}`); process.exit(2); }
  const file = basename(abs);
  const version = versionOf(file);
  if (!version) { console.error(`Kein Migrations-Dateiname: ${file}`); process.exit(2); }

  const text = buildRollback({ file, sql: readFileSync(abs, 'utf8'), prior: loadPrior(version) });
  if (flags.has('--stdout')) { process.stdout.write(text); return; }

  const out = join(ROOT, ROLLBACK_DIR, file);
  // Atomar: ohne --force legt 'wx' die Datei nur an, wenn sie noch nicht
  // existiert (kein Pruefen-dann-Schreiben-Fenster).
  try {
    writeFileSync(out, text, { flag: flags.has('--force') ? 'w' : 'wx' });
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    console.error(`Rollback existiert schon: ${relative(ROOT, out)} — unveraendert gelassen (--force zum Ueberschreiben).`);
    process.exit(1);
  }
  console.log(`✅ Skelett geschrieben: ${relative(ROOT, out)} (review-status: UNGEPRÜFT — von Hand pruefen)`);
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) main();
