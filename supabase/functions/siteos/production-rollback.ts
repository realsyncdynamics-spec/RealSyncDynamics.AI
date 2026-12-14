// SiteOS — Rückkehr zu einer früheren Production-Version (P1-04).
//
// Kern ohne Deno-/jsr-Importe: Supabase-Client (service_role) und Cloudflare-
// Transport werden injiziert, damit vitest Rechte, Mandantentrennung,
// fail-closed-Verhalten und Idempotenz direkt prüfen kann. Der Handler
// `handlers/publish-rollback.ts` verdrahtet nur Umgebung und Clients.
//
// Regeln:
//   - Mandant und Rolle: Mitgliedschaft des per JWT verifizierten Nutzers im
//     Mandanten (service_role-Lesung), nie aus dem Body abgeleitet.
//     Zurückkehren dürfen nur owner/admin — dieselben Rollen wie beim
//     Production-Publish. Lesen der Liste darf jedes Mitglied.
//   - Projekt: wird serverseitig über den Blueprint des Mandanten aufgelöst.
//   - Ziel: muss in der Production-Historie DIESES Projekts stehen und
//     unter einer veröffentlichbaren Publish-Gate-Bewertung freigegeben
//     worden sein (`siteos_publish_evaluations.publishable`).
//   - Fail-closed: ohne Cloudflare-Konfiguration, bei Lesefehlern und bei
//     jedem Cloudflare-Fehler wird KEIN lokaler Zustand geändert.
//   - Idempotent: Ist das Ziel bereits live, kein Cloudflare-Aufruf.
//     Parallele Doppelklicks werden über eine optimistische Prüfung von
//     `last_deployed_at` erkannt.
//   - Prüfpfad: `governance_admin_log` (audit) und `deployment_logs`, ohne
//     E-Mail-Adressen oder Namen.

import { audit } from '../_shared/auditLog.ts';
import {
  PRODUCTION_HISTORY_KEY,
  currentProductionDeploymentId,
  findRollbackTarget,
  readProductionHistory,
  recordProductionActivation,
  type ProductionHistoryEntry,
} from './production-history.ts';

export const ROLLBACK_ROLES = new Set(['owner', 'admin']);

// Kein generierter Database-Typ im Repository (wie publish-production.ts).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AdminLike = { from: (table: string) => any };

export interface RemoteDeployment {
  id: string;
  url: string;
  environment: string | null;
  branch: string | null;
}

export interface CloudflareRollbackTransport {
  /** false, wenn Token oder Account fehlen → 503, nichts wird geändert. */
  configured: boolean;
  getProject(projectName: string): Promise<{ id: string; name: string } | null>;
  getDeployment(projectName: string, deploymentId: string): Promise<RemoteDeployment | null>;
  rollback(projectName: string, deploymentId: string): Promise<RemoteDeployment>;
}

export interface RollbackContext {
  admin: AdminLike;
  cloudflare: CloudflareRollbackTransport;
  /** Aus dem verifizierten JWT, nie aus dem Body. */
  userId: string;
  now?: () => string;
}

export type CoreResult<T> =
  | { ok: true; status: 200; data: T }
  | { ok: false; status: number; code: string; message: string };

export interface HistoryView {
  ok: true;
  project_id: string;
  current_deployment_id: string | null;
  can_rollback: boolean;
  versions: Array<Pick<
    ProductionHistoryEntry,
    'deployment_id' | 'artifact_sha256' | 'blueprint_version' | 'deployed_at' | 'activated_at' | 'trigger'
  > & { current: boolean }>;
}

export interface RollbackView {
  ok: true;
  already_current: boolean;
  production: {
    deployment_id: string;
    previous_deployment_id: string | null;
    artifact_sha256: string;
    blueprint_version: number | null;
    url: string | null;
    activated_at: string;
    recording_complete: boolean;
    recording_warnings: string[];
  };
}

interface ProjectRow {
  id: string;
  cloudflare_project_id: string | null;
  last_deployed_at: string | null;
  configuration: Record<string, unknown> | null;
}

function fail(status: number, code: string, message: string): CoreResult<never> {
  return { ok: false, status, code, message };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function errorFields(error: unknown, fallbackCode: string): { status: number; code: string; message: string } {
  const e = error as { status?: unknown; code?: unknown; message?: unknown } | null;
  const status = typeof e?.status === 'number' && e.status >= 400 && e.status < 500 ? e.status : 502;
  const code = typeof e?.code === 'string' && e.code ? e.code : fallbackCode;
  const message = typeof e?.message === 'string' && e.message ? e.message : 'Cloudflare request failed';
  return { status, code, message };
}

/** Mitgliedschaft + Blueprint → Projekt, alles im Mandanten. */
async function resolveProject(
  ctx: RollbackContext,
  tenantId: string,
  blueprintId: string,
): Promise<CoreResult<{ role: string; project: ProjectRow }>> {
  if (!tenantId) return fail(400, 'BAD_REQUEST', 'tenant_id required');
  if (!blueprintId) return fail(400, 'BAD_REQUEST', 'blueprint_id required');

  const { data: member, error: memberErr } = await ctx.admin
    .from('memberships')
    .select('role')
    .eq('tenant_id', tenantId)
    .eq('user_id', ctx.userId)
    .maybeSingle();
  if (memberErr) return fail(503, 'MEMBERSHIP_UNAVAILABLE', 'membership check failed');
  if (!member) return fail(403, 'FORBIDDEN', 'not a member of this tenant');

  const { data: blueprint, error: blueprintErr } = await ctx.admin
    .from('siteos_blueprints')
    .select('id, project_id')
    .eq('id', blueprintId)
    .eq('tenant_id', tenantId)
    .maybeSingle();
  if (blueprintErr) return fail(503, 'BLUEPRINT_UNAVAILABLE', 'blueprint lookup failed');
  if (!blueprint) return fail(404, 'NOT_FOUND', 'blueprint not found for this tenant');
  if (!blueprint.project_id) {
    return fail(409, 'PROJECT_REQUIRED', 'no website project is bound to this blueprint');
  }

  const { data: project, error: projectErr } = await ctx.admin
    .from('website_projects')
    .select('id, cloudflare_project_id, last_deployed_at, configuration')
    .eq('id', blueprint.project_id)
    .eq('tenant_id', tenantId)
    .maybeSingle();
  if (projectErr) return fail(503, 'PROJECT_UNAVAILABLE', 'website project lookup failed');
  if (!project) return fail(404, 'PROJECT_NOT_FOUND', 'website project not found for this tenant');

  return { ok: true, status: 200, data: { role: String(member.role), project: project as ProjectRow } };
}

/** Liste der letzten Production-Versionen (jedes Mitglied darf lesen). */
export async function loadProductionHistory(
  ctx: RollbackContext,
  input: { tenantId: string; blueprintId: string },
): Promise<CoreResult<HistoryView>> {
  const resolved = await resolveProject(ctx, input.tenantId, input.blueprintId);
  if (!resolved.ok) return resolved;
  const { role, project } = resolved.data;
  const configuration = isRecord(project.configuration) ? project.configuration : {};
  const current = currentProductionDeploymentId(configuration);
  const history = readProductionHistory(configuration);
  return {
    ok: true,
    status: 200,
    data: {
      ok: true,
      project_id: project.id,
      current_deployment_id: current,
      can_rollback: ROLLBACK_ROLES.has(role),
      versions: history.map((entry) => ({
        deployment_id: entry.deployment_id,
        artifact_sha256: entry.artifact_sha256,
        blueprint_version: entry.blueprint_version,
        deployed_at: entry.deployed_at,
        activated_at: entry.activated_at,
        trigger: entry.trigger,
        current: entry.deployment_id === current,
      })),
    },
  };
}

/** Rückkehr zu einer früheren Production-Version. */
export async function rollbackProduction(
  ctx: RollbackContext,
  input: { tenantId: string; blueprintId: string; targetDeploymentId: string; confirm: boolean },
): Promise<CoreResult<RollbackView>> {
  const now = ctx.now ?? (() => new Date().toISOString());
  if (input.confirm !== true) {
    return fail(400, 'BAD_REQUEST', 'Rollback requires confirm_rollback=true');
  }
  const targetId = input.targetDeploymentId.trim();
  if (!targetId) return fail(400, 'BAD_REQUEST', 'target_deployment_id required');

  const resolved = await resolveProject(ctx, input.tenantId, input.blueprintId);
  if (!resolved.ok) return resolved;
  const { role, project } = resolved.data;
  if (!ROLLBACK_ROLES.has(role)) {
    return fail(403, 'FORBIDDEN', `role "${role}" may not roll back SiteOS production`);
  }

  const configuration = isRecord(project.configuration) ? project.configuration : {};
  const history = readProductionHistory(configuration);
  const target = findRollbackTarget(history, targetId);
  if (!target) {
    return fail(404, 'ROLLBACK_TARGET_NOT_FOUND', 'target is not a production version of this project');
  }

  const currentId = currentProductionDeploymentId(configuration);
  if (currentId === target.deployment_id) {
    return alreadyCurrent(target, currentId, now());
  }

  // Ab hier sind Cloudflare-Aufrufe nötig — ohne Transport nichts ändern.
  if (!ctx.cloudflare.configured) {
    return fail(503, 'CLOUDFLARE_NOT_CONFIGURED', 'Cloudflare production transport is not configured');
  }
  const cloudflareProjectName = typeof configuration.siteos_cloudflare_project_name === 'string'
    ? configuration.siteos_cloudflare_project_name.trim()
    : '';
  if (!cloudflareProjectName) {
    return fail(409, 'CLOUDFLARE_PROJECT_REQUIRED', 'no Cloudflare Pages project recorded for this website');
  }

  // Freigabe der Zielversion: Sie muss einmal veröffentlichbar bewertet worden sein.
  if (!target.evaluation_id) {
    return fail(409, 'ROLLBACK_TARGET_UNGOVERNED', 'target version has no recorded publish evaluation');
  }
  const { data: evaluation, error: evaluationErr } = await ctx.admin
    .from('siteos_publish_evaluations')
    .select('id, artifact_sha256, publishable')
    .eq('id', target.evaluation_id)
    .eq('tenant_id', input.tenantId)
    .maybeSingle();
  if (evaluationErr) return fail(503, 'EVALUATION_UNAVAILABLE', 'publish evaluation lookup failed');
  if (
    !evaluation
    || evaluation.publishable !== true
    || evaluation.artifact_sha256 !== target.artifact_sha256
  ) {
    return fail(409, 'ROLLBACK_TARGET_UNGOVERNED', 'target version is not backed by a publishable evaluation');
  }

  // Read-only-Vorprüfung bei Cloudflare.
  let remoteProject: { id: string; name: string } | null;
  let remoteTarget: RemoteDeployment | null;
  try {
    remoteProject = await ctx.cloudflare.getProject(cloudflareProjectName);
    remoteTarget = remoteProject
      ? await ctx.cloudflare.getDeployment(cloudflareProjectName, target.deployment_id)
      : null;
  } catch (error) {
    const f = errorFields(error, 'CLOUDFLARE_PREFLIGHT_FAILED');
    return fail(f.status, f.code, f.message);
  }
  if (!remoteProject) {
    return fail(409, 'CLOUDFLARE_PROJECT_REQUIRED', 'the recorded Pages project no longer exists');
  }
  if (project.cloudflare_project_id && remoteProject.id !== project.cloudflare_project_id) {
    return fail(409, 'CLOUDFLARE_PROJECT_MISMATCH', 'recorded website project and Pages project no longer match');
  }
  if (!remoteTarget) {
    return fail(409, 'ROLLBACK_TARGET_MISSING', 'the target deployment no longer exists in Cloudflare');
  }
  if (remoteTarget.environment !== 'production') {
    return fail(409, 'ROLLBACK_TARGET_NOT_PRODUCTION', 'the target deployment is not a production deployment');
  }

  const startedAt = now();
  const trailBase = {
    project_id: project.id,
    blueprint_id: target.blueprint_id,
    from_deployment_id: currentId,
    to_deployment_id: target.deployment_id,
    to_artifact_sha256: target.artifact_sha256,
    to_blueprint_version: target.blueprint_version,
    to_evaluation_id: target.evaluation_id,
    cloudflare_project_name: cloudflareProjectName,
  };
  await audit(ctx.admin, {
    tenant_id: input.tenantId,
    actor_user_id: ctx.userId,
    actor_email: null, // Prüfpfad ohne PII
    action: 'siteos.publish.production.rollback.start',
    target_type: 'website_project',
    target_id: project.id,
    payload: trailBase,
  });

  let rolled: RemoteDeployment;
  try {
    rolled = await ctx.cloudflare.rollback(cloudflareProjectName, target.deployment_id);
  } catch (error) {
    const f = errorFields(error, 'CLOUDFLARE_ROLLBACK_FAILED');
    await recordRollbackFailure(ctx, input.tenantId, project.id, trailBase, f.code, f.message, startedAt, now());
    return fail(f.status, f.code, f.message);
  }

  const activatedAt = now();
  const liveUrl = remoteTarget.url || rolled.url || target.deployment_url;
  const activation: ProductionHistoryEntry = {
    ...target,
    deployment_url: liveUrl,
    activated_at: activatedAt,
    trigger: 'rollback',
    actor_user_id: ctx.userId,
  };
  const previousLast = isRecord(configuration.siteos_last_production)
    ? configuration.siteos_last_production
    : {};
  const nextConfiguration: Record<string, unknown> = {
    ...configuration,
    siteos_last_production: {
      ...previousLast,
      deployment_id: target.deployment_id,
      artifact_sha256: target.artifact_sha256,
      evaluation_id: target.evaluation_id,
      blueprint_id: target.blueprint_id,
      blueprint_version: target.blueprint_version,
      deployment_url: liveUrl,
      deployed_at: target.deployed_at,
      activated_at: activatedAt,
      trigger: 'rollback',
      actor_user_id: ctx.userId,
      rolled_back_from: currentId,
      cloudflare_rollback_deployment_id: rolled.id,
    },
    [PRODUCTION_HISTORY_KEY]: recordProductionActivation(history, activation),
  };

  // Optimistische Sperre: Nur schreiben, wenn seit dem Lesen niemand den
  // Live-Stand geändert hat (Doppelklick, paralleler Publish).
  let update = ctx.admin
    .from('website_projects')
    .update({
      status: 'live',
      deployment_url: liveUrl,
      last_deployed_at: activatedAt,
      configuration: nextConfiguration,
    })
    .eq('id', project.id)
    .eq('tenant_id', input.tenantId);
  update = project.last_deployed_at === null
    ? update.is('last_deployed_at', null)
    : update.eq('last_deployed_at', project.last_deployed_at);
  const { data: updatedRows, error: updateErr } = await update.select('id');

  const warnings: string[] = [];
  if (updateErr) {
    warnings.push(`ROLLBACK_STATE_NOT_RECORDED: ${String(updateErr.message ?? updateErr)}`);
  } else if (!Array.isArray(updatedRows) || updatedRows.length === 0) {
    // Jemand war schneller. Ist das Ziel inzwischen der Live-Stand, war es
    // ein Doppelklick: dasselbe Ergebnis, kein Fehler.
    const { data: fresh } = await ctx.admin
      .from('website_projects')
      .select('configuration')
      .eq('id', project.id)
      .eq('tenant_id', input.tenantId)
      .maybeSingle();
    const freshCurrent = currentProductionDeploymentId(
      isRecord(fresh?.configuration) ? fresh.configuration : {},
    );
    if (freshCurrent === target.deployment_id) {
      return alreadyCurrent(target, freshCurrent, activatedAt);
    }
    await recordRollbackFailure(
      ctx, input.tenantId, project.id, trailBase, 'ROLLBACK_CONCURRENT_CHANGE',
      'production state changed concurrently; Cloudflare was rolled back but the local state was not updated',
      startedAt, now(),
    );
    return fail(
      409,
      'ROLLBACK_CONCURRENT_CHANGE',
      'Production was changed concurrently. Reload the version list and verify the live state.',
    );
  }

  const { error: logErr } = await ctx.admin.from('deployment_logs').insert({
    project_id: project.id,
    tenant_id: input.tenantId,
    event_type: 'deploy',
    status: 'success',
    title: 'SiteOS Cloudflare production rollback',
    message: liveUrl,
    details: { ...trailBase, rollback: true, cloudflare_rollback_deployment_id: rolled.id },
    triggered_by: 'user',
    triggered_by_user_id: ctx.userId,
    started_at: startedAt,
    completed_at: activatedAt,
  });
  if (logErr) warnings.push(`ROLLBACK_LOG_NOT_RECORDED: ${String(logErr.message ?? logErr)}`);

  const audited = await audit(ctx.admin, {
    tenant_id: input.tenantId,
    actor_user_id: ctx.userId,
    actor_email: null,
    action: 'siteos.publish.production.rolled_back',
    target_type: 'website_project',
    target_id: project.id,
    payload: { ...trailBase, cloudflare_rollback_deployment_id: rolled.id },
  });
  if (!audited.ok) {
    warnings.push('ROLLBACK_AUDIT_NOT_RECORDED');
  }

  return {
    ok: true,
    status: 200,
    data: {
      ok: true,
      already_current: false,
      production: {
        deployment_id: target.deployment_id,
        previous_deployment_id: currentId,
        artifact_sha256: target.artifact_sha256,
        blueprint_version: target.blueprint_version,
        url: liveUrl,
        activated_at: activatedAt,
        recording_complete: warnings.length === 0,
        recording_warnings: warnings,
      },
    },
  };
}

function alreadyCurrent(
  target: ProductionHistoryEntry,
  currentId: string | null,
  at: string,
): CoreResult<RollbackView> {
  return {
    ok: true,
    status: 200,
    data: {
      ok: true,
      already_current: true,
      production: {
        deployment_id: target.deployment_id,
        previous_deployment_id: currentId,
        artifact_sha256: target.artifact_sha256,
        blueprint_version: target.blueprint_version,
        url: target.deployment_url,
        activated_at: at,
        recording_complete: true,
        recording_warnings: [],
      },
    },
  };
}

async function recordRollbackFailure(
  ctx: RollbackContext,
  tenantId: string,
  projectId: string,
  trail: Record<string, unknown>,
  code: string,
  message: string,
  startedAt: string,
  completedAt: string,
): Promise<void> {
  try {
    await ctx.admin.from('deployment_logs').insert({
      project_id: projectId,
      tenant_id: tenantId,
      event_type: 'deploy',
      status: 'failed',
      title: 'SiteOS Cloudflare production rollback fehlgeschlagen',
      message,
      details: { ...trail, rollback: true, error_code: code },
      triggered_by: 'user',
      triggered_by_user_id: ctx.userId,
      started_at: startedAt,
      completed_at: completedAt,
    });
  } catch {
    // Ursprünglichen Fehler erhalten.
  }
  try {
    await audit(ctx.admin, {
      tenant_id: tenantId,
      actor_user_id: ctx.userId,
      actor_email: null,
      action: 'siteos.publish.production.rollback.failed',
      target_type: 'website_project',
      target_id: projectId,
      payload: { ...trail, error_code: code },
    });
  } catch {
    // Ursprünglichen Fehler erhalten.
  }
}
