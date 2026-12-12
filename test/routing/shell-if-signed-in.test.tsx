// Öffentliche Abläufe (/build, Claude Code Optimizer) bleiben ohne Login erreichbar;
// Angemeldete sehen sie im Arbeitsbereich (Owner 07.12.2026).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

let auth = { isAuthenticated: false, isLoading: false };
vi.mock('../../src/features/supabase/SupabaseAuthContext', () => ({ useSupabaseAuth: () => auth }));
vi.mock('../../src/components/governance-os/GovernanceBrowserShell', () => ({
  GovernanceBrowserShell: ({ children }: { children: React.ReactNode }) => <div data-testid="shell">{children}</div>,
}));
import { ShellIfSignedIn } from '../../src/features/auth/ShellIfSignedIn';

describe('ShellIfSignedIn', () => {
  it('ohne Anmeldung: Seite ohne Arbeitsbereich', () => {
    auth = { isAuthenticated: false, isLoading: false };
    render(<ShellIfSignedIn><p>Inhalt</p></ShellIfSignedIn>);
    expect(screen.getByText('Inhalt')).toBeInTheDocument();
    expect(screen.queryByTestId('shell')).toBeNull();
  });
  it('angemeldet: Seite im Arbeitsbereich', () => {
    auth = { isAuthenticated: true, isLoading: false };
    render(<ShellIfSignedIn><p>Inhalt</p></ShellIfSignedIn>);
    expect(screen.getByTestId('shell')).toHaveTextContent('Inhalt');
  });
  it('App.tsx: /build und alle fünf Optimizer-Routen nutzen ShellIfSignedIn', () => {
    const app = readFileSync(resolve(__dirname, '../../src/App.tsx'), 'utf8');
    const lines = app.match(/<Route path="(\/build|\/claude-code-optimizer[^"]*)" element=\{[^\n]*/g) ?? [];
    expect(lines).toHaveLength(6);
    for (const l of lines) expect(l).toContain('<ShellIfSignedIn>');
  });
});
