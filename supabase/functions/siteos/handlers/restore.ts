// siteos-restore — ältere Entwurfsversion als neue Version wiederherstellen.
//
// POST /functions/v1/siteos/restore
// Auth: Authorization: Bearer <user JWT>
// Body:
//   {
//     tenant_id: string,
//     slug: string,
//     base_sha256: string,      // jüngster Stand, auf dem der Nutzer steht
//     restore_version: number   // ältere Version k (< aktuelle Version)
//   }
//
// Antwort wie `siteos/edit`: neue Version n+1 mit Vorgänger-Hash, Befunden und
// Bewertung. Die Entscheidungen stehen in `../restore-flow.ts` (getestet); hier
// werden nur Supabase, Entitlement und Persistenz angeschlossen. Die
// Live-Veröffentlichung bleibt unberührt.

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { handleOptions, jsonResponse, jsonError, methodNotAllowed } from '../../_shared/gateway.ts';
import {
  analyzeBlueprint,
  canonicalHash,
  computeScores,
  type RuntimeFinding,
  type ScoreBreakdown,
  type SiteBlueprint,
} from '../../../../packages/siteos-core/src/index.ts';
import { persistBlueprintVersion } from '../persist.ts';
import { gateSiteEdit } from '../site-entitlements.ts';
import { canEditSite } from '../approval-policy.ts';
import { parseRestoreBody, runRestore, type BlueprintRow } from '../restore-flow.ts';

const ROW_COLUMNS = 'id, version, blueprint, content_sha256, origin_source, origin_model, project_id';

export async function handle(req: Request): Promise<Response> {
  const preflight = handleOptions(req);
  if (preflight) return preflight;
  if (req.method !== 'POST') return methodNotAllowed();

  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) return jsonError(401, 'UNAUTHORIZED', 'missing bearer token');

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return jsonError(400, 'BAD_REQUEST', 'invalid json');
  }
  const input = parseRestoreBody(raw);
  if ('ok' in input) return jsonError(input.status, input.code, input.message);

  const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
  const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
  const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const { data: userResp, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userResp.user) return jsonError(401, 'UNAUTHORIZED', 'invalid token');
  const userId = userResp.user.id;
  const userEmail = userResp.user.email ?? null;

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

  try {
    const result = await runRestore<SiteBlueprint, RuntimeFinding[], ScoreBreakdown>({
      async memberRole(tenantId) {
        const { data } = await admin
          .from('memberships').select('role')
          .eq('tenant_id', tenantId).eq('user_id', userId).maybeSingle<{ role: string }>();
        return data?.role ?? null;
      },
      canEdit: canEditSite,
      async entitlementDenied(tenantId) {
        const denied = await gateSiteEdit(admin, tenantId);
        if (!denied) return null;
        const body = await denied.clone().json().catch(() => null) as { error?: { code?: string; message?: string } } | null;
        return {
          status: denied.status,
          code: body?.error?.code ?? 'FORBIDDEN',
          message: body?.error?.message ?? 'entitlement missing',
        };
      },
      async loadLatest(tenantId, slug) {
        const { data } = await admin
          .from('siteos_blueprints').select(ROW_COLUMNS)
          .eq('tenant_id', tenantId).eq('slug', slug)
          .order('version', { ascending: false }).limit(1)
          .maybeSingle<BlueprintRow<SiteBlueprint>>();
        return data ?? null;
      },
      async loadVersion(tenantId, slug, version) {
        const { data } = await admin
          .from('siteos_blueprints').select(ROW_COLUMNS)
          .eq('tenant_id', tenantId).eq('slug', slug).eq('version', version)
          .maybeSingle<BlueprintRow<SiteBlueprint>>();
        return data ?? null;
      },
      hash: (blueprint) => canonicalHash(blueprint),
      analyze(blueprint) {
        const findings = analyzeBlueprint(blueprint);
        return { findings, scores: computeScores(findings) };
      },
      async persist(args) {
        const persisted = await persistBlueprintVersion({
          admin,
          tenantId: input.tenantId,
          userId,
          userEmail,
          blueprint: args.blueprint,
          blueprintSha256: args.blueprintSha256,
          findings: args.findings,
          scores: args.scores,
          projectId: args.projectId,
          originSource: args.originSource,
          originModel: args.originModel,
          nowIso: new Date().toISOString(),
          // Wiederherstellen ist Redaktion (Content Governance), keine Transformation.
          workflow: 'content-governance',
          auditSource: 'siteos.restore',
          auditAction: 'siteos.blueprint.restore',
          auditPayload: args.auditPayload,
          expectedPrevSha256: args.expectedPrevSha256,
        });
        if ('error' in persisted) return persisted;
        if (persisted.unchanged) return persisted;
        return {
          unchanged: false,
          blueprintId: persisted.blueprintId,
          version: persisted.version,
          prevHash: persisted.prevHash,
          provenanceLinked: persisted.provenanceLinked,
        };
      },
    }, input);

    if (!result.ok) return jsonError(result.status, result.code, result.message);
    return jsonResponse(result.body);
  } catch (e) {
    console.error(JSON.stringify({
      level: 'error', scope: 'siteos_restore_failed',
      error: (e as Error)?.message ?? String(e),
    }));
    return jsonError(500, 'INTERNAL', 'siteos-restore failed');
  }
}
