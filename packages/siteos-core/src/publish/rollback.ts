// SiteOS Rollback — Auswahl der vorherigen veröffentlichten Version (M1 L6).
//
// Reine Funktionen ohne Importe: laufen in Deno (Edge Function `siteos`,
// Endpunkt `publish-rollback`) und in Vitest.
//
// ## Woher die Versionshistorie kommt (ohne Migration)
//
// Jeder erfolgreiche Production-Deploy schreibt bereits eine Zeile in
// `deployment_logs` (`event_type = 'deploy'`, `status = 'success'`,
// `details.preview_only = false`, `details.cloudflare_deployment_id`,
// `details.artifact_sha256`, `details.evaluation_id`). Cloudflare Pages hält
// die zugehörigen Deployments vor und kann die Production-Umgebung per
// Rollback-API wieder auf eines davon zeigen lassen. Damit liegt die
// Historie vor; eine eigene Versionstabelle ist für M1 nicht nötig.
//
// Ein Rollback schreibt eine weitere `deploy`-Zeile mit
// `details.rollback = true` und `details.rolled_back_from`. Diese Zeilen
// sind **keine** neuen Versionen: Ziel eines Rollbacks ist immer ein
// ursprünglicher, per Publish-Gate + GO freigegebener Production-Deploy.
//
// ## Was „vorherige Version" heißt
//
// Die ursprünglichen Deploys werden nach Zeitpunkt sortiert. Ziel ist der
// jüngste Deploy **vor** der aktuell live geschalteten Version, der nie per
// Rollback verlassen wurde. Nach einem Rollback von C auf B führt ein
// weiterer Rollback also auf A — nicht zurück auf C. Und nach C→B und einem
// neuen Publish D führt der Rollback von D auf B, nicht auf das zuvor
// zurückgenommene C (DEPUTY-Befund 5). Wiederherstellen von C geht nur über
// einen neuen Publish. Die Ausschlussliste stammt aus den Rollback-Zeilen
// (`details.rolled_back_from`) — ohne Migration.
//
// ## Idempotenz
//
// Der Aufrufer nennt die Version, die er als live gesehen hat
// (`from_deployment_id`). Ist sie bereits durch einen protokollierten
// Rollback ersetzt und die aktuelle Version genau dessen Ziel, ist die
// Wiederholung ein No-op (`findCompletedRollback`). Ein doppelter Klick
// rollt deshalb nie zwei Versionen zurück.

export interface ProductionHistoryEntry {
  /** Cloudflare-Pages-Deployment, auf das Production zeigt bzw. zeigte. */
  deploymentId: string;
  artifactSha256: string | null;
  evaluationId: string | null;
  /** ISO-Zeitpunkt des Protokolleintrags. */
  recordedAt: string;
  kind: 'deploy' | 'rollback';
  /** Nur bei `kind = 'rollback'`: die Version, die ersetzt wurde. */
  rolledBackFrom: string | null;
}

export type RollbackTargetError =
  | 'NO_PRODUCTION'
  | 'CURRENT_NOT_IN_HISTORY'
  | 'NO_PREVIOUS_VERSION';

export type RollbackTargetResult =
  | { ok: true; current: ProductionHistoryEntry; target: ProductionHistoryEntry }
  | { ok: false; code: RollbackTargetError; message: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/**
 * Liest Zeilen aus `deployment_logs` in Historieneinträge.
 *
 * Fail-closed: Nur erfolgreiche Production-Einträge mit Cloudflare-
 * Deployment-ID und gültigem Zeitpunkt zählen. Preview-Einträge,
 * fehlgeschlagene Deploys und unvollständige Zeilen fallen heraus — eine
 * Version, deren Herkunft nicht belegt ist, ist kein Rollback-Ziel.
 */
export function parseProductionHistory(rows: readonly unknown[]): ProductionHistoryEntry[] {
  const out: ProductionHistoryEntry[] = [];
  for (const row of rows) {
    if (!isRecord(row)) continue;
    if (row.event_type !== 'deploy' || row.status !== 'success') continue;
    const details = isRecord(row.details) ? row.details : null;
    if (!details || details.preview_only !== false) continue;
    const deploymentId = str(details.cloudflare_deployment_id);
    const recordedAt = str(row.completed_at) ?? str(row.created_at);
    if (!deploymentId || !recordedAt || Number.isNaN(Date.parse(recordedAt))) continue;
    const rollback = details.rollback === true;
    const rolledBackFrom = rollback ? str(details.rolled_back_from) : null;
    if (rollback && !rolledBackFrom) continue;
    const sha = str(details.artifact_sha256);
    out.push({
      deploymentId,
      artifactSha256: sha && /^[0-9a-f]{64}$/.test(sha) ? sha : null,
      evaluationId: str(details.evaluation_id),
      recordedAt,
      kind: rollback ? 'rollback' : 'deploy',
      rolledBackFrom,
    });
  }
  return out;
}

function byTimeAsc(a: ProductionHistoryEntry, b: ProductionHistoryEntry): number {
  return Date.parse(a.recordedAt) - Date.parse(b.recordedAt);
}

/** Ursprüngliche Deploys, je Deployment-ID der früheste Eintrag, aufsteigend. */
function originalDeploys(history: readonly ProductionHistoryEntry[]): ProductionHistoryEntry[] {
  const first = new Map<string, ProductionHistoryEntry>();
  for (const entry of [...history].filter((e) => e.kind === 'deploy').sort(byTimeAsc)) {
    if (!first.has(entry.deploymentId)) first.set(entry.deploymentId, entry);
  }
  return [...first.values()].sort(byTimeAsc);
}

/**
 * Bestimmt das Rollback-Ziel für die aktuell live geschaltete Version.
 */
export function selectRollbackTarget(
  history: readonly ProductionHistoryEntry[],
  currentDeploymentId: string | null,
): RollbackTargetResult {
  if (!currentDeploymentId) {
    return { ok: false, code: 'NO_PRODUCTION', message: 'Für dieses Projekt ist keine Production-Version erfasst.' };
  }
  const deploys = originalDeploys(history);
  const index = deploys.findIndex((d) => d.deploymentId === currentDeploymentId);
  if (index < 0) {
    return {
      ok: false,
      code: 'CURRENT_NOT_IN_HISTORY',
      message: 'Die aktuelle Production-Version ist im Deploy-Protokoll nicht belegt; kein Rollback ohne Herkunftsnachweis.',
    };
  }
  const withdrawn = withdrawnDeployments(history);
  for (let i = index - 1; i >= 0; i -= 1) {
    if (!withdrawn.has(deploys[i].deploymentId)) {
      return { ok: true, current: deploys[index], target: deploys[i] };
    }
  }
  return {
    ok: false,
    code: 'NO_PREVIOUS_VERSION',
    message: 'Es gibt keine vorherige veröffentlichte Version, auf die zurückgesetzt werden kann.',
  };
}

/**
 * Versionen, die per protokolliertem Rollback verlassen wurden. Sie sind
 * kein Rollback-Ziel mehr — sie wurden bewusst zurückgenommen.
 */
export function withdrawnDeployments(history: readonly ProductionHistoryEntry[]): Set<string> {
  const out = new Set<string>();
  for (const entry of history) {
    if (entry.kind === 'rollback' && entry.rolledBackFrom) out.add(entry.rolledBackFrom);
  }
  return out;
}

/** Ursprünglicher Deploy-Eintrag einer Deployment-ID (Herkunftsnachweis). */
export function findOriginalDeploy(
  history: readonly ProductionHistoryEntry[],
  deploymentId: string,
): ProductionHistoryEntry | null {
  return originalDeploys(history).find((d) => d.deploymentId === deploymentId) ?? null;
}

/**
 * Findet einen bereits ausgeführten Rollback weg von `fromDeploymentId`,
 * dessen Ziel die aktuell live geschaltete Version ist (Idempotenz).
 */
export function findCompletedRollback(
  history: readonly ProductionHistoryEntry[],
  fromDeploymentId: string,
  currentDeploymentId: string | null,
): ProductionHistoryEntry | null {
  if (!currentDeploymentId) return null;
  const matches = history
    .filter((e) => e.kind === 'rollback'
      && e.rolledBackFrom === fromDeploymentId
      && e.deploymentId === currentDeploymentId)
    .sort(byTimeAsc);
  return matches.length > 0 ? matches[matches.length - 1] : null;
}
