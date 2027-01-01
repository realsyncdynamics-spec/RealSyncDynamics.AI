/**
 * Oeffentliche Landing-Tokens und Kopfzeile. Die Palette selbst steht in
 * `landing-theme.ts`; geprueft wird die Bindung daran, nicht ein Farbwert.
 * Die frueheren Hero-/Europe-network-Pruefungen lasen die abgeloeste
 * MainLanding samt HeroTitanium und sind mit ihr entfallen.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '../..');
const theme = readFileSync(resolve(root, 'src/components/landing/landing-theme.ts'), 'utf8');
const header = readFileSync(resolve(root, 'src/components/landing/PublicDarkHeader.tsx'), 'utf8');

describe('Landing — Tokens und Kopfzeile', () => {
  it('die Token-Datei bleibt die einzige Quelle der Landing-Typografie', () => {
    expect(theme).toContain('Playfair Display');
    expect(theme).toContain('LANDING_ACCENT');
    expect(theme).toContain('LANDING_CTA_GLOW');
  });

  it('locks Replit header chrome', () => {
    expect(header).toContain('REALSYNCDYNAMICS.AI');
    expect(header).toContain('Produkt');
    expect(header).toContain('Evidence');
    expect(header).toContain('Preise');
    expect(header).toContain('HERO_SCAN_CTA_LABEL');
    expect(header).toContain('to="/audit"');
  });
});
