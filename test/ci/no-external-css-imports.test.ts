import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { findExternalCssImports } from '../../tools/vite/no-external-css-imports';

// M1-Blocker `/builder/:slug`: Pucks `puck.css` beginnt mit
// `@import "https://rsms.me/inter/inter.css"`. Die CSP blockiert den Import,
// Vite meldet `vite:preloadError`, der Editor fällt in die Fehlerseite.
// Abgesichert wird dreifach: reine Funktion, Quell-Vertrag, installiertes Paket.

const ROOT = join(__dirname, '..', '..');

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx|css)$/.test(name)) out.push(full);
  }
  return out;
}

describe('findExternalCssImports', () => {
  it('findet den Puck-Kopfimport in Roh- und minifizierter Form', () => {
    expect(findExternalCssImports('@import "https://rsms.me/inter/inter.css";\n.a{}')).toEqual(['https://rsms.me/inter/inter.css']);
    expect(findExternalCssImports('@import"https://rsms.me/inter/inter.css";.a{color:red}')).toEqual(['https://rsms.me/inter/inter.css']);
  });

  it('findet url(), einfache Anführungszeichen und protokollrelative Ziele', () => {
    expect(findExternalCssImports("@import url(https://fonts.googleapis.com/css2?family=Inter);")).toEqual(['https://fonts.googleapis.com/css2?family=Inter']);
    expect(findExternalCssImports("@import url('http://example.com/a.css') screen;")).toEqual(['http://example.com/a.css']);
    expect(findExternalCssImports('@IMPORT "//cdn.example.com/x.css";')).toEqual(['//cdn.example.com/x.css']);
  });

  it('lässt lokale Importe, data:-URLs und Kommentare unberührt', () => {
    expect(findExternalCssImports('@import "./local.css"; @import url(/fonts/inter.css);')).toEqual([]);
    expect(findExternalCssImports(".a{background:url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg'/>\")}")).toEqual([]);
    expect(findExternalCssImports('/* @import "https://rsms.me/inter/inter.css"; */ .a{}')).toEqual([]);
  });
});

describe('Quell-Vertrag Puck-Stylesheet', () => {
  it('kein Quelltext lädt puck.css bzw. dist/index.css (mit externem @import)', () => {
    const offenders = walk(join(ROOT, 'src'))
      .filter((file) => /@puckeditor\/core\/(?:puck\.css|dist\/index\.css)/.test(readFileSync(file, 'utf8').replace(/\/\/.*$/gm, '')))
      .map((file) => relative(ROOT, file));
    expect(offenders).toEqual([]);
  });

  it('der SiteOS-Editor lädt den offiziellen Export ohne externe Ressourcen', () => {
    const src = readFileSync(join(ROOT, 'src/features/siteos/editor/SiteOsBlockEditor.tsx'), 'utf8');
    expect(src).toMatch(/^import '@puckeditor\/core\/no-external\.css';$/m);
  });

  it('vite.config.ts bindet den Build-Wächter ein', () => {
    const cfg = readFileSync(join(ROOT, 'vite.config.ts'), 'utf8');
    expect(cfg).toContain("from './tools/vite/no-external-css-imports'");
    expect(cfg).toMatch(/plugins:\s*\[[^\]]*noExternalCssImportsPlugin\(\)/);
  });

  it('CSP bleibt unverändert: kein rsms.me in index.html und public/_headers', () => {
    for (const file of ['index.html', 'public/_headers']) {
      expect(readFileSync(join(ROOT, file), 'utf8')).not.toContain('rsms.me');
    }
  });
});

// Vertrag gegen das installierte Paket (im CI nach `npm ci` vorhanden). Ohne
// node_modules ist der Block übersprungen — das ist keine Prüfung, sondern
// ein lokaler Ausnahmefall; maßgeblich ist der CI-Lauf.
const PUCK_DIR = join(ROOT, 'node_modules/@puckeditor/core');
describe.skipIf(!existsSync(join(PUCK_DIR, 'package.json')))('installiertes @puckeditor/core', () => {
  const pkg = existsSync(join(PUCK_DIR, 'package.json'))
    ? (JSON.parse(readFileSync(join(PUCK_DIR, 'package.json'), 'utf8')) as { exports: Record<string, unknown> })
    : { exports: {} };

  it('no-external.css ist exportiert und enthält keinen externen @import', () => {
    const target = pkg.exports['./no-external.css'];
    expect(typeof target).toBe('string');
    const css = readFileSync(join(PUCK_DIR, target as string), 'utf8');
    expect(css.length).toBeGreaterThan(10_000);
    expect(findExternalCssImports(css)).toEqual([]);
  });

  it('puck.css trägt den externen Import weiterhin (der Wächter ist nicht leer)', () => {
    const css = readFileSync(join(PUCK_DIR, pkg.exports['./puck.css'] as string), 'utf8');
    expect(findExternalCssImports(css)).toEqual(['https://rsms.me/inter/inter.css']);
  });
});

// Vertrag gegen den gebauten Stand, wenn `dist/` vorliegt (lokal nach
// `npm run build`). Im CI prüft das der Build selbst: der Wächter
// `rsd:no-external-css-imports` lässt `vite build` scheitern.
const DIST_ASSETS = join(ROOT, 'dist/assets');
describe.skipIf(!existsSync(DIST_ASSETS))('gebautes dist/assets', () => {
  it('kein CSS-Asset enthält einen externen @import', () => {
    const findings = readdirSync(DIST_ASSETS)
      .filter((name) => name.endsWith('.css'))
      .flatMap((name) => findExternalCssImports(readFileSync(join(DIST_ASSETS, name), 'utf8')).map((t) => `${name}: ${t}`));
    expect(findings).toEqual([]);
  });
});
