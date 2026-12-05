// Ablauf „Version wiederherstellen“ — reine Entscheidungslogik ohne Deno- und
// Supabase-Importe, damit vitest sie mit Fakes prüfen kann (Muster wie
// `resolve.ts`). Der Handler `handlers/restore.ts` verdrahtet nur die
// Abhängigkeiten.
//
// ## Was Wiederherstellen ist und was nicht
//
// Wiederherstellen legt eine **neue** Entwurfsversion n+1 mit dem Inhalt einer
// älteren Version k an. Die Kette bleibt append-only: Es wird nichts
// überschrieben, nichts gelöscht, `prev_hash` zeigt auf die bisher jüngste
// Version. Die Live-Veröffentlichung bleibt unberührt — das ist Rollback
// (`publish-rollback`, PR #2545), ein anderer Pfad mit eigener Freigabe.
//
// ## Warum der Inhalt nie aus dem Request kommt
//
// Der Browser nennt nur die Versionsnummer. Den Blueprint lädt der Server aus
// `siteos_blueprints`, und zwar nur innerhalb des Mandanten und der Site.
// Danach wird der Hash neu gebildet und mit dem gespeicherten verglichen —
// weicht er ab, ist die Zeile nicht mehr das, was der Prüfpfad behauptet, und
// es wird nichts wiederhergestellt (fail-closed).

export const SHA_PATTERN = /^[0-9a-f]{64}$/;
export const MAX_SLUG_LENGTH = 64;

export interface BlueprintRow<B> {
  id: string;
  version: number;
  blueprint: B;
  content_sha256: string;
  origin_source: 'ai-builder' | 'manual' | 'import';
  origin_model: string | null;
  project_id: string | null;
}

export interface RestoreInput {
  tenantId: string;
  slug: string;
  baseSha256: string;
  restoreVersion: number;
}

export interface PersistArgs<B, F, S> {
  blueprint: B;
  blueprintSha256: string;
  findings: F;
  scores: S;
  projectId: string | null;
  originSource: BlueprintRow<B>['origin_source'];
  originModel: string | null;
  auditPayload: Record<string, unknown>;
  /** Stand aus der Vorprüfung; die Persistenz schreibt nur, wenn er noch der jüngste ist. */
  expectedPrevSha256: string;
}

export type PersistOutcome =
  | { unchanged: true; version: number; contentSha256: string }
  | { unchanged: false; blueprintId: string; version: number; prevHash: string | null; provenanceLinked: boolean }
  | { error: string; conflict?: boolean };

export interface RestoreDeps<B extends { slug: string }, F, S> {
  /** Rolle des angemeldeten Nutzers im Mandanten, `null` ohne Mitgliedschaft. */
  memberRole(tenantId: string): Promise<string | null>;
  canEdit(role: string): boolean;
  /** Entitlement `siteos.builder`; `null` = erlaubt, sonst die Ablehnung. */
  entitlementDenied(tenantId: string): Promise<{ status: number; code: string; message: string } | null>;
  loadLatest(tenantId: string, slug: string): Promise<BlueprintRow<B> | null>;
  loadVersion(tenantId: string, slug: string, version: number): Promise<BlueprintRow<B> | null>;
  hash(blueprint: B): Promise<string>;
  analyze(blueprint: B): { findings: F; scores: S };
  persist(args: PersistArgs<B, F, S>): Promise<PersistOutcome>;
}

export type RestoreResult =
  | { ok: true; status: 200; body: Record<string, unknown> }
  | { ok: false; status: number; code: string; message: string };

export type RestoreFailure = Extract<RestoreResult, { ok: false }>;

const fail = (status: number, code: string, message: string): RestoreFailure => ({ ok: false, status, code, message });

/** Prüft die Form der Anfrage. Inhalt und Herkunft entscheidet `runRestore`. */
export function parseRestoreBody(body: unknown): RestoreInput | RestoreFailure {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return fail(400, 'BAD_REQUEST', 'body must be an object');
  }
  const b = body as Record<string, unknown>;
  const tenantId = typeof b.tenant_id === 'string' ? b.tenant_id.trim() : '';
  const slug = typeof b.slug === 'string' ? b.slug.trim() : '';
  const baseSha256 = typeof b.base_sha256 === 'string' ? b.base_sha256.trim() : '';
  const restoreVersion = b.restore_version;
  if (!tenantId) return fail(400, 'BAD_REQUEST', 'tenant_id required');
  if (!slug || slug.length > MAX_SLUG_LENGTH) return fail(400, 'BAD_REQUEST', 'slug required');
  if (!SHA_PATTERN.test(baseSha256)) return fail(400, 'BAD_REQUEST', 'base_sha256 must be a sha256 hex');
  if (typeof restoreVersion !== 'number' || !Number.isInteger(restoreVersion) || restoreVersion < 1) {
    return fail(400, 'BAD_REQUEST', 'restore_version must be a positive integer');
  }
  return { tenantId, slug, baseSha256, restoreVersion };
}

export async function runRestore<B extends { slug: string }, F, S>(
  deps: RestoreDeps<B, F, S>,
  input: RestoreInput,
): Promise<RestoreResult> {
  const { tenantId, slug, baseSha256, restoreVersion } = input;

  // ── Zugriff: Mitglied, Bearbeiter-Rolle, Entitlement (wie siteos/edit) ──
  const role = await deps.memberRole(tenantId);
  if (!role) return fail(403, 'FORBIDDEN', 'not a member of this tenant');
  if (!deps.canEdit(role)) return fail(403, 'FORBIDDEN', `role "${role}" may not edit a site`);
  const denied = await deps.entitlementDenied(tenantId);
  if (denied) return fail(denied.status, denied.code, denied.message);

  // ── Stand: nur auf der jüngsten Version aufsetzen ──────────────────────
  const latest = await deps.loadLatest(tenantId, slug);
  if (!latest) return fail(404, 'NOT_FOUND', 'no blueprint for this slug');
  if (latest.content_sha256 !== baseSha256) {
    return fail(409, 'STALE_BASE', `blueprint changed; current sha256 is ${latest.content_sha256}`);
  }
  if (restoreVersion >= latest.version) {
    return fail(409, 'NOT_A_PREVIOUS_VERSION', `version ${restoreVersion} is not older than the current version ${latest.version}`);
  }

  // ── Ziel laden und Integrität prüfen ───────────────────────────────────
  const target = await deps.loadVersion(tenantId, slug, restoreVersion);
  if (!target || target.version !== restoreVersion) return fail(404, 'VERSION_NOT_FOUND', `version ${restoreVersion} not found`);
  if (target.blueprint?.slug !== slug) return fail(409, 'INTEGRITY_MISMATCH', 'stored version belongs to another site');
  const recomputed = await deps.hash(target.blueprint);
  if (recomputed !== target.content_sha256) {
    return fail(409, 'INTEGRITY_MISMATCH', `stored hash of version ${restoreVersion} does not match its content`);
  }

  // ── Neue Version mit dem alten Inhalt ──────────────────────────────────
  // Befunde und Bewertung werden für die neue Version neu gebildet — die
  // Regeln können sich seit Version k geändert haben.
  const { findings, scores } = deps.analyze(target.blueprint);
  const persisted = await deps.persist({
    blueprint: target.blueprint,
    blueprintSha256: recomputed,
    findings,
    scores,
    projectId: latest.project_id,
    // Herkunft wie bei siteos/edit: die der Vorversion. Sonst könnte ein
    // Wiederherstellen die Einordnung im Publish Gate umschalten.
    originSource: latest.origin_source,
    originModel: latest.origin_model,
    expectedPrevSha256: latest.content_sha256,
    auditPayload: {
      base_sha256: baseSha256,
      restored_from_version: target.version,
      restored_from_id: target.id,
      restored_from_sha256: target.content_sha256,
      replaced_version: latest.version,
    },
  });
  if ('error' in persisted) {
    return persisted.conflict
      ? fail(409, 'STALE_BASE', 'blueprint changed while restoring; reload and try again')
      : fail(500, 'INTERNAL', persisted.error);
  }

  if (persisted.unchanged) {
    return {
      ok: true,
      status: 200,
      body: {
        ok: true,
        unchanged: true,
        slug,
        version: persisted.version,
        content_sha256: persisted.contentSha256,
        blueprint: target.blueprint,
        restored_from_version: target.version,
      },
    };
  }

  return {
    ok: true,
    status: 200,
    body: {
      ok: true,
      unchanged: false,
      blueprint_id: persisted.blueprintId,
      slug,
      version: persisted.version,
      content_sha256: recomputed,
      prev_hash: persisted.prevHash,
      blueprint: target.blueprint,
      findings,
      scores,
      restored_from_version: target.version,
      provenance_linked: persisted.provenanceLinked,
    },
  };
}
