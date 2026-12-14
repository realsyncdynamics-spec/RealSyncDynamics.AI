// local-growth-provider — serverseitige DataForSEO-Abfragen der Local Growth
// Engine (S-3). Migration: supabase/migrations/20261214130000_local_growth_provider_runs.sql.
//
// POST /functions/v1/local-growth-provider
// Authorization: Bearer <Nutzer-JWT>   (verify_jwt = true in supabase/config.toml; AAL2/MFA Pflicht)
// Optional: x-tenant-id (nur wirksam, wenn der Nutzer dort owner/admin ist)
// Body: { op: 'keywords', keywords: string[], location: {code}|{name} }
//     | { op: 'serp', keyword, location, device: 'desktop'|'mobile', depth? }
//
// Function-Secrets (Namen; Werte setzt nur der Owner, nie im Repo):
//   DATAFORSEO_LOGIN, DATAFORSEO_PASSWORD   fehlt eins → blocked_missing_credentials
//   LG_BUDGET_RUN_USD, LG_BUDGET_MONTH_USD  fehlt/ungültig → blocked_missing_budget
// Ohne diese Werte erfolgt kein Provider-Aufruf. Nicht in
// src/config/production-edge-functions.ts (nicht deployt).
//
// Logik: handler.ts / repo.ts, getestet in test/edge/local-growth-provider.test.ts.

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { jsonError } from '../_shared/gateway.ts';
import { sha256Hex } from '../_shared/hash.ts';
import { handleLocalGrowthProvider, LG_CORS, LG_ENV_KEYS, type LgEnv } from './handler.ts';
import { createLgAuth, createLgRepo } from './repo.ts';

Deno.serve(async (req) => {
  try {
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
    const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SERVICE_ROLE) {
      return jsonError(500, 'INTERNAL', 'server not configured', LG_CORS);
    }
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });
    const env: LgEnv = {};
    for (const key of LG_ENV_KEYS) env[key] = Deno.env.get(key);

    return await handleLocalGrowthProvider(req, {
      auth: createLgAuth((authHeader) =>
        createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
          global: { headers: { Authorization: authHeader } },
          auth: { persistSession: false },
        })),
      repo: createLgRepo(admin),
      env,
      transport: (url, init) => fetch(url, init),
      sha256Hex,
    });
  } catch (e) {
    // Nur Fehlertyp, keine Request-Details (Header enthalten Zugangsdaten).
    console.error(JSON.stringify({ scope: 'local_growth_provider', level: 'error', error: e instanceof Error ? e.name : 'unknown' }));
    return jsonError(500, 'INTERNAL', 'unexpected error', LG_CORS);
  }
});
