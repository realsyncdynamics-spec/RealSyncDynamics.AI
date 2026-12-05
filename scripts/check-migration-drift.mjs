#!/usr/bin/env node
// Migrations-Drift-Guard.
//
// Verhindert die Wiederholung des Vorfalls vom 2026-05-28
// (docs/runtime/SYSTEMCHECK-2026-05-28.md): Migrationen, die direkt auf die
// Prod-DB gepusht, aber nie ins Repo committet wurden ("remote migration
// versions not found in local migrations directory" → blockiert db push).
//
// Vergleicht die REMOTE-Migrations-History (Management API, Rueckfall
// `supabase migration list --linked`) mit den Repo-Dateien und FAILT, sobald eine Remote-Version keine Repo-Datei
// hat (ausser den bewusst gepflegten Legacy-Bootstrap-Dateien).
//
// RICHTUNG 2 (ergaenzt 2026-08-02): der umgekehrte Fall — Repo-Migration, die
// nie auf der Prod-DB angewendet wurde. Genau der blieb bisher unsichtbar:
// 118 von 243 Migrationen hatten die Produktion nie erreicht, weil `db push`
// an Richtung 1 abbrach, und dieser Guard schaute nur in Richtung 1.
// Siehe .archive/root-docs/DEBUG_ROOT_CAUSE_2026-08-02.md.
//
// Richtung 2 ist ALTERSBASIERT und dadurch PR-sicher: eine frisch im PR
// hinzugefuegte Migration ist naturgemaess noch nicht angewendet und wird
// nicht bemaengelt. Erst wenn eine Migration seit MAX_UNAPPLIED_AGE_DAYS im
// Repo liegt und immer noch fehlt, ist das echter Drift.
//
// Ohne SUPABASE_ACCESS_TOKEN/PROJECT_ID (z. B. Fork-PRs) wird sauber
// nur in expliziten advisory-Laeufen uebersprungen (Exit 0). Betriebslaeufe
// ohne Messung scheitern; ein Infrastrukturfehler beweist keinen Drift.

import { execSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Bewusste Bootstrap-Migrationen mit Legacy-Namensschema — Quelle der Wahrheit:
// scripts/pre-deploy-lint.mjs (LEGACY_FILENAME_ALLOWLIST).
const LEGACY_VERSIONS = new Set(['00001', '20260510']);

// Karenzzeit fuer Richtung 2. Deckt normale Review-/Merge-Zyklen ab, ohne
// monatelangen Drift durchgehen zu lassen.
const MAX_UNAPPLIED_AGE_DAYS = Number(process.env.MAX_UNAPPLIED_AGE_DAYS ?? 7);

const ADVISORY = (process.env.MIGRATION_DRIFT_MODE ?? 'fail') === 'advisory';

if (!process.env.SUPABASE_ACCESS_TOKEN || !process.env.SUPABASE_PROJECT_ID) {
  console.log('ℹ️  Migrations-Drift-Check uebersprungen (keine Supabase-Secrets).');
  process.exit(ADVISORY ? 0 : 1);
}

// ── Messung der Remote-Migrations-History ──
// Primaer: Management API (HTTPS, `POST /v1/projects/{ref}/database/query`) —
// derselbe Weg wie scripts/check-function-acl-drift.mjs, der taeglich gruen
// laeuft. Grund (SYNC-INFRA-CICD-001, Befund B2): `supabase migration list
// --linked` braucht eine direkte DB-Verbindung; der Prod-Host ist nur per IPv6
// erreichbar, GitHub-Runner haben kein IPv6. Ergebnis war ab Ende November ein
// taeglicher Fehlschlag "IPv6 is not supported on your current network" — ein
// Verbindungsfehler, kein Drift-Befund, und damit keine Messung.
// Rueckfall: die CLI wie bisher. Liefern beide nichts, gibt es keine Entwarnung.
const VERSION_SQL =
  'SELECT version FROM supabase_migrations.schema_migrations ORDER BY version;';

/** Remote-Versionen ueber die Management API oder null (keine Messung). */
async function remoteVersionsFromApi() {
  try {
    const resp = await fetch(
      `https://api.supabase.com/v1/projects/${process.env.SUPABASE_PROJECT_ID}/database/query`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.SUPABASE_ACCESS_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ query: VERSION_SQL }),
        signal: AbortSignal.timeout(30_000),
      },
    );
    if (!resp.ok) {
      throw new Error(`Management API antwortete ${resp.status}: ${(await resp.text()).slice(0, 300)}`);
    }
    const rows = await resp.json();
    const versions = Array.isArray(rows)
      ? rows.map((r) => String(r?.version ?? '').trim()).filter((v) => /^[0-9]+$/.test(v))
      : [];
    // Leere oder unlesbare Antwort ist keine leere Prod-DB, sondern keine Messung.
    if (versions.length === 0) throw new Error('Antwort ohne eine einzige Version');
    return versions;
  } catch (e) {
    console.error('⚠️  Management API nicht nutzbar, Rueckfall auf CLI:', e.message);
    return null;
  }
}

// Tabellen-Output der CLI: "LOCAL | REMOTE | TIME".
//
// ACHTUNG Zellen-Format: die CLI umschliesst jeden Wert mit Backticks und
// fuellt leere Zellen mit einem Leerzeichen — also `` `20260510` `` bzw. `` ` ` ``.
// Ohne Entfernen der Backticks trifft KEIN /^[0-9]+$/ je zu; genau daran ist
// dieser Guard bis 2026-08-02 still vorbeigelaufen (immer gruen, obwohl 11
// echte Orphans existierten). Deshalb: Backticks strippen, dann pruefen.
const cell = (raw) => (raw ?? '').replace(/`/g, '').trim();

/** Zeile → [local, remote] oder null (Header/Separator/kein Tabellen-Row). */
function parseRow(line) {
  if (!line.includes('|')) return null;
  const cols = line.split('|').map(cell);
  if (cols.length < 2) return null;
  if (/^local$/i.test(cols[0]) || /^-+$/.test(cols[0]) || /^-+$/.test(cols[1])) return null;
  return [cols[0], cols[1]];
}

/** Remote-Versionen ueber die CLI oder null (nicht ausfuehrbar). */
function remoteVersionsFromCli() {
  let out = '';
  try {
    out = execSync('supabase migration list --linked', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 30_000,
    });
  } catch (e) {
    console.error('⚠️  `supabase migration list` nicht ausfuehrbar:', e.message);
    return null;
  }
  console.log(out);
  const versions = [];
  for (const line of out.split('\n')) {
    const row = parseRow(line);
    if (row && /^[0-9]+$/.test(row[1])) versions.push(row[1]);
  }
  return versions;
}

let source = 'Management API';
let remoteVersions = await remoteVersionsFromApi();
if (remoteVersions === null) {
  source = 'Supabase CLI';
  remoteVersions = remoteVersionsFromCli();
}
if (remoteVersions === null) {
  // Keine Messung: keine Entwarnung, auch wenn kein Drift bewiesen ist.
  console.error('⚠️  Weder Management API noch CLI lieferten die Remote-History.');
  process.exit(ADVISORY ? 0 : 1);
}
console.log(`Quelle der Remote-History: ${source} (${remoteVersions.length} Versionen).`);

const remoteApplied = new Set(remoteVersions);

// Sicherung gegen ein geaendertes Ausgabeformat: wurde gar keine angewendete
// Version erkannt, ist das mit an Sicherheit grenzender Wahrscheinlichkeit ein
// Parser-Problem und NICHT eine leere Prod-DB. In dem Fall lieber schweigen als
// 243 Phantom-Treffer melden (genau dieser Fehlalarm trat am 2026-08-02 auf,
// als die Backticks noch nicht gestrippt wurden).
const parserLooksSane = remoteApplied.size > 0;

const MIGRATIONS_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'supabase',
  'migrations',
);

// Lokale Versionen wie die CLI sie bildet: Praefix vor dem ersten Unterstrich.
const localVersions = new Set(
  readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .map((f) => f.split('_')[0].replace(/\.sql$/, '')),
);

// ── Richtung 1: Remote-Versionen ohne Repo-Datei ──
const remoteOnly = remoteVersions.filter(
  (v) => !localVersions.has(v) && !LEGACY_VERSIONS.has(v),
);

/** `20260723000000_foo.sql` → Date. Nur 14-stellige Zeitstempel sind datierbar. */
function versionToDate(version) {
  if (!/^\d{14}$/.test(version)) return null;
  const [y, mo, d, h, mi, s] = [
    version.slice(0, 4), version.slice(4, 6), version.slice(6, 8),
    version.slice(8, 10), version.slice(10, 12), version.slice(12, 14),
  ].map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d, h, mi, s));
  return Number.isNaN(dt.getTime()) ? null : dt;
}

const now = Date.now();
const staleUnapplied = [];
let unappliedRecent = 0;

for (const file of parserLooksSane ? readdirSync(MIGRATIONS_DIR).sort() : []) {
  if (!file.endsWith('.sql')) continue;
  const version = file.split('_')[0].replace(/\.sql$/, '');
  if (remoteApplied.has(version) || LEGACY_VERSIONS.has(version)) continue;

  const dt = versionToDate(version);
  // Nicht datierbare Versionen konservativ als „frisch" behandeln — lieber
  // still als ein Fehlalarm, der die Pipeline blockiert.
  if (!dt) { unappliedRecent++; continue; }

  const ageDays = (now - dt.getTime()) / 86_400_000;
  if (ageDays > MAX_UNAPPLIED_AGE_DAYS) {
    staleUnapplied.push({ version, file, ageDays: Math.floor(ageDays) });
  } else {
    unappliedRecent++;
  }
}

// Beide Drift-Arten beschreiben den Zustand der PRODUKTIONS-DB, nicht die
// Qualitaet des vorliegenden Diffs. Ein PR-Autor kann sie nicht beheben — dazu
// braucht es `migration repair`/`db push` gegen Prod. Ein harter Fail auf
// pull_request wuerde daher fremde PRs blockieren, die nichts damit zu tun
// haben. Deshalb: auf PRs berichten (advisory), auf schedule/main hart failen,
// damit der Zustand taeglich sichtbar bleibt und nicht wieder verschwindet.

let failed = false;

if (remoteOnly.length > 0) {
  failed = true;
  console.error('\n❌ Migrations-Drift (Richtung 1): Remote-Versionen OHNE Repo-Datei:');
  for (const v of remoteOnly) console.error(`   - ${v}`);
  console.error(
    '\nUrsache: jemand hat direkt auf die DB gepusht, ohne die Migration zu committen.\n' +
    'Fix: Quelle ins Repo committen ODER bewusst `supabase migration repair --status reverted <version>`.\n' +
    'Achtung: solange das offen ist, bricht `supabase db push` komplett ab — dann\n' +
    'erreicht AUCH KEINE andere Migration mehr die Produktion.',
  );
}

if (staleUnapplied.length > 0) {
  failed = true;
  console.error(
    `\n❌ Migrations-Drift (Richtung 2): ${staleUnapplied.length} Repo-Migration(en) seit mehr als ` +
    `${MAX_UNAPPLIED_AGE_DAYS} Tagen NICHT auf der Prod-DB angewendet:`,
  );
  for (const m of staleUnapplied.slice(0, 20)) {
    console.error(`   - ${m.file}  (${m.ageDays} Tage offen)`);
  }
  if (staleUnapplied.length > 20) {
    console.error(`   … und ${staleUnapplied.length - 20} weitere.`);
  }
  console.error(
    '\nUrsache: der Deploy-Pfad laeuft nicht durch (haeufig Richtung-1-Drift oben,\n' +
    'oder ein fehlgeschlagener `Deploy`-Workflow). Die Tabellen dieser Migrationen\n' +
    'existieren in Produktion NICHT — Frontend-Queries darauf liefern HTTP 404\n' +
    '(PostgREST `PGRST205`), die UI bleibt still leer.\n' +
    'Fix: Deploy-Workflow reparieren und `supabase db push` sauber durchlaufen lassen.',
  );
}

if (failed) {
  if (ADVISORY) {
    console.error(
      '\n::warning::Migrations-Drift erkannt. Dieser Lauf ist advisory (pull_request) — ' +
      'der Drift betrifft den Zustand der Produktions-DB, nicht diesen PR. ' +
      'Der taegliche schedule-Lauf failt hart.',
    );
    process.exit(0);
  }
  process.exit(1);
}

if (unappliedRecent > 0) {
  console.log(
    `ℹ️  ${unappliedRecent} Repo-Migration(en) noch nicht angewendet, aber juenger als ` +
    `${MAX_UNAPPLIED_AGE_DAYS} Tage — im Rahmen (frisch gemergt/in Review).`,
  );
}

// Wenn der Parser keine einzige angewendete Version gefunden hat, ist NICHTS
// geprueft worden — weder Richtung 1 noch Richtung 2. Dann darf hier keine
// Entwarnung stehen: genau diese Kombination (Parser trifft nichts, Skript
// meldet Erfolg) hat den Drift ueber Wochen unsichtbar gehalten. Die
// Fehlalarm-Sorge aus dem parserLooksSane-Kommentar bleibt gewahrt — es wird
// weiterhin kein einziger Phantom-Treffer gemeldet, nur eben auch kein gruener
// Haken. Advisory-Laeufe (pull_request) bleiben wie gehabt nicht-blockierend.
if (!parserLooksSane) {
  console.error(
    '\n❌ Keine einzige angewendete Remote-Version erkannt — vermutlich hat sich das\n' +
    'Ausgabeformat von `supabase migration list` geaendert. Es wurde damit WEDER\n' +
    'Richtung 1 NOCH Richtung 2 geprueft; dieser Lauf sagt nichts ueber Drift aus.\n' +
    'Parser in scripts/check-migration-drift.mjs pruefen.',
  );
  if (ADVISORY) {
    console.error('::warning::Drift-Check ergebnislos (Parser) — advisory, blockiert diesen PR nicht.');
    process.exit(0);
  }
  process.exit(1);
}

console.log('✅ Kein Migrations-Drift in beide Richtungen.');
