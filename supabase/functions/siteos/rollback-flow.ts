// siteos/publish-rollback — Ablauf ohne Laufzeitbindung (M1 L6).
//
// Diese Datei enthält die gesamte Entscheidungslogik des Rollbacks, aber
// keinen Deno-, Supabase- oder Cloudflare-Import. Der Handler
// (`handlers/publish-rollback.ts`) verdrahtet die echten Abhängigkeiten;
// Vitest prüft denselben Ablauf mit Fakes. So gibt es genau einen
// Entscheidungsweg — und er ist getestet.
//
// Reihenfolge (fail-closed, gleiche Schranken wie publish-production):
//   1. Eingabe: tenant_id, blueprint_id, from_deployment_id, confirm_rollback
//   2. Bearer-Token → Nutzer (401)
//   3. Mitgliedschaft im Mandanten (403), Rolle owner/admin (403)
//   4. Entitlement `siteos.publish` (403, Ausfall 500)
//   5. Projekt nur über Blueprint + Mandant (404/409), nie aus dem Body
//   6. Historie aus deployment_logs → Ziel bestimmen (409)
//   7. Idempotenz: bereits ausgeführter Rollback → 200, kein zweiter Aufruf
//   8. Ziel bei Cloudflare als Production-Deployment verifizieren (409)
//   9. Prüfpfad-Eintrag `siteos.publish.rollback.start` — schlägt er fehl,
//      wird NICHT zurückgesetzt (500)
//  10. Cloudflare-Rollback; Erfolg → Zustand, Deploy-Protokoll, Audit
//
// Bewusst NICHT enthalten: eine frische Publish-Gate-Bewertung der
// Zielversion. Das Ziel ist ein Deploy, der zu seinem Zeitpunkt Gate + GO
// bestanden hat (evaluation_id im Protokoll). Ob ein Rollback zusätzlich die
// heutige Richtlinienlage bestehen muss, ist eine offene Entscheidung —
// eine Notfall-Rücknahme, die an einer neuen Richtlinie scheitert, wäre
// genau dann blockiert, wenn sie gebraucht wird.

import {
  findCompletedRollback,
  parseProductionHistory,
  selectRollbackTarget,
} from '../../../packages/siteos-core/src/publish/rollback.ts';

export const ROLLBACK_ROLES: ReadonlySet<string> = new Set(['owner', 'admin']);

export interface FlowFailure {
  status: number;
  code: string;
  message: string;
}

export interface RollbackProject {
  id: string;
  cloudflareProjectName: string | null;
  /** Inhalt von configuration.siteos_last_production.deployment_id. */
  currentDeploymentId: string | null;
  configuration: Record<string, unknown>;
}

export interface RemoteDeployment {
  id: string;
  url: string;
  environment: string | null;
}

export interface AuditEntry {
  action: string;
  targetId: string;
  payload: Record<string, unknown>;
}

export interface RollbackDeps {
  authenticate(): Promise<{ userId: string; email: string | null } | null>;
  membershipRole(tenantId: string, userId: string): Promise<string | null>;
  /** null = erlaubt; sonst die Ablehnung (403) bzw. der Ausfall (500). */
  publishEntitlement(tenantId: string): Promise<FlowFailure | null>;
  loadProject(tenantId: string, blueprintId: string): Promise<RollbackProject | FlowFailure>;
  loadProductionHistory(tenantId: string, projectId: string): Promise<unknown[] | FlowFailure>;
  getRemoteDeployment(projectName: string, deploymentId: string): Promise<RemoteDeployment | null | FlowFailure>;
  rollbackRemote(projectName: string, deploymentId: string): Promise<RemoteDeployment | FlowFailure>;
  saveProductionState(tenantId: string, projectId: string, update: {
    deploymentUrl: string;
    configuration: Record<string, unknown>;
  }): Promise<string | null>;
  insertDeploymentLog(row: Record<string, unknown>): Promise<string | null>;
  /** Liefert null bei Erfolg, sonst die Fehlermeldung. */
  audit(tenantId: string, actor: { userId: string; email: string | null }, entry: AuditEntry): Promise<string | null>;
  now(): string;
}

export interface FlowResult {
  status: number;
  body: Record<string, unknown>;
}

function fail(status: number, code: string, message: string): FlowResult {
  return { status, body: { ok: false, error: { code, message } } };
}

function isFailure(value: unknown): value is FlowFailure {
  return typeof value === 'object' && value !== null
    && typeof (value as FlowFailure).status === 'number'
    && typeof (value as FlowFailure).code === 'string';
}

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export async function runRollback(
  body: Record<string, unknown>,
  deps: RollbackDeps,
): Promise<FlowResult> {
  const tenantId = str(body.tenant_id);
  const blueprintId = str(body.blueprint_id);
  const fromDeploymentId = str(body.from_deployment_id);
  if (!tenantId) return fail(400, 'BAD_REQUEST', 'tenant_id required');
  if (!blueprintId) return fail(400, 'BAD_REQUEST', 'blueprint_id required');
  if (!fromDeploymentId) return fail(400, 'BAD_REQUEST', 'from_deployment_id required');
  if (body.confirm_rollback !== true) {
    return fail(400, 'BAD_REQUEST', 'Rollback requires confirm_rollback=true');
  }

  const user = await deps.authenticate();
  if (!user) return fail(401, 'UNAUTHORIZED', 'invalid token');

  const role = await deps.membershipRole(tenantId, user.userId);
  if (!role) return fail(403, 'FORBIDDEN', 'not a member of this tenant');
  if (!ROLLBACK_ROLES.has(role)) {
    return fail(403, 'FORBIDDEN', `role "${role}" may not roll back SiteOS production`);
  }

  const denied = await deps.publishEntitlement(tenantId);
  if (denied) return fail(denied.status, denied.code, denied.message);

  const project = await deps.loadProject(tenantId, blueprintId);
  if (isFailure(project)) return fail(project.status, project.code, project.message);
  if (!project.cloudflareProjectName || !project.currentDeploymentId) {
    return fail(409, 'NO_PRODUCTION', 'Für dieses Projekt ist keine Production-Version erfasst.');
  }

  const rows = await deps.loadProductionHistory(tenantId, project.id);
  if (isFailure(rows)) return fail(rows.status, rows.code, rows.message);
  const history = parseProductionHistory(rows);

  // Idempotenz: Die genannte Version ist nicht mehr live.
  if (fromDeploymentId !== project.currentDeploymentId) {
    const done = findCompletedRollback(history, fromDeploymentId, project.currentDeploymentId);
    if (done) {
      return {
        status: 200,
        body: {
          ok: true,
          rollback: {
            idempotent_replay: true,
            rolled_back_from: fromDeploymentId,
            deployment_id: done.deploymentId,
            artifact_sha256: done.artifactSha256,
            evaluation_id: done.evaluationId,
            rolled_back_at: done.recordedAt,
          },
        },
      };
    }
    return fail(
      409,
      'PRODUCTION_CHANGED',
      'Die genannte Version ist nicht mehr live; bitte den aktuellen Stand neu laden.',
    );
  }

  const selected = selectRollbackTarget(history, project.currentDeploymentId);
  if (!selected.ok) return fail(409, selected.code, selected.message);
  const { target } = selected;

  const remote = await deps.getRemoteDeployment(project.cloudflareProjectName, target.deploymentId);
  if (isFailure(remote)) return fail(remote.status, remote.code, remote.message);
  if (!remote) {
    return fail(409, 'ROLLBACK_TARGET_MISSING', 'Die vorherige Version existiert bei Cloudflare nicht mehr.');
  }
  if (remote.environment !== 'production') {
    return fail(409, 'ROLLBACK_TARGET_INVALID', 'Die vorherige Version ist kein Production-Deployment.');
  }

  const startedAt = deps.now();
  const evidence = {
    blueprint_id: blueprintId,
    cloudflare_project_name: project.cloudflareProjectName,
    rolled_back_from: project.currentDeploymentId,
    target_deployment_id: target.deploymentId,
    target_artifact_sha256: target.artifactSha256,
    target_evaluation_id: target.evaluationId,
  };

  // Nachweis vor Wirkung: ohne Prüfpfad-Eintrag kein Rollback.
  const startErr = await deps.audit(tenantId, user, {
    action: 'siteos.publish.rollback.start',
    targetId: project.id,
    payload: evidence,
  });
  if (startErr) {
    return fail(500, 'AUDIT_UNAVAILABLE', 'Rollback not started: audit trail could not be written');
  }

  const result = await deps.rollbackRemote(project.cloudflareProjectName, target.deploymentId);
  if (isFailure(result)) {
    await deps.insertDeploymentLog({
      project_id: project.id,
      tenant_id: tenantId,
      event_type: 'deploy',
      status: 'failed',
      title: 'SiteOS Cloudflare Rollback fehlgeschlagen',
      message: result.message,
      details: { preview_only: false, rollback: true, error_code: result.code, ...evidence },
      triggered_by: 'user',
      triggered_by_user_id: user.userId,
      started_at: startedAt,
      completed_at: deps.now(),
    });
    await deps.audit(tenantId, user, {
      action: 'siteos.publish.rollback.failed',
      targetId: project.id,
      payload: { ...evidence, error_code: result.code },
    });
    return fail(result.status, result.code, result.message);
  }
  if (result.environment !== 'production') {
    await deps.audit(tenantId, user, {
      action: 'siteos.publish.rollback.failed',
      targetId: project.id,
      payload: { ...evidence, error_code: 'PRODUCTION_NOT_CONFIRMED' },
    });
    return fail(502, 'PRODUCTION_NOT_CONFIRMED', 'Cloudflare did not confirm the rollback on production');
  }

  const completedAt = deps.now();
  const deploymentUrl = remote.url || result.url;
  const warnings: string[] = [];

  const previous = project.configuration.siteos_last_production;
  const nextConfiguration = {
    ...project.configuration,
    siteos_last_production: {
      ...(typeof previous === 'object' && previous !== null && !Array.isArray(previous) ? previous : {}),
      deployment_id: target.deploymentId,
      artifact_sha256: target.artifactSha256,
      evaluation_id: target.evaluationId,
      deployed_at: completedAt,
      rolled_back_from: project.currentDeploymentId,
      rollback_cloudflare_deployment_id: result.id,
    },
  };

  const stateErr = await deps.saveProductionState(tenantId, project.id, {
    deploymentUrl,
    configuration: nextConfiguration,
  });
  if (stateErr) warnings.push(`ROLLBACK_STATE_NOT_RECORDED: ${stateErr}`);

  const logErr = await deps.insertDeploymentLog({
    project_id: project.id,
    tenant_id: tenantId,
    event_type: 'deploy',
    status: 'success',
    title: 'SiteOS Cloudflare Rollback',
    message: deploymentUrl,
    details: {
      preview_only: false,
      rollback: true,
      cloudflare_deployment_id: target.deploymentId,
      rollback_cloudflare_deployment_id: result.id,
      artifact_sha256: target.artifactSha256,
      evaluation_id: target.evaluationId,
      rolled_back_from: project.currentDeploymentId,
      started_at: startedAt,
    },
    triggered_by: 'user',
    triggered_by_user_id: user.userId,
    started_at: startedAt,
    completed_at: completedAt,
  });
  if (logErr) warnings.push(`ROLLBACK_LOG_NOT_RECORDED: ${logErr}`);

  const doneErr = await deps.audit(tenantId, user, {
    action: 'siteos.publish.rollback.completed',
    targetId: project.id,
    payload: { ...evidence, production_url: deploymentUrl, rollback_cloudflare_deployment_id: result.id },
  });
  if (doneErr) warnings.push(`ROLLBACK_AUDIT_NOT_RECORDED: ${doneErr}`);

  return {
    status: 200,
    body: {
      ok: true,
      rollback: {
        idempotent_replay: false,
        rolled_back_from: project.currentDeploymentId,
        deployment_id: target.deploymentId,
        url: deploymentUrl,
        artifact_sha256: target.artifactSha256,
        evaluation_id: target.evaluationId,
        rolled_back_at: completedAt,
        recording_complete: warnings.length === 0,
        recording_warnings: warnings,
      },
    },
  };
}
