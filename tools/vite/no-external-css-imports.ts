import type { Plugin } from 'vite';

/**
 * M1-Blocker `/builder/:slug` — kein ausgeliefertes Stylesheet darf ein
 * externes `@import` enthalten.
 *
 * Die CSP (`index.html`, `public/_headers`) erlaubt nur `style-src 'self'
 * 'unsafe-inline'` und `font-src 'self' data:`. Ein `@import` auf einen
 * fremden Host wird im Browser blockiert; Vite meldet dann beim Vorladen des
 * Chunks „Unable to preload CSS" (`vite:preloadError`) und die lazy geladene
 * Seite fällt in die Fehlerseite. So geschehen mit Pucks `puck.css`
 * (`@import "https://rsms.me/inter/inter.css"`). Die CSP wird dafür nicht
 * gelockert (externer Font-Host, DSGVO) — der Build bricht stattdessen ab.
 */

// `@import` + optional `url(` + optionales Anführungszeichen + absolute oder
// protokollrelative URL. Minifiziert steht `@import"https://…"` ohne Leerzeichen.
const EXTERNAL_IMPORT = /@import\s*(?:url\(\s*)?["']?\s*((?:[a-z][a-z0-9+.-]*:)?\/\/[^"')\s;]+)/gi;

/** Liefert die Ziele aller externen `@import`-Regeln eines Stylesheets. */
export function findExternalCssImports(css: string): string[] {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  return Array.from(withoutComments.matchAll(EXTERNAL_IMPORT), (m) => m[1]);
}

export function noExternalCssImportsPlugin(): Plugin {
  return {
    name: 'rsd:no-external-css-imports',
    apply: 'build',
    enforce: 'post',
    // `writeBundle`: Hier sind alle CSS-Assets final (gebündelt, minifiziert).
    writeBundle(_options, bundle) {
      const findings: string[] = [];
      for (const output of Object.values(bundle)) {
        if (output.type !== 'asset' || !output.fileName.endsWith('.css')) continue;
        const source = typeof output.source === 'string' ? output.source : new TextDecoder().decode(output.source);
        for (const target of findExternalCssImports(source)) findings.push(`${output.fileName}: @import ${target}`);
      }
      if (findings.length > 0) {
        this.error(
          `Externer CSS-@import im Build (von der CSP blockiert, bricht das Vorladen lazy geladener Seiten):\n  ${findings.join('\n  ')}`,
        );
      }
    },
  };
}
