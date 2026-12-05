// siteos/publish-rollback — Ablauf ohne Laufzeitbindung (M1 L6).
//
// Diese Datei enthält die gesamte Entscheidungslogik des Rollbacks, aber
// keinen Deno-, Supabase- oder Cloudflare-Import. Der Handler
// (`handlers/publish-rollback.ts`) verdrahtet die echten Abhängigkeiten;
// Vitest prüft denselben Ablauf mit Fakes. So gibt es genau einen
// Entscheidungsweg — und er ist getestet.
//
// Reihenfolge (fail-closed):
//   1. Eingabe: blueprint_id, from_deployment_id, confirm_rollback
//      (tenant_id optional, nur Konsistenzprüfung)
//   2. Bearer-Token → Nutzer (401)
//   3. Mandant serverseitig aus dem Blueprint ableiten (404); weicht ein
//      mitgeschicktes tenant_id ab → 403 TENANT_MISMATCH
//   4. Mitgliedschaft im abgeleiteten Mandanten (403), Rolle owner/admin (403)
//   5. Entitlement `siteos.publish` (403, Ausfall 500)
//   6. Projekt nur über Blueprint + Mandant (404/409), nie aus dem Body
//   7. Historie aus deployment_logs → Ziel bestimmen (409); per Rollback
//      verlassene Versionen sind kein Ziel
//   8. Idempotenz/Nachziehen: bereits ausgeführter Rollback → 200 ohne
//      zweiten Cloudflare-Aufruf; fehlt dabei ein Protokollteil, wird er
//      nachgezogen
//   9. Ziel bei Cloudflare als Production-Deployment verifizieren (409)
//  10. Optimistische Sperre: aktuelles Cloudflare-Production-Deployment
//      direkt vor dem Rollback abgleichen (409 PRODUCTION_CHANGED). Zeigt
//      Cloudflare schon auf das Ziel, wird nur der DB-Stand nachgezogen.
//  11. Prüfpfad-Eintrag `siteos.publish.rollback.start` — schlägt er fehl,
//      wird NICHT zurückgesetzt (500)
//  12. Cloudflare-Rollback; Erfolg → Zustand (Compare-and-Set auf die
//      gesehene Version), Deploy-Protokoll, Audit. Scheitert die
//      Protokollierung, ist die Wirkung trotzdem erfolgt: 500
//      ROLLBACK_APPLIED_RECORDING_FAILED, Audit `…rollback.failed`, Alarm-Log.
//
// Parallelität: Eine echte Sperre je Projekt (z. B. pg_advisory_xact_lock)
// bräuchte eine neue RPC/Migration und hielte ohnehin nicht über den
// Cloudflare-HTTP-Aufruf hinweg. Ohne Migration gilt deshalb: Abgleich
// `from_deployment_id` ↔ DB, Abgleich des Cloudflare-Production-Deployments
// unmittelbar vor dem Rollback und Compare-and-Set beim Speichern. Das
// verbleibende Fenster (Publish zwischen Abgleich und Rollback-Aufruf) ist
// dokumentiert; `publish-production` selbst prüft diese Sperre nicht.
//
// Fehlertexte von Cloudflare oder der Datenbank gehen nie an den Client —
// nur Codes. Details landen über `deps.alarm` bzw. den Handler im Server-Log.
//
// Bewusst NICHT enthalten: eine frische Publish-Gate-Bewertung der
// Zielversion. Das Ziel ist ein Deploy, der zu seinem Zeitpunkt Gate + GO
// bestanden hat (evaluation_id im Protokoll). Ob ein Rollback zusätzlich die
// heutige Richtlinienlage bestehen muss, ist eine offene Entscheidung —
// eine Notfall-Rücknahme, die an einer neuen Richtlinie scheitert, wäre
// genau dann blockiert, wenn sie gebraucht wird.

import {
  findCompletedRollback,
  findOriginalDeploy,
  parseProductionHistory,
  type ProductionHistoryEntry,
  selectRollbackTarget,
} from '../../../packages/siteos-core/src/publish/rollback.ts';

export const ROLLBACK_ROLES: ReadonlySet<string> = new Set(['owner', 'admin']);

export const RECORDING_FAILED = 'ROLLBACK_APPLIED_RECORDING_FAILED';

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
  /** Inhalt von configuration.siteos_last_production.rolled_back_from. */
  rolledBackFrom: string | null;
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
  /** Mandant des Blueprints aus der DB; null = Blueprint unbekannt. */
  resolveBlueprintTenant(blueprintId: string): Promise<string | null | FlowFailure>;
  membershipRole(tenantId: string, userId: string): Promise<string | null>;
  /** null = erlaubt; sonst die Ablehnung (403) bzw. der Ausfall (500). */
  publishEntitlement(tenantId: string): Promise<FlowFailure | null>;
  loadProject(tenantId: string, blueprintId: string): Promise<RollbackProject | FlowFailure>;
  loadProductionHistory(tenantId: string, projectId: string): Promise<unknown[] | FlowFailure>;
  getRemoteDeployment(projectName: string, deploymentId: string): Promise<RemoteDeployment | null | FlowFailure>;
  /** Deployment, das Cloudflare-Production gerade ausliefert; null = unbekannt. */
  getProductionDeploymentId(projectName: string): Promise<string | null | FlowFailure>;
  rollbackRemote(projectName: string, deploymentId: string): Promise<RemoteDeployment | FlowFailure>;
  /**
   * Compare-and-Set: schreibt nur, wenn die gespeicherte Live-Version noch
   * `expectedDeploymentId` ist. Liefert null bei Erfolg, sonst ein
   * Fehlerdetail nur für das Server-Log.
   */
  saveProductionState(tenantId: string, projectId: string, update: {
    deploymentUrl: string;
    configuration: Record<string, unknown>;
    expectedDeploymentId: string;
  }): Promise<string | null>;
  /** Liefert null bei Erfolg, sonst ein Fehlerdetail nur für das Server-Log. */
  insertDeploymentLog(row: Record<string, unknown>): Promise<string | null>;
  /** Liefert null bei Erfolg, sonst ein Fehlerdetail nur für das Server-Log. */
  audit(tenantId: string, actor: { userId: string; email: string | null }, entry: AuditEntry): Promise<string | null>;
  /** Alarm-Log (Server). Nie an den Client. */
  alarm(scope: string, detail: Record<string, unknown>): void;
  now(): string;
}

export interface FlowResult {
  status: number;
  body: Record<string, unknown>;
}

type Actor = { userId: string; email: string | null };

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const PRODUCTION_CHANGED_MESSAGE = 'Die genannte Version ist nicht mehr live; bitte den aktuellen Stand neu laden.';

export async function runRollback(
  body: Record<string, unknown>,
  deps: RollbackDeps,
): Promise<FlowResult> {
  const claimedTenantId = str(body.tenant_id);
  const blueprintId = str(body.blueprint_id);
  const fromDeploymentId = str(body.from_deployment_id);
  if (!blueprintId) return fail(400, 'BAD_REQUEST', 'blueprint_id required');
  if (!fromDeploymentId) return fail(400, 'BAD_REQUEST', 'from_deployment_id required');
  if (body.confirm_rollback !== true) {
    return fail(400, 'BAD_REQUEST', 'Rollback requires confirm_rollback=true');
  }

  const user = await deps.authenticate();
  if (!user) return fail(401, 'UNAUTHORIZED', 'invalid token');

  // Mandant nie aus dem Body: aus dem Blueprint ableiten.
  const resolved = await deps.resolveBlueprintTenant(blueprintId);
  if (isFailure(resolved)) return fail(resolved.status, resolved.code, resolved.message);
  if (!resolved) return fail(404, 'NOT_FOUND', 'blueprint not found');
  const tenantId = resolved;
  if (claimedTenantId && claimedTenantId !== tenantId) {
    return fail(403, 'TENANT_MISMATCH', 'blueprint does not belong to the given tenant');
  }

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
  const cfProject = project.cloudflareProjectName;
  const currentId = project.currentDeploymentId;

  const rows = await deps.loadProductionHistory(tenantId, project.id);
  if (isFailure(rows)) return fail(rows.status, rows.code, rows.message);
  const history = parseProductionHistory(rows);

  const ctx: Ctx = { deps, tenantId, user, blueprintId, project, cfProject, history };

  // Die genannte Version ist nicht mehr live: Wiederholung oder Konflikt.
  if (fromDeploymentId !== currentId) {
    const done = findCompletedRollback(history, fromDeploymentId, currentId);
    if (done) {
      return {
        status: 200,
        body: {
          ok: true,
          rollback: {
            idempotent_replay: true,
            reconciled: false,
            rolled_back_from: fromDeploymentId,
            deployment_id: done.deploymentId,
            artifact_sha256: done.artifactSha256,
            evaluation_id: done.evaluationId,
            rolled_back_at: done.recordedAt,
          },
        },
      };
    }
    // Zustand gespeichert, Protokollzeile fehlt (vorheriger Versuch mit
    // ROLLBACK_APPLIED_RECORDING_FAILED): nachziehen, Cloudflare nicht erneut.
    if (project.rolledBackFrom === fromDeploymentId) {
      const target = findOriginalDeploy(history, currentId);
      if (target) {
        const live = await deps.getProductionDeploymentId(cfProject);
        if (isFailure(live)) return cloudflareStateFailure(deps, live);
        if (live === currentId) {
          return await reconcile(ctx, {
            from: fromDeploymentId,
            target,
            deploymentUrl: null,
            writeState: false,
          });
        }
      }
    }
    return fail(409, 'PRODUCTION_CHANGED', PRODUCTION_CHANGED_MESSAGE);
  }

  const selected = selectRollbackTarget(history, currentId);
  if (!selected.ok) return fail(409, selected.code, selected.message);
  const { target } = selected;

  const remote = await deps.getRemoteDeployment(cfProject, target.deploymentId);
  if (isFailure(remote)) return fail(remote.status, remote.code, remote.message);
  if (!remote) {
    return fail(409, 'ROLLBACK_TARGET_MISSING', 'Die vorherige Version existiert bei Cloudflare nicht mehr.');
  }
  if (remote.environment !== 'production') {
    return fail(409, 'ROLLBACK_TARGET_INVALID', 'Die vorherige Version ist kein Production-Deployment.');
  }

  // Optimistische Sperre: Was liefert Cloudflare-Production gerade aus?
  const live = await deps.getProductionDeploymentId(cfProject);
  if (isFailure(live)) return cloudflareStateFailure(deps, live);
  if (live === target.deploymentId) {
    // Ein früherer Versuch hat Cloudflare bereits umgestellt, aber den
    // DB-Stand nicht geschrieben: nur nachziehen, kein zweiter Rollback.
    return await reconcile(ctx, {
      from: currentId,
      target,
      deploymentUrl: remote.url || null,
      writeState: true,
    });
  }
  if (live !== currentId) {
    deps.alarm('siteos_rollback_production_mismatch', {
      tenant_id: tenantId,
      project_id: project.id,
      recorded_deployment_id: currentId,
      cloudflare_deployment_id: live,
    });
    return fail(409, 'PRODUCTION_CHANGED', PRODUCTION_CHANGED_MESSAGE);
  }

  const startedAt = deps.now();
  const evidence = evidenceFor(ctx, currentId, target);

  // Nachweis vor Wirkung: ohne Prüfpfad-Eintrag kein Rollback.
  const startErr = await deps.audit(tenantId, user, {
    action: 'siteos.publish.rollback.start',
    targetId: project.id,
    payload: evidence,
  });
  if (startErr) {
    deps.alarm('siteos_rollback_audit_unavailable', { tenant_id: tenantId, project_id: project.id, detail: startErr });
    return fail(500, 'AUDIT_UNAVAILABLE', 'Rollback not started: audit trail could not be written');
  }

  const result = await deps.rollbackRemote(cfProject, target.deploymentId);
  if (isFailure(result)) {
    await deps.insertDeploymentLog({
      project_id: project.id,
      tenant_id: tenantId,
      event_type: 'deploy',
      status: 'failed',
      title: 'SiteOS Cloudflare Rollback fehlgeschlagen',
      message: result.code,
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
    return fail(result.status, result.code, 'Cloudflare production rollback failed');
  }
  if (result.environment !== 'production') {
    await deps.audit(tenantId, user, {
      action: 'siteos.publish.rollback.failed',
      targetId: project.id,
      payload: { ...evidence, error_code: 'PRODUCTION_NOT_CONFIRMED' },
    });
    return fail(502, 'PRODUCTION_NOT_CONFIRMED', 'Cloudflare did not confirm the rollback on production');
  }

  return await record(ctx, {
    from: currentId,
    target,
    deploymentUrl: remote.url || result.url,
    rollbackCloudflareDeploymentId: result.id,
    startedAt,
    writeState: true,
    writeLog: true,
    reconciled: false,
  });
}

interface Ctx {
  deps: RollbackDeps;
  tenantId: string;
  user: Actor;
  blueprintId: string;
  project: RollbackProject;
  cfProject: string;
  history: ProductionHistoryEntry[];
}

function evidenceFor(ctx: Ctx, from: string, target: ProductionHistoryEntry): Record<string, unknown> {
  return {
    blueprint_id: ctx.blueprintId,
    cloudflare_project_name: ctx.cfProject,
    rolled_back_from: from,
    target_deployment_id: target.deploymentId,
    target_artifact_sha256: target.artifactSha256,
    target_evaluation_id: target.evaluationId,
  };
}

function cloudflareStateFailure(deps: RollbackDeps, failure: FlowFailure): FlowResult {
  deps.alarm('siteos_rollback_cloudflare_state_unavailable', { code: failure.code });
  return fail(502, failure.code, 'Cloudflare production state could not be verified');
}

/**
 * Cloudflare zeigt bereits auf das Ziel, die Protokollierung fehlt ganz oder
 * teilweise: DB-Stand nachziehen, ohne die Rollback-API erneut aufzurufen.
 */
async function reconcile(ctx: Ctx, args: {
  from: string;
  target: ProductionHistoryEntry;
  deploymentUrl: string | null;
  writeState: boolean;
}): Promise<FlowResult> {
  const logged = findCompletedRollback(ctx.history, args.from, args.target.deploymentId) !== null;
  return await record(ctx, {
    from: args.from,
    target: args.target,
    deploymentUrl: args.deploymentUrl ?? '',
    rollbackCloudflareDeploymentId: null,
    startedAt: ctx.deps.now(),
    writeState: args.writeState,
    writeLog: !logged,
    reconciled: true,
  });
}

async function record(ctx: Ctx, args: {
  from: string;
  target: ProductionHistoryEntry;
  deploymentUrl: string;
  rollbackCloudflareDeploymentId: string | null;
  startedAt: string;
  writeState: boolean;
  writeLog: boolean;
  reconciled: boolean;
}): Promise<FlowResult> {
  const { deps, tenantId, user, project } = ctx;
  const { target } = args;
  const completedAt = deps.now();
  const evidence = evidenceFor(ctx, args.from, target);
  const failures: Array<{ part: string; detail: string }> = [];

  if (args.writeState) {
    const previous = project.configuration.siteos_last_production;
    const nextConfiguration = {
      ...project.configuration,
      siteos_last_production: {
        ...(isRecord(previous) ? previous : {}),
        deployment_id: target.deploymentId,
        artifact_sha256: target.artifactSha256,
        evaluation_id: target.evaluationId,
        deployed_at: completedAt,
        rolled_back_from: args.from,
        rollback_cloudflare_deployment_id: args.rollbackCloudflareDeploymentId,
      },
    };
    const stateErr = await deps.saveProductionState(tenantId, project.id, {
      deploymentUrl: args.deploymentUrl,
      configuration: nextConfiguration,
      expectedDeploymentId: args.from,
    });
    if (stateErr) failures.push({ part: 'state', detail: stateErr });
  }

  if (args.writeLog) {
    const logErr = await deps.insertDeploymentLog({
      project_id: project.id,
      tenant_id: tenantId,
      event_type: 'deploy',
      status: 'success',
      title: args.reconciled ? 'SiteOS Cloudflare Rollback (nachgezogen)' : 'SiteOS Cloudflare Rollback',
      message: args.deploymentUrl,
      details: {
        preview_only: false,
        rollback: true,
        reconciled: args.reconciled,
        cloudflare_deployment_id: target.deploymentId,
        rollback_cloudflare_deployment_id: args.rollbackCloudflareDeploymentId,
        artifact_sha256: target.artifactSha256,
        evaluation_id: target.evaluationId,
        rolled_back_from: args.from,
        started_at: args.startedAt,
      },
      triggered_by: 'user',
      triggered_by_user_id: user.userId,
      started_at: args.startedAt,
      completed_at: completedAt,
    });
    if (logErr) failures.push({ part: 'deployment_log', detail: logErr });
  }

  if (failures.length > 0) {
    // Wirkung erfolgt, Protokoll unvollständig: definierter Zustand statt 200.
    deps.alarm('siteos_rollback_recording_failed', {
      level: 'alert',
      tenant_id: tenantId,
      project_id: project.id,
      rolled_back_from: args.from,
      target_deployment_id: target.deploymentId,
      failures,
    });
    const auditErr = await deps.audit(tenantId, user, {
      action: 'siteos.publish.rollback.failed',
      targetId: project.id,
      payload: {
        ...evidence,
        error_code: RECORDING_FAILED,
        applied: true,
        failed_parts: failures.map((f) => f.part),
      },
    });
    if (auditErr) {
      deps.alarm('siteos_rollback_audit_unavailable', { tenant_id: tenantId, project_id: project.id, detail: auditErr });
    }
    return fail(
      500,
      RECORDING_FAILED,
      'Production wurde zurückgesetzt, die Protokollierung ist unvollständig. Erneut auslösen, um den Stand nachzuziehen.',
    );
  }

  const doneErr = await deps.audit(tenantId, user, {
    action: args.reconciled ? 'siteos.publish.rollback.reconciled' : 'siteos.publish.rollback.completed',
    targetId: project.id,
    payload: {
      ...evidence,
      production_url: args.deploymentUrl,
      rollback_cloudflare_deployment_id: args.rollbackCloudflareDeploymentId,
    },
  });
  if (doneErr) {
    deps.alarm('siteos_rollback_recording_failed', {
      level: 'alert',
      tenant_id: tenantId,
      project_id: project.id,
      failures: [{ part: 'audit_completed', detail: doneErr }],
    });
    return fail(
      500,
      RECORDING_FAILED,
      'Production wurde zurückgesetzt, der Prüfpfad-Abschluss fehlt. Erneut auslösen, um den Stand nachzuziehen.',
    );
  }

  return {
    status: 200,
    body: {
      ok: true,
      rollback: {
        idempotent_replay: args.reconciled,
        reconciled: args.reconciled,
        rolled_back_from: args.from,
        deployment_id: target.deploymentId,
        url: args.deploymentUrl,
        artifact_sha256: target.artifactSha256,
        evaluation_id: target.evaluationId,
        rolled_back_at: completedAt,
        recording_complete: true,
      },
    },
  };
}
