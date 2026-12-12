// website-domain-manager — eigene Domains fuer SYNC-Pages-Kundenseiten (P1-03).
//
// POST /functions/v1/website-domain-manager
// Authorization: Bearer <Nutzer-JWT>
// Body: { action: 'connect-domain' | 'refresh-status' | 'disconnect-domain', project_id, domain, retry? }
//   (Aliasse fuer refresh-status: 'validate-domain', 'check-ssl')
//
// Der Mandant wird aus dem Projekt abgeleitet und gegen die Mitgliedschaft
// des JWT-Nutzers geprueft (nur owner/admin). Ein `tenant_id` im Body wird
// ignoriert. Die Domain wird per Cloudflare Pages Custom Domains API am
// Pages-Projekt der Seite angelegt; den Status (ausstehend / verifiziert /
// SSL aktiv / Fehler) liefert ausschliesslich Cloudflare.
//
// Secrets: CLOUDFLARE_API_TOKEN (Recht: Account → Cloudflare Pages → Edit),
// CLOUDFLARE_ACCOUNT_ID. Fehlt eines, antwortet die Function 503 und
// schreibt nichts.
//
// Logik: handler.ts / domains.ts / cloudflare-domains.ts / repo.ts,
// getestet in test/edge/website-domain-manager.test.ts.

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { jsonError } from '../_shared/gateway.ts';
import { handleDomainManager } from './handler.ts';
import { createCloudflareDomainsClient } from './cloudflare-domains.ts';
import { createSupabaseDomainRepo } from './repo.ts';

Deno.serve(async (req) => {
  try {
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
    const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SERVICE_ROLE) {
      return jsonError(500, 'INTERNAL', 'server not configured');
    }
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

    return await handleDomainManager(req, {
      async authenticate(r) {
        const authHeader = r.headers.get('Authorization');
        if (!authHeader?.startsWith('Bearer ')) return null;
        const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
          global: { headers: { Authorization: authHeader } },
          auth: { persistSession: false },
        });
        const { data, error } = await userClient.auth.getUser();
        if (error || !data?.user?.id) return null;
        return data.user.id;
      },
      repo: createSupabaseDomainRepo(admin),
      cloudflare: createCloudflareDomainsClient(
        Deno.env.get('CLOUDFLARE_ACCOUNT_ID') ?? '',
        Deno.env.get('CLOUDFLARE_API_TOKEN') ?? '',
      ),
    });
  } catch (e) {
    console.error('[website-domain-manager]', e instanceof Error ? e.message : String(e));
    return jsonError(500, 'INTERNAL', 'unexpected error');
  }
});
