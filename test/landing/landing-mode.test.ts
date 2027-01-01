/**
 * Farbmodus-Tokens (`landing-mode.ts`) und ihre CSS-Paletten. Der Schalter und
 * die Startseite, die ihn trug (MainLanding), sind entfernt; die Tokens nutzen
 * weiterhin mehrere oeffentliche Flaechen.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  LANDING_MODES,
  LANDING_MODE_LABEL,
  MODE_ACCENT,
  modeAccent,
  modeVeil,
} from '../../src/components/landing/landing-mode';

const root = resolve(__dirname, '../..');
const read = (rel: string) => readFileSync(resolve(root, rel), 'utf8');

const header = read('src/components/landing/PublicDarkHeader.tsx');
const modeSrc = read('src/components/landing/landing-mode.ts');
const css = read('src/index.css');

describe('Farbmodus — drei Paletten, ein Attribut', () => {
  it('genau drei Modi, benannt, Gold als Vorgabe', () => {
    expect([...LANDING_MODES]).toEqual(['gold', 'cyan', 'light']);
    expect(LANDING_MODE_LABEL.gold).toBe('Dunkel');
    expect(LANDING_MODE_LABEL.cyan).toBe('Cyan');
    expect(LANDING_MODE_LABEL.light).toBe('Hell');
    expect(LANDING_MODES[0]).toBe('gold');
  });

  it('folgt prefers-color-scheme, bis der Nutzer speichert', () => {
    expect(modeSrc).toContain('modeFromPrefersColorScheme');
    expect(modeSrc).toContain("(prefers-color-scheme: light)");
    expect(modeSrc).toContain('addEventListener');
    expect(modeSrc).toContain('useState<LandingMode>(initialMode)');
    expect(modeSrc).not.toContain('lockedByUser');
  });

  it('alle Paletten stehen in src/index.css und unterscheiden sich', () => {
    expect(css).toContain('[data-landing-mode]');
    expect(css).toContain("[data-landing-mode='cyan']");
    expect(css).toContain("[data-landing-mode='light']");
    expect(css).toContain('--rsd-accent: #d6ad68;');
    expect(css).toContain('--rsd-accent: #22c3e6;');
    expect(css).toContain('--rsd-bg: #f4efe6;');
    expect(css).toContain('--rsd-shot-filter:');
  });

  it('jede Variable der Gold-Fassung hat Cyan- und Hell-Entsprechung', () => {
    const block = (selector: string) => {
      const start = css.indexOf(selector);
      expect(start, `${selector} fehlt`).toBeGreaterThan(-1);
      const open = css.indexOf('{', start);
      return css.slice(open, css.indexOf('}', open));
    };
    const names = (body: string) => new Set(body.match(/--rsd-[a-z-]+/g) ?? []);
    const gold = names(block('[data-landing-mode] {'));
    const cyan = names(block("[data-landing-mode='cyan']"));
    const light = names(block("[data-landing-mode='light']"));
    expect(gold.size).toBeGreaterThan(5);
    expect([...gold].filter((n) => !cyan.has(n))).toEqual([]);
    expect([...gold].filter((n) => !light.has(n))).toEqual([]);
  });

});

describe('Farbmodus — die Flaechen lesen die Variablen', () => {
  it('der Kopf zeichnet mit dem Modus-Akzent', () => {
    expect(header).toContain('style={{ stroke: MODE_ACCENT }}');
  });

  it('Deckungen laufen ueber color-mix, nicht ueber Hex-Anhaengsel', () => {
    expect(MODE_ACCENT).toBe('var(--rsd-accent, #d6ad68)');
    expect(modeAccent(40)).toBe('color-mix(in srgb, var(--rsd-accent, #d6ad68) 40%, transparent)');
    expect(modeVeil(100)).toContain('color-mix(in srgb, var(--rsd-veil');
  });
});

describe('Farbmodus — nur Farbe, nicht Inhalt', () => {
  it('kein Text und kein Layout haengt am Modus', () => {
    expect(header).not.toContain('mode === ');
  });
});
