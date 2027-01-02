import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const getSession = vi.fn();
vi.mock('../../../src/lib/supabase', () => ({
  getSupabase: () => ({ auth: { getSession } }),
  isSupabaseConfigured: () => true,
}));

import { AuthCallbackRecovery } from '../../../src/features/auth/AuthCallbackRecovery';
import {
  POST_AUTH_TARGET_KEY,
  POST_AUTH_TARGET_TTL_MS,
  consumePostAuthTarget,
  detectRootAuthCallback,
  rememberPostAuthTarget,
} from '../../../src/lib/post-auth-target';

function setLocation(url: string) {
  window.history.replaceState({}, '', url);
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthCallbackRecovery />
      <Routes>
        <Route path="/" element={<div>landing</div>} />
        <Route path="/welcome" element={<div>welcome</div>} />
        <Route path="/app/start" element={<div>app-start</div>} />
        <Route path="/login" element={<div>login</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('post-auth-target', () => {
  beforeEach(() => window.localStorage.clear());

  it('merkt interne Pfade und liest sie genau einmal aus', () => {
    rememberPostAuthTarget('/app/start?x=1', 1_000);
    expect(consumePostAuthTarget(2_000)).toBe('/app/start?x=1');
    expect(consumePostAuthTarget(2_000)).toBeNull();
  });

  it('verwirft externe Ziele (Open-Redirect)', () => {
    rememberPostAuthTarget('https://evil.example/');
    rememberPostAuthTarget('//evil.example/');
    expect(window.localStorage.getItem(POST_AUTH_TARGET_KEY)).toBeNull();
  });

  it('verwirft manipulierte oder abgelaufene Einträge', () => {
    window.localStorage.setItem(POST_AUTH_TARGET_KEY, JSON.stringify({ path: '//evil.example', at: 1 }));
    expect(consumePostAuthTarget(2)).toBeNull();
    rememberPostAuthTarget('/welcome', 0);
    expect(consumePostAuthTarget(POST_AUTH_TARGET_TTL_MS + 1)).toBeNull();
  });

  it('erkennt Rücksprünge nur auf der Startseite', () => {
    expect(detectRootAuthCallback({ pathname: '/', search: '?code=abc', hash: '' })).toEqual({ kind: 'code' });
    expect(detectRootAuthCallback({ pathname: '/integrations/stripe/callback', search: '?code=abc', hash: '' })).toBeNull();
    expect(detectRootAuthCallback({ pathname: '/', search: '', hash: '' })).toBeNull();
    expect(
      detectRootAuthCallback({ pathname: '/', search: '?error=access_denied&error_description=nope', hash: '' }),
    ).toEqual({ kind: 'error', error: 'access_denied', description: 'nope' });
  });
});

describe('AuthCallbackRecovery', () => {
  beforeEach(() => {
    window.localStorage.clear();
    getSession.mockReset();
  });
  afterEach(() => setLocation('/'));

  it('führt nach eingelöstem Code zum gemerkten Ziel statt auf der Landing zu bleiben', async () => {
    rememberPostAuthTarget('/app/start');
    setLocation('/?code=abc#voice');
    getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } });
    renderAt('/?code=abc');
    expect(await screen.findByText('app-start')).toBeTruthy();
  });

  it('nutzt /welcome, wenn kein Ziel gemerkt ist', async () => {
    setLocation('/?code=abc');
    getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } });
    renderAt('/?code=abc');
    expect(await screen.findByText('welcome')).toBeTruthy();
  });

  it('bleibt ohne Session auf der Startseite (fail-closed)', async () => {
    rememberPostAuthTarget('/app/start');
    setLocation('/?code=abgelaufen');
    getSession.mockResolvedValue({ data: { session: null } });
    renderAt('/?code=abgelaufen');
    await waitFor(() => expect(getSession).toHaveBeenCalled());
    expect(screen.getByText('landing')).toBeTruthy();
  });

  it('zeigt Provider-Fehler auf /login', async () => {
    setLocation('/?error=access_denied&error_description=abgebrochen');
    renderAt('/?error=access_denied');
    expect(await screen.findByText('login')).toBeTruthy();
    expect(getSession).not.toHaveBeenCalled();
  });

  it('tut auf normalen Seitenaufrufen nichts', async () => {
    setLocation('/');
    renderAt('/');
    expect(screen.getByText('landing')).toBeTruthy();
    expect(getSession).not.toHaveBeenCalled();
  });
});
