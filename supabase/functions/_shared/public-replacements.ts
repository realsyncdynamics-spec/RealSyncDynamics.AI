// Öffentliche P0-Ersatzwege für die anonymen RPCs public.audit_share_get(uuid)
// und public.platform_stats() (aus #2511).
//
// Gehostet als Unterpfade der bestehenden, öffentlichen Function `gdpr-audit`
// (verify_jwt = false), weil das Projekt keine neuen Function-Slots anlegen
// kann (Supabase-Org-Plan „free“: 100 Functions je Projekt, live 191;
// Lauf #601 am 12.12.2026 → HTTP 402 function.max_count). Owner-Entscheidung
// 12.12.2026: in bestehende Function einbauen statt Plan-Upgrade.
//
//   POST /functions/v1/gdpr-audit/share           Body { token: uuid }
//   GET|POST /functions/v1/gdpr-audit/platform-stats
//
// Intern ruft service_role die bestehenden SECURITY-DEFINER-Funktionen auf.
// Dafür braucht service_role EXECUTE (sql/companion-service-role-grants-for-replacements.sql).
// Rate-Limit pro IP über das vorhandene bot_rate_hit. Keine Domain-/E-Mail-/Firmenwerte.

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { buildCorsHeaders, handleOptions, jsonResponse, jsonError } from './gateway.ts';
import {
  PUBLIC_SHARE_RATE, PUBLIC_STATS_RATE, enforceAnonIpLimit, rateLimitedResponse,
} from './public-anon-limit.ts';

export type PublicReplacementRoute = 'share' | 'platform-stats';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CACHE_TTL_MS = 60_000;
const routeCors = buildCorsHeaders('GET, POST, OPTIONS');

/** Erkennt `/gdpr-audit/share` bzw. `/gdpr-audit/platform-stats` (auch mit `/functions/v1`-Präfix). */
export function matchPublicReplacementRoute(pathname: string): PublicReplacementRoute | null {
  const p = pathname.replace(/\/+$/, '');
  if (/(^|\/)gdpr-audit\/share$/.test(p)) return 'share';
  if (/(^|\/)gdpr-audit\/platform-stats$/.test(p)) return 'platform-stats';
  return null;
}

type PlatformStatsRow = {
  domains_scanned: number;
  audits_total: number;
  open_risks: number;
  evidence_pct: number;
  last_scan_at: string | null;
};

let statsCache: { at: number; row: PlatformStatsRow } | null = null;

function adminClient() {
  const url = Deno.env.get('SUPABASE_URL')!;
  const srk = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  return createClient(url, srk, { auth: { persistSession: false } });
}

function rateSecret(): string {
  return Deno.env.get('BOT_RATE_LIMIT_SALT') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
}

const err = (status: number, code: string, message: string) => jsonError(status, code, message, routeCors);

export async function handlePublicReplacement(req: Request, route: PublicReplacementRoute): Promise<Response> {
  const preflight = handleOptions(req, routeCors);
  if (preflight) return preflight;

  if (route === 'share') {
    if (req.method !== 'POST') return err(405, 'BAD_REQUEST', 'POST only');
    let body: Record<string, unknown>;
    try { body = await req.json(); } catch { return err(400, 'BAD_REQUEST', 'invalid json body'); }
    const token = typeof body.token === 'string' ? body.token.trim() : '';
    if (!UUID_RE.test(token)) return err(400, 'BAD_REQUEST', 'token must be a uuid');

    const admin = adminClient();
    const limited = await enforceAnonIpLimit(admin, req, 'public:audit-share:ip', PUBLIC_SHARE_RATE, rateSecret());
    if (!limited.allowed) return rateLimitedResponse(err, limited);

    const { data, error } = await admin.rpc('audit_share_get', { p_id: token });
    if (error) {
      console.error('gdpr-audit/share: rpc failed', error.message);
      return err(500, 'INTERNAL', 'share lookup failed');
    }
    return jsonResponse(Array.isArray(data) ? data : [], 200, routeCors);
  }

  if (req.method !== 'GET' && req.method !== 'POST') return err(405, 'BAD_REQUEST', 'GET or POST only');
  const admin = adminClient();
  const limited = await enforceAnonIpLimit(admin, req, 'public:platform-stats:ip', PUBLIC_STATS_RATE, rateSecret());
  if (!limited.allowed) return rateLimitedResponse(err, limited);

  if (statsCache && Date.now() - statsCache.at < CACHE_TTL_MS) {
    return jsonResponse({ ok: true, ...statsCache.row }, 200, routeCors);
  }
  const { data, error } = await admin.rpc('platform_stats').single();
  if (error || !data) {
    console.error('gdpr-audit/platform-stats: rpc failed', error?.message ?? 'empty');
    return err(500, 'INTERNAL', 'platform stats unavailable');
  }
  const row = data as PlatformStatsRow;
  statsCache = { at: Date.now(), row };
  return jsonResponse({ ok: true, ...row }, 200, routeCors);
}
