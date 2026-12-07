// site-inbox — öffentlicher Formular-Endpoint veröffentlichter SiteOS-Seiten
// (P1-01, Anfragen-Inbox für SYNC Pages). Migration:
// supabase/migrations/20261207143000_site_inbox.sql (nicht angewendet).
//
// Auth: keine (verify_jwt = false in supabase/config.toml). Einziger
// Schlüssel ist die serverseitig erzeugte `site_ref`; Auflösung fail-closed
// über public.resolve_site_inbox (nur service_role). Kein KI-Aufruf.
//
// Kundendomains (P1-03): Turnstile-Hostname und Rücksprung gelten zusätzlich
// für von Cloudflare verifizierte Domains des Projekts
// (public.site_verified_custom_domains, Migration 20261207170000). Diese
// Domains müssen im Turnstile-Widget als Hostname eingetragen sein.
//
// Secrets: TURNSTILE_SECRET_KEY. Fehlt es, antwortet die Function 503 und
// schreibt nichts — sie ist damit bis zur bewussten Inbetriebnahme aus.
// SITE_INBOX_IP_HASH_SALT (optional): Salz für den IP-Hash des Teillimits je
// IP. Fehlt es, wird kein IP-Hash gespeichert (nie Klartext).
// Nicht in src/config/production-edge-functions.ts (nicht deployt).
//
// Benachrichtigung per E-Mail: nicht verdrahtet — wartet auf
// Owner-Entscheidung Mailweg (siehe notify.ts).
//
// Logik: handler.ts / logic.ts / repo.ts / turnstile.ts, getestet in
// test/edge/site-inbox.test.ts.

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { jsonError } from '../_shared/gateway.ts';
import { handleSiteInbox } from './handler.ts';
import { createSupabaseRepo } from './repo.ts';
import { createTurnstileVerifier } from './turnstile.ts';

Deno.serve(async (req) => {
  try {
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
    const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const turnstileSecret = Deno.env.get('TURNSTILE_SECRET_KEY') ?? '';
    if (!SUPABASE_URL || !SERVICE_ROLE) {
      return jsonError(500, 'INTERNAL', 'server not configured');
    }
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });
    return await handleSiteInbox(req, {
      repo: createSupabaseRepo(admin),
      turnstileSecret,
      verifyTurnstile: createTurnstileVerifier(turnstileSecret),
      ipHashSalt: Deno.env.get('SITE_INBOX_IP_HASH_SALT') ?? '',
      // Kein Notifier gesetzt — Mailweg offen (notify.ts).
    });
  } catch (e) {
    console.error('[site-inbox]', e instanceof Error ? e.message : String(e));
    return jsonError(500, 'INTERNAL', 'unexpected error');
  }
});
