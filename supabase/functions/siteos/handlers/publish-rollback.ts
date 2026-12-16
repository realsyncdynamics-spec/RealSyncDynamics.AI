// siteos/publish-rollback — Production auf die vorherige veröffentlichte
// Version zurücksetzen (M1 L6).
//
// Nur Verdrahtung. Die Entscheidungslogik steht in `../rollback-flow.ts`
// (getestet in test/siteos/publish-rollback.test.ts), die Zielauswahl in
// `packages/siteos-core/src/publish/rollback.ts`.
//
// Schranken: Bearer-Token, Mandant serverseitig aus dem Blueprint (ein
// mitgeschicktes tenant_id ist nur Konsistenzprüfung), Mitgliedschaft im
// abgeleiteten Mandanten, Rolle owner/admin, Entitlement `siteos.publish`
// (fail-closed), Projekt nur über Blueprint + Mandant. Fehlertexte von
// Cloudflare/DB gehen nur ins Server-Log. Der Browser nennt weder Ziel-
// Deployment noch Cloudflare-Projekt noch Artefakt — nur die Version, die er
// als live gesehen hat (`from_deployment_id`, Idempotenzschlüssel).
//
// Kein Domain-/DNS-Eingriff, kein Upload, keine Migration.

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { audit } from '../../_shared/auditLog.ts';
import { handleOptions, jsonError, jsonResponse, methodNotAllowed } from '../../_shared/gateway.ts';
import {
  CloudflarePagesError,
  getPagesDeployment,
  getPagesProductionDeploymentId,
  rollbackPagesProduction,
} from '../cloudflare-pages.ts';
import { gateSitePublish } from '../site-entitlements.ts';
import { type FlowFailure, type RollbackDeps, runRollback } from '../rollback-flow.ts';

/** Obergrenze der gelesenen Historie je Projekt. */
const HISTORY_LIMIT = 200;

export async function handle(req: Request): Promise<Response> {
  const preflight = handleOptions(req);
  if (preflight) return preflight;
  if (req.method !== 'POST') return methodNotAllowed();

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return jsonError(400, 'BAD_REQUEST', 'invalid json');
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return jsonError(400, 'BAD_REQUEST', 'invalid json');
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return jsonError(401, 'UNAUTHORIZED', 'missing bearer token');
  }

  const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
  const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
  const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const CLOUDFLARE_API_TOKEN = Deno.env.get('CLOUDFLARE_API_TOKEN') ?? '';
  const CLOUDFLARE_ACCOUNT_ID = Deno.env.get('CLOUDFLARE_ACCOUNT_ID') ?? '';
  if (!CLOUDFLARE_API_TOKEN || !CLOUDFLARE_ACCOUNT_ID) {
    return jsonError(503, 'CLOUDFLARE_NOT_CONFIGURED', 'Cloudflare production transport is not configured');
  }

  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

  const deps: RollbackDeps = {
    async authenticate() {
      const { data, error } = await userClient.auth.getUser();
      if (error || !data.user) return null;
      return { userId: data.user.id, email: data.user.email ?? null };
    },

    async resolveBlueprintTenant(blueprintId) {
      const { data, error } = await admin
        .from('siteos_blueprints')
        .select('tenant_id')
        .eq('id', blueprintId)
        .maybeSingle<{ tenant_id: string | null }>();
      if (error) {
        logServerError('siteos_rollback_blueprint_lookup_failed', error.message);
        return { status: 500, code: 'INTERNAL', message: 'blueprint lookup failed' };
      }
      return data?.tenant_id ?? null;
    },

    async membershipRole(tenantId, userId) {
      const { data, error } = await admin
        .from('memberships')
        .select('role')
        .eq('tenant_id', tenantId)
        .eq('user_id', userId)
        .maybeSingle<{ role: string }>();
      if (error) return null; // fail-closed → 403
      return data?.role ?? null;
    },

    async publishEntitlement(tenantId) {
      const denied = await gateSitePublish(admin, tenantId);
      if (!denied) return null;
      try {
        const parsed = await denied.json() as { error?: { code?: string; message?: string } };
        return {
          status: denied.status,
          code: parsed.error?.code ?? 'FORBIDDEN',
          message: parsed.error?.message ?? 'siteos.publish not entitled',
        };
      } catch {
        return { status: denied.status, code: 'FORBIDDEN', message: 'siteos.publish not entitled' };
      }
    },

    async loadProject(tenantId, blueprintId) {
      const { data: bp } = await admin
        .from('siteos_blueprints')
        .select('id, project_id')
        .eq('id', blueprintId)
        .eq('tenant_id', tenantId)
        .maybeSingle<{ id: string; project_id: string | null }>();
      if (!bp) return { status: 404, code: 'NOT_FOUND', message: 'blueprint not found for this tenant' };
      if (!bp.project_id) {
        return { status: 409, code: 'PROJECT_REQUIRED', message: 'Rollback requires a website project bound to this blueprint' };
      }
      const { data: project } = await admin
        .from('website_projects')
        .select('id, configuration')
        .eq('id', bp.project_id)
        .eq('tenant_id', tenantId)
        .maybeSingle<{ id: string; configuration: Record<string, unknown> | null }>();
      if (!project) {
        return { status: 409, code: 'PROJECT_NOT_FOUND', message: 'bound website project not found for this tenant' };
      }
      const configuration = isRecord(project.configuration) ? project.configuration : {};
      const last = isRecord(configuration.siteos_last_production) ? configuration.siteos_last_production : {};
      return {
        id: project.id,
        cloudflareProjectName: readNonEmptyString(configuration.siteos_cloudflare_project_name),
        currentDeploymentId: readNonEmptyString(last.deployment_id),
        rolledBackFrom: readNonEmptyString(last.rolled_back_from),
        configuration,
      };
    },

    async loadProductionHistory(tenantId, projectId) {
      const { data, error } = await admin
        .from('deployment_logs')
        .select('event_type, status, details, created_at, completed_at')
        .eq('tenant_id', tenantId)
        .eq('project_id', projectId)
        .eq('event_type', 'deploy')
        .eq('status', 'success')
        .order('created_at', { ascending: false })
        .limit(HISTORY_LIMIT);
      if (error) {
        logServerError('siteos_rollback_history_failed', error.message);
        return { status: 500, code: 'INTERNAL', message: 'deployment history unavailable' };
      }
      return data ?? [];
    },

    async getRemoteDeployment(projectName, deploymentId) {
      try {
        const ref = await getPagesDeployment({
          accountId: CLOUDFLARE_ACCOUNT_ID,
          apiToken: CLOUDFLARE_API_TOKEN,
          projectName,
          deploymentId,
        });
        return ref ? { id: ref.id, url: ref.url, environment: ref.environment } : null;
      } catch (error) {
        return cloudflareFailure(error, 'siteos_rollback_target_verification_failed');
      }
    },

    async getProductionDeploymentId(projectName) {
      try {
        return await getPagesProductionDeploymentId({
          accountId: CLOUDFLARE_ACCOUNT_ID,
          apiToken: CLOUDFLARE_API_TOKEN,
          projectName,
        });
      } catch (error) {
        return cloudflareFailure(error, 'siteos_rollback_production_state_failed');
      }
    },

    async rollbackRemote(projectName, deploymentId) {
      try {
        const ref = await rollbackPagesProduction({
          accountId: CLOUDFLARE_ACCOUNT_ID,
          apiToken: CLOUDFLARE_API_TOKEN,
          projectName,
          deploymentId,
        });
        return { id: ref.id, url: ref.url, environment: ref.environment };
      } catch (error) {
        return cloudflareFailure(error, 'siteos_rollback_cloudflare_failed');
      }
    },

    async saveProductionState(tenantId, projectId, update) {
      // Compare-and-Set: nur schreiben, wenn noch die gesehene Version live ist.
      const { data, error } = await admin
        .from('website_projects')
        .update({
          status: 'live',
          deployment_url: update.deploymentUrl,
          last_deployed_at: new Date().toISOString(),
          configuration: update.configuration,
        })
        .eq('id', projectId)
        .eq('tenant_id', tenantId)
        .eq('configuration->siteos_last_production->>deployment_id', update.expectedDeploymentId)
        .select('id');
      if (error) return error.message;
      return Array.isArray(data) && data.length === 1 ? null : 'state_conflict: production state changed concurrently';
    },

    async insertDeploymentLog(row) {
      try {
        const { error } = await admin.from('deployment_logs').insert(row);
        return error ? error.message : null;
      } catch (error) {
        return error instanceof Error ? error.message : String(error);
      }
    },

    async audit(tenantId, actor, entry) {
      const result = await audit(admin, {
        tenant_id: tenantId,
        actor_user_id: actor.userId,
        actor_email: actor.email,
        action: entry.action,
        target_type: 'website_project',
        target_id: entry.targetId,
        payload: entry.payload,
      });
      return result.ok ? null : (result.error ?? 'audit failed');
    },

    alarm(scope, detail) {
      console.error(JSON.stringify({ level: 'alert', scope, ...detail }));
    },

    now: () => new Date().toISOString(),
  };

  try {
    const result = await runRollback(body, deps);
    if (result.status === 200) return jsonResponse(result.body);
    const error = (result.body.error ?? {}) as { code?: string; message?: string };
    return jsonError(result.status, error.code ?? 'INTERNAL', error.message ?? 'rollback failed');
  } catch (error) {
    console.error(JSON.stringify({
      level: 'error',
      scope: 'siteos_rollback_failed',
      error: error instanceof Error ? error.message : String(error),
    }));
    return jsonError(500, 'INTERNAL', 'rollback failed');
  }
}

/**
 * Cloudflare-Fehler: Code an den Client, Text nur ins Server-Log. Immer 502 —
 * ein 401/403 von Cloudflare (Token) ist kein Rechteproblem des Nutzers.
 */
function cloudflareFailure(error: unknown, scope: string): FlowFailure {
  const code = error instanceof CloudflarePagesError ? error.code : 'CLOUDFLARE_ROLLBACK_FAILED';
  logServerError(scope, error instanceof Error ? error.message : String(error), {
    code,
    upstream_status: error instanceof CloudflarePagesError ? error.status : null,
  });
  return { status: 502, code, message: 'Cloudflare request failed' };
}

function logServerError(scope: string, detail: string, extra: Record<string, unknown> = {}): void {
  console.error(JSON.stringify({ level: 'error', scope, error: detail, ...extra }));
}

function readNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
