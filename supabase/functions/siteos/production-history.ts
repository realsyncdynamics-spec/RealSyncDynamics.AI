// SiteOS — Rollback-Punkte der Production-Veröffentlichung (P1-04).
//
// Bewusst KEINE neue Tabelle: Die Rollback-Punkte liegen in derselben
// Stelle, in der `publish-production` schon heute den Live-Stand führt —
// `website_projects.configuration`. Neben `siteos_last_production` (aktueller
// Stand, unverändert im Format) führt `siteos_production_history` die letzten
// `PRODUCTION_HISTORY_LIMIT` Production-Versionen, neueste Aktivierung zuerst.
//
// Schreiben ausschließlich serverseitig (service_role in der Edge Function
// `siteos`); der Browser liest die Liste über `siteos/publish-history`.
//
// Reine Funktionen ohne Deno-/jsr-Importe, damit vitest sie direkt prüft.

export const PRODUCTION_HISTORY_KEY = 'siteos_production_history';
export const PRODUCTION_HISTORY_LIMIT = 5;

export type ProductionTrigger = 'publish' | 'rollback';

export interface ProductionHistoryEntry {
  /** Cloudflare-Pages-Deployment-ID der Production-Version (Rollback-Ziel). */
  deployment_id: string;
  /** SiteOS-Artefakt-Hash (SHA-256 des ausgelieferten Bündels). */
  artifact_sha256: string;
  /** Publish-Gate-Bewertung, unter der diese Version freigegeben wurde. */
  evaluation_id: string | null;
  blueprint_id: string | null;
  blueprint_version: number | null;
  deployment_url: string | null;
  /** Ursprünglicher Zeitpunkt der Veröffentlichung dieser Version. */
  deployed_at: string;
  /** Letzte Aktivierung (Veröffentlichung oder Rückkehr zu dieser Version). */
  activated_at: string;
  /** Auslöser der letzten Aktivierung. */
  trigger: ProductionTrigger;
  /** Pseudonyme Nutzer-ID des Auslösers (keine E-Mail, kein Name). */
  actor_user_id: string | null;
}

const SHA256 = /^[0-9a-f]{64}$/;

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readEntry(value: unknown): ProductionHistoryEntry | null {
  if (!isRecord(value)) return null;
  const deploymentId = str(value.deployment_id);
  const artifact = str(value.artifact_sha256);
  const deployedAt = str(value.deployed_at);
  if (!deploymentId || !artifact || !SHA256.test(artifact) || !deployedAt) return null;
  const version = typeof value.blueprint_version === 'number' && Number.isInteger(value.blueprint_version)
    ? value.blueprint_version
    : null;
  return {
    deployment_id: deploymentId,
    artifact_sha256: artifact,
    evaluation_id: str(value.evaluation_id),
    blueprint_id: str(value.blueprint_id),
    blueprint_version: version,
    deployment_url: str(value.deployment_url),
    deployed_at: deployedAt,
    activated_at: str(value.activated_at) ?? deployedAt,
    trigger: value.trigger === 'rollback' ? 'rollback' : 'publish',
    actor_user_id: str(value.actor_user_id),
  };
}

/**
 * Liest die Historie aus `configuration`. Fehlt sie (Veröffentlichungen vor
 * P1-04), wird der vorhandene `siteos_last_production` als einziger Eintrag
 * übernommen — bestehende Daten werden wiederverwendet, nicht verworfen.
 */
export function readProductionHistory(
  configuration: Record<string, unknown> | null | undefined,
): ProductionHistoryEntry[] {
  const config = isRecord(configuration) ? configuration : {};
  const raw = config[PRODUCTION_HISTORY_KEY];
  const entries: ProductionHistoryEntry[] = [];
  const seen = new Set<string>();
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const entry = readEntry(item);
      if (entry && !seen.has(entry.deployment_id)) {
        seen.add(entry.deployment_id);
        entries.push(entry);
      }
    }
  }
  const current = readEntry(config.siteos_last_production);
  if (current && !seen.has(current.deployment_id)) {
    // Altbestand: aktueller Live-Stand ohne Historie.
    entries.unshift(current);
  }
  return entries.slice(0, PRODUCTION_HISTORY_LIMIT);
}

/** Deployment-ID des aktuellen Live-Stands laut `siteos_last_production`. */
export function currentProductionDeploymentId(
  configuration: Record<string, unknown> | null | undefined,
): string | null {
  const config = isRecord(configuration) ? configuration : {};
  const current = config.siteos_last_production;
  return isRecord(current) ? str(current.deployment_id) : null;
}

/**
 * Setzt `entry` als neueste Aktivierung an den Anfang; ein Eintrag mit
 * derselben Deployment-ID wird ersetzt (keine Dubletten), danach auf
 * `limit` gekürzt.
 */
export function recordProductionActivation(
  history: ProductionHistoryEntry[],
  entry: ProductionHistoryEntry,
  limit = PRODUCTION_HISTORY_LIMIT,
): ProductionHistoryEntry[] {
  const rest = history.filter((item) => item.deployment_id !== entry.deployment_id);
  return [entry, ...rest].slice(0, Math.max(1, limit));
}

/** Rollback-Ziel nur aus der Historie DIESES Projekts — nie frei wählbar. */
export function findRollbackTarget(
  history: ProductionHistoryEntry[],
  deploymentId: string,
): ProductionHistoryEntry | null {
  return history.find((item) => item.deployment_id === deploymentId) ?? null;
}
