/**
 * Fängt Login-Rücksprünge ab, die auf der Startseite landen (`/?code=…`).
 *
 * Supabase leitet auf die Site-URL um, wenn das angefragte `redirectTo`
 * nicht freigegeben ist. Ohne diese Komponente tauscht der Client den
 * Code zwar ein, die Person bleibt aber auf der Landing. Hier warten wir
 * auf die Session und navigieren zum gemerkten Ziel (Fallback `/welcome`).
 * Provider-Fehler gehen an `/login`, das sie lesbar anzeigt.
 *
 * Rendert nichts. Ohne Session (Code abgelaufen, anderer Browser) bleibt
 * die Startseite stehen — fail-closed, kein Zugriff ohne Anmeldung.
 */
import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { getSupabase, isSupabaseConfigured } from '../../lib/supabase';
import {
  DEFAULT_POST_AUTH_TARGET,
  consumePostAuthTarget,
  detectRootAuthCallback,
  type RootAuthCallback,
} from '../../lib/post-auth-target';

export function AuthCallbackRecovery() {
  const navigate = useNavigate();
  // Beim ersten Render lesen: der Supabase-Client entfernt `code` nach dem
  // Tausch per history.replaceState aus der Adresszeile.
  const callback = useRef<RootAuthCallback>(
    typeof window !== 'undefined' ? detectRootAuthCallback(window.location) : null,
  );

  useEffect(() => {
    const cb = callback.current;
    if (!cb) return;
    callback.current = null;

    if (cb.kind === 'error') {
      consumePostAuthTarget();
      const params = new URLSearchParams({ error: cb.error });
      if (cb.description) params.set('error_description', cb.description);
      navigate(`/login?${params.toString()}`, { replace: true });
      return;
    }

    if (!isSupabaseConfigured()) return;
    let cancelled = false;
    void getSupabase()
      .auth.getSession()
      .then(({ data }) => {
        if (cancelled || !data.session?.user) return;
        navigate(consumePostAuthTarget() ?? DEFAULT_POST_AUTH_TARGET, { replace: true });
      })
      .catch(() => null);
    return () => {
      cancelled = true;
    };
  }, [navigate]);

  return null;
}
