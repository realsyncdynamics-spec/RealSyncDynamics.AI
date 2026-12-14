// Lager, Finanzen und Kodee (07.12.2026): eigene Programme im Arbeitsbereich.
// Jede Route liegt hinter AppGate (Anmeldung) und in der GovernanceBrowserShell.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const app = readFileSync(resolve(__dirname, '../../src/App.tsx'), 'utf8');

describe('Lager, Finanzen, Kodee nur angemeldet im Arbeitsbereich', () => {
  const routes = app.match(/<Route path="\/(operations|finance|kodee)[^"]*" element=\{[^\n]*/g) ?? [];

  it('findet alle 17 Routen', () => {
    expect(routes).toHaveLength(17);
  });

  it.each(routes)('%s', (line) => {
    expect(line).toMatch(/element=\{<AppGate><GovernanceBrowserShell>/);
  });
});
