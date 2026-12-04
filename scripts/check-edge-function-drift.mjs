#!/usr/bin/env node
// Edge-Function-Drift-Guard.
//
// Verhindert die Wiederholung des Vorfalls vom 2026-05-28
// (docs/runtime/SYSTEMCHECK-2026-05-28.md): manuell deployte Edge Functions,
// die NICHT im Repo liegen und mit verify_jwt=false offen im Netz standen
// (u. a. vault-key-setter, das einen Master-Token im Klartext auslieferte).
//
// Prueft zwei Dinge:
//   1) Repo-seitig (immer): jede in supabase/config.toml als verify_jwt=false
//      deklarierte Funktion muss als Verzeichnis supabase/functions/<slug>
//      existieren (faengt veraltete/vertippte Config-Eintraege ab).
//   2) Prod-seitig (nur mit SUPABASE_ACCESS_TOKEN + SUPABASE_PROJECT_ID):
//      Liste der live deployten Functions via Management-API ziehen und gegen
//      das Repo diffen:
//        - ORPHAN: deployt, aber kein Repo-Verzeichnis  → FEHLER
//          (Ausnahme: in scripts/edge-function-drift-allowlist.json gelistet =
//           bekannter Altbestand, der noch aufgeraeumt werden muss → WARNUNG)
//        - UNDECLARED_NO_JWT: live verify_jwt=false, im Repo vorhanden, aber in
//          config.toml NICHT als verify_jwt=false deklariert → FEHLER
//        - NICHT_DEPLOYT: im Repo vorhanden, aber nicht live → WARNUNG
//   3) Prod-seitig (gleiche Bedingung): die deployte Menge gegen die
//      handgepflegte Liste in src/config/production-edge-functions.ts diffen.
//      Diese Liste ist keine Doku, sondern Laufzeit-Eingabe: Sie entscheidet,
//      ob die Oberflaeche einen "noch nicht verfuegbar"-Hinweis zeigt, und sie
//      ist die Quelle des Tests, der deployte Eintraege aus UNBACKED_CALLERS
//      austraegt. Am 2026-09-04 stand sie 12 Tage still falsch (178 statt 181)
//      und hat genau diesen Test blind gemacht. Bis dahin sah kein Guard sie an.
//
// Ohne Token laeuft nur Check (1); der Prod-Teil wird sauber uebersprungen
// (Exit 0), damit Forks/PRs ohne Secrets nicht rot werden.

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FUNCTIONS_DIR = join(ROOT, 'supabase', 'functions');
const CONFIG_TOML = join(ROOT, 'supabase', 'config.toml');
const ALLOWLIST = join(ROOT, 'scripts', 'edge-function-drift-allowlist.json');
const PROD_LIST_TS = join(ROOT, 'src', 'config', 'production-edge-functions.ts');

const errors = [];
const warnings = [];

// --- Repo-Funktionen (Verzeichnisse mit index.ts, ohne _shared) -------------
function repoFunctions() {
  if (!existsSync(FUNCTIONS_DIR)) return new Set();
  return new Set(
    readdirSync(FUNCTIONS_DIR).filter((name) => {
      if (name.startsWith('_')) return false;
      const p = join(FUNCTIONS_DIR, name);
      return statSync(p).isDirectory() && existsSync(join(p, 'index.ts'));
    }),
  );
}

// --- config.toml: welche Slugs sind verify_jwt=false deklariert? ------------
function declaredNoJwt() {
  const out = new Set();
  if (!existsSync(CONFIG_TOML)) return out;
  const lines = readFileSync(CONFIG_TOML, 'utf8').split('\n');
  let current = null;
  for (const raw of lines) {
    const line = raw.trim();
    const header = line.match(/^\[functions\.([A-Za-z0-9_-]+)\]/);
    if (header) { current = header[1]; continue; }
    if (line.startsWith('[')) { current = null; continue; }
    if (current && /^verify_jwt\s*=\s*false\b/.test(line)) out.add(current);
  }
  return out;
}

function loadAllowlist() {
  if (!existsSync(ALLOWLIST)) return new Set();
  try {
    const json = JSON.parse(readFileSync(ALLOWLIST, 'utf8'));
    return new Set(json.allow ?? []);
  } catch (e) {
    errors.push(`Allowlist nicht lesbar (${ALLOWLIST}): ${e.message}`);
    return new Set();
  }
}

async function deployedFunctions() {
  const token = process.env.SUPABASE_ACCESS_TOKEN;
  const ref = process.env.SUPABASE_PROJECT_ID;
  if (!token || !ref) return null; // Prod-Check uebersprungen
  const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/functions`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    errors.push(`Management-API ${res.status}: ${await res.text()}`);
    return null;
  }
  return await res.json(); // [{ slug, verify_jwt, ... }]
}

/**
 * Slugs aus `PRODUCTION_EDGE_FUNCTIONS` lesen.
 *
 * Bewusst per Regex statt per Import: Das Skript laeuft als reines Node-ESM
 * ohne TypeScript-Ladekette. Faellt die Form des Exports weg, liefert das
 * `null` — und der Aufrufer meldet das, statt stillschweigend "keine Drift".
 */
export function parseProductionList(source) {
  const m = source.match(/export const PRODUCTION_EDGE_FUNCTIONS: readonly string\[\] = \[([\s\S]*?)\n\];/);
  if (!m) return null;
  return new Set([...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]));
}

/**
 * Deployte Menge gegen die Konfigurationsliste, in BEIDE Richtungen.
 *
 * Warum beide: Zahlengleichheit ist kein Beleg (CLAUDE.md §5). Und die zwei
 * Richtungen haben verschiedene Folgen, deshalb werden sie getrennt benannt:
 *
 *   fehlt in der Liste  → die Oberflaeche haelt eine laufende Function fuer
 *                         nicht verfuegbar und kann faelschlich abraten
 *   nicht deployt       → ein Knopf ruft ins Leere; genau der Fehlertyp,
 *                         fuer den die Liste ueberhaupt angelegt wurde
 */
export function compareAgainstConfigList(deployedSlugs, configSlugs) {
  const deployed = new Set(deployedSlugs);
  const config = new Set(configSlugs);
  return {
    missingFromList: [...deployed].filter((s) => !config.has(s)).sort(),
    notDeployed: [...config].filter((s) => !deployed.has(s)).sort(),
  };
}

// --- Main -------------------------------------------------------------------
const repo = repoFunctions();
const declaredOff = declaredNoJwt();
const allow = loadAllowlist();

// Check (1): config.toml verify_jwt=false → Repo-Verzeichnis muss existieren.
// Bekannter Altbestand (Allowlist) → nur Warnung, sonst Fehler.
for (const slug of declaredOff) {
  if (!repo.has(slug)) {
    const msg = `config.toml deklariert [functions.${slug}] verify_jwt=false, aber supabase/functions/${slug}/ fehlt.`;
    if (allow.has(slug)) warnings.push(`${msg} (allowlisted — Config-Eintrag bereinigen, wenn die Funktion geloescht wird)`);
    else errors.push(msg);
  }
}

// Check (2): Prod-Drift
// EDGE_DRIFT_REQUIRE_PROD=1 macht einen uebersprungenen Prod-Check zum Fehler.
// Grund (Befund F-06, AUDIT/18_FINDINGS.md): ohne Token lief das Skript bis zur
// Schlusszeile "✅ Kein blockierender Edge-Function-Drift" durch und beendete
// sich mit 0 — es meldete Erfolg, ohne geprueft zu haben. Genau so konnte die
// Deploy-Luecke wachsen, waehrend CI gruen blieb. In Workflows setzen, die die
// Secrets haben; bei Forks bleibt das Flag leer und der Skip ist weiter erlaubt.
const REQUIRE_PROD = process.env.EDGE_DRIFT_REQUIRE_PROD === '1';
const deployed = await deployedFunctions();
if (deployed === null) {
  if (REQUIRE_PROD) {
    errors.push(
      'PROD_CHECK_SKIPPED: Der Prod-Drift-Check konnte nicht laufen ' +
      '(SUPABASE_ACCESS_TOKEN/SUPABASE_PROJECT_ID fehlen, oder die Management-API ' +
      'antwortete nicht), EDGE_DRIFT_REQUIRE_PROD=1 ist aber gesetzt. ' +
      'Ein uebersprungener Check darf nicht als "kein Drift" gelten.');
  } else {
    console.log('ℹ️  Prod-Drift-Check uebersprungen (kein SUPABASE_ACCESS_TOKEN/PROJECT_ID).');
  }
} else {
  for (const fn of deployed) {
    const slug = fn.slug ?? fn.name;
    const inRepo = repo.has(slug);
    if (!inRepo) {
      if (allow.has(slug)) {
        warnings.push(`ORPHAN (allowlisted, bitte aufraeumen): "${slug}" ist live, aber nicht im Repo.`);
      } else {
        errors.push(`ORPHAN: "${slug}" ist live deployt, aber NICHT im Repo und NICHT allowlisted. ` +
          `Quelle ins Repo committen oder loeschen: supabase functions delete ${slug}.`);
      }
    } else if (fn.verify_jwt === false && !declaredOff.has(slug)) {
      errors.push(`UNDECLARED_NO_JWT: "${slug}" laeuft live mit verify_jwt=false, ` +
        `ist aber in config.toml nicht so deklariert. Eintrag ergaenzen oder Funktion absichern.`);
    }
  }
  // Check (3): Prod gegen die Konfigurationsliste.
  const configSlugs = existsSync(PROD_LIST_TS)
    ? parseProductionList(readFileSync(PROD_LIST_TS, 'utf8'))
    : null;
  if (configSlugs === null) {
    errors.push(`PRODUCTION_EDGE_FUNCTIONS ist in ${PROD_LIST_TS} nicht lesbar. ` +
      `Ohne diese Liste laeuft die Oberflaeche auf einer unbelegten Annahme.`);
  } else {
    const deployedSlugs = deployed.map((fn) => fn.slug ?? fn.name);
    const { missingFromList, notDeployed } = compareAgainstConfigList(deployedSlugs, configSlugs);
    if (missingFromList.length) {
      errors.push(`STALE_PROD_LIST: deployt, fehlt aber in PRODUCTION_EDGE_FUNCTIONS: ` +
        `${missingFromList.join(', ')}. Liste und PRODUCTION_EDGE_FUNCTIONS_MEASURED_COUNT ` +
        `sowie PRODUCTION_EDGE_FUNCTIONS_MEASURED_AT mitziehen; ` +
        `EDGE_FUNCTIONS_OBSERVED_MAX nur bei einem hoeheren Messwert erhoehen.`);
    }
    if (notDeployed.length) {
      errors.push(`OVERSTATED_PROD_LIST: in PRODUCTION_EDGE_FUNCTIONS, aber nicht deployt: ` +
        `${notDeployed.join(', ')}. Deployen oder aus der Liste nehmen — sonst zeigt ` +
        `die Oberflaeche einen Knopf, der ins Leere ruft.`);
    }
  }

  // Check (3): Repo -> Prod. Bis zum 2026-08-19 lief die Pruefung
  // ausschliesslich ueber die live deployten Functions. Die Gegenrichtung —
  // fertiger Code im Repo, den in Produktion niemand erreichen kann — war
  // damit strukturell unsichtbar: der taegliche Lauf meldete monatelang gruen
  // und schrieb dabei "100 live geprueft, 180 im Repo" in den Log. Die Zahlen
  // standen da, verglichen hat sie niemand.
  //
  // Bewusst WARNUNG, nicht FEHLER: ein Fehler wuerde den Guard waehrend jedes
  // laufenden Rollouts rot faerben und damit genau die Signalwirkung
  // zerstoeren, um die es hier geht. Sobald Repo und `supabase functions list`
  // dauerhaft deckungsgleich sind, gehoert die Meldung hochgestuft.
  const deployedSlugs = new Set(deployed.map((fn) => fn.slug ?? fn.name));
  const notDeployed = [...repo].filter((slug) => !deployedSlugs.has(slug)).sort();
  if (notDeployed.length > 0) {
    warnings.push(
      `NICHT_DEPLOYT: ${notDeployed.length} Function(s) liegen im Repo, sind aber nicht live — ` +
      `in Produktion also nicht verfuegbar: ${notDeployed.join(', ')}.`);
  }

  console.log(
    `✓ ${deployed.length} live Functions geprueft, ${repo.size} im Repo, ` +
    `${notDeployed.length} nicht deployt, ${allow.size} allowlisted.`);
}

for (const w of warnings) console.warn(`⚠️  ${w}`);
if (errors.length) {
  console.error('\n❌ Edge-Function-Drift-Guard FEHLER:');
  for (const e of errors) console.error(`   - ${e}`);
  process.exit(1);
}
console.log('✅ Kein blockierender Edge-Function-Drift.');
