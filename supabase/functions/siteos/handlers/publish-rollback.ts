// siteos/publish-history + siteos/publish-rollback — Rückkehr zu einer
// früheren Production-Version (P1-04).
//
//   POST publish-history   { tenant_id, blueprint_id }
//     → letzte Production-Versionen des gebundenen Projekts (jedes Mitglied)
//   POST publish-rollback  { tenant_id, blueprint_id, target_deployment_id, confirm_rollback: true }
//     → Cloudflare-Pages-Rollback auf diese Version (nur owner/admin)
//
// Diese Datei verdrahtet nur Auth (JWT), Umgebung und Clients. Rechte,
// Mandantentrennung, Freigabeprüfung, fail-closed und Idempotenz liegen in
// `../production-rollback.ts` und sind dort per vitest geprüft.
//
// Keine Domain-/DNS-Operation, kein Upload, keine Projektanlage.

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { handleOptions, jsonError, jsonResponse, methodNotAllowed } from '../../_shared/gateway.ts';
import {
  getPagesDeployment,
  getPagesProject,
  rollbackPagesDeployment,
} from '../cloudflare-pages.ts';
import {
  loadProductionHistory,
  rollbackProduction,
  type CloudflareRollbackTransport,
  type CoreResult,
  type RollbackContext,
} from '../production-rollback.ts';

async function context(req: Request): Promise<
  { ok: true; ctx: RollbackContext; body: Record<string, unknown> } | { ok: false; response: Response }
> {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return { ok: false, response: jsonError(400, 'BAD_REQUEST', 'invalid json') };
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return { ok: false, response: jsonError(400, 'BAD_REQUEST', 'invalid json') };
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return { ok: false, response: jsonError(401, 'UNAUTHORIZED', 'missing bearer token') };
  }

  const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
  const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SERVICE_ROLE) {
    return { ok: false, response: jsonError(503, 'NOT_CONFIGURED', 'server not configured') };
  }
  const CLOUDFLARE_API_TOKEN = Deno.env.get('CLOUDFLARE_API_TOKEN') ?? '';
  const CLOUDFLARE_ACCOUNT_ID = Deno.env.get('CLOUDFLARE_ACCOUNT_ID') ?? '';

  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const { data: userResp, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userResp.user) {
    return { ok: false, response: jsonError(401, 'UNAUTHORIZED', 'invalid token') };
  }

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE, {
    auth: { persistSession: false },
  });

  const creds = { accountId: CLOUDFLARE_ACCOUNT_ID, apiToken: CLOUDFLARE_API_TOKEN };
  const cloudflare: CloudflareRollbackTransport = {
    configured: Boolean(CLOUDFLARE_API_TOKEN && CLOUDFLARE_ACCOUNT_ID),
    getProject: (projectName) => getPagesProject({ ...creds, projectName }),
    getDeployment: (projectName, deploymentId) =>
      getPagesDeployment({ ...creds, projectName, deploymentId }),
    rollback: (projectName, deploymentId) =>
      rollbackPagesDeployment({ ...creds, projectName, deploymentId }),
  };

  return { ok: true, ctx: { admin, cloudflare, userId: userResp.user.id }, body };
}

function respond<T>(result: CoreResult<T>): Response {
  return result.ok
    ? jsonResponse(result.data)
    : jsonError(result.status, result.code, result.message);
}

export async function handleHistory(req: Request): Promise<Response> {
  const preflight = handleOptions(req);
  if (preflight) return preflight;
  if (req.method !== 'POST') return methodNotAllowed();
  const prepared = await context(req);
  if (!prepared.ok) return prepared.response;
  const { ctx, body } = prepared;
  return respond(await loadProductionHistory(ctx, {
    tenantId: String(body.tenant_id ?? '').trim(),
    blueprintId: String(body.blueprint_id ?? '').trim(),
  }));
}

export async function handle(req: Request): Promise<Response> {
  const preflight = handleOptions(req);
  if (preflight) return preflight;
  if (req.method !== 'POST') return methodNotAllowed();
  const prepared = await context(req);
  if (!prepared.ok) return prepared.response;
  const { ctx, body } = prepared;
  return respond(await rollbackProduction(ctx, {
    tenantId: String(body.tenant_id ?? '').trim(),
    blueprintId: String(body.blueprint_id ?? '').trim(),
    targetDeploymentId: String(body.target_deployment_id ?? '').trim(),
    confirm: body.confirm_rollback === true,
  }));
}
