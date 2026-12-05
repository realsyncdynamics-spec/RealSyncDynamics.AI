/**
 * „Version wiederherstellen“ (siteos/restore) — Entscheidungslogik mit Fakes.
 *
 * Geprüft wird, dass Wiederherstellen nur eine neue Version n+1 mit dem Inhalt
 * der Version k anlegt (append-only), den Inhalt nie aus dem Request nimmt und
 * bei Zugriffs-, Stand- oder Integritätsfehlern nichts schreibt (fail-closed).
 */
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  parseRestoreBody,
  runRestore,
  type BlueprintRow,
  type PersistArgs,
  type RestoreDeps,
  type RestoreInput,
} from '../../supabase/functions/siteos/restore-flow';

interface Bp { slug: string; body: string }
type Row = BlueprintRow<Bp>;

const TENANT = 'tenant-a';
const OTHER_TENANT = 'tenant-b';
const SLUG = 'bad-und-raum';
const hashOf = (bp: Bp) => createHash('sha256').update(JSON.stringify(bp)).digest('hex');

function row(version: number, body: string, extra: Partial<Row> = {}): Row {
  const blueprint = { slug: SLUG, body };
  return {
    id: `id-v${version}`,
    version,
    blueprint,
    content_sha256: hashOf(blueprint),
    origin_source: version === 1 ? 'ai-builder' : 'manual',
    origin_model: version === 1 ? 'model-x' : null,
    project_id: 'project-1',
    ...extra,
  };
}

function setup(opts: {
  rows?: Row[];
  role?: string | null;
  entitlement?: { status: number; code: string; message: string } | null;
  tenantRows?: Record<string, Row[]>;
} = {}) {
  const rows = opts.rows ?? [row(1, 'erste'), row(2, 'zweite'), row(3, 'dritte')];
  const byTenant: Record<string, Row[]> = opts.tenantRows ?? { [TENANT]: rows };
  const persist = vi.fn(async (args: PersistArgs<Bp, string[], number>) => {
    const list = byTenant[TENANT] ?? [];
    const latest = list[list.length - 1];
    // Wie persistBlueprintVersion: nur schreiben, wenn der Stand noch der jüngste ist.
    if ((latest?.content_sha256 ?? null) !== args.expectedPrevSha256) {
      return { error: 'blueprint changed concurrently', conflict: true };
    }
    if (latest && latest.content_sha256 === args.blueprintSha256) {
      return { unchanged: true as const, version: latest.version, contentSha256: args.blueprintSha256 };
    }
    return {
      unchanged: false as const,
      blueprintId: `id-v${(latest?.version ?? 0) + 1}`,
      version: (latest?.version ?? 0) + 1,
      prevHash: latest?.content_sha256 ?? null,
      provenanceLinked: true,
    };
  });
  const deps: RestoreDeps<Bp, string[], number> = {
    memberRole: async (tenantId) => (tenantId === TENANT ? (opts.role === undefined ? 'editor' : opts.role) : null),
    canEdit: (role) => ['owner', 'admin', 'editor'].includes(role),
    entitlementDenied: async () => opts.entitlement ?? null,
    // Wie die DB-Abfrage: nach Mandant und Site gefiltert (Site über die Zeile, nicht über den Blueprint).
    loadLatest: vi.fn(async (tenantId: string, slug: string) => {
      const list = (byTenant[tenantId] ?? []).filter(() => slug === SLUG);
      return list[list.length - 1] ?? null;
    }),
    loadVersion: vi.fn(async (tenantId: string, slug: string, version: number) =>
      slug === SLUG ? (byTenant[tenantId] ?? []).find((r) => r.version === version) ?? null : null),
    hash: async (bp) => hashOf(bp),
    analyze: (bp) => ({ findings: [`finding:${bp.body}`], scores: 42 }),
    persist,
  };
  const latest = rows[rows.length - 1];
  const input: RestoreInput = { tenantId: TENANT, slug: SLUG, baseSha256: latest.content_sha256, restoreVersion: 1 };
  return { deps, persist, input, rows };
}

describe('siteos/restore — Anfrageform', () => {
  it('nimmt nur Versionsnummer, Mandant, Site und Stand an', () => {
    const sha = 'a'.repeat(64);
    expect(parseRestoreBody({ tenant_id: 't', slug: 's', base_sha256: sha, restore_version: 2 })).toEqual({
      tenantId: 't', slug: 's', baseSha256: sha, restoreVersion: 2,
    });
  });

  it.each([
    [null],
    [[]],
    [{ slug: 's', base_sha256: 'a'.repeat(64), restore_version: 1 }],
    [{ tenant_id: 't', base_sha256: 'a'.repeat(64), restore_version: 1 }],
    [{ tenant_id: 't', slug: 's', base_sha256: 'kein-hash', restore_version: 1 }],
    [{ tenant_id: 't', slug: 's', base_sha256: 'a'.repeat(64), restore_version: 0 }],
    [{ tenant_id: 't', slug: 's', base_sha256: 'a'.repeat(64), restore_version: 1.5 }],
    [{ tenant_id: 't', slug: 's', base_sha256: 'a'.repeat(64), restore_version: '1' }],
    [{ tenant_id: 't', slug: 's'.repeat(65), base_sha256: 'a'.repeat(64), restore_version: 1 }],
  ])('lehnt ungültige Anfragen mit 400 ab: %j', (body) => {
    const parsed = parseRestoreBody(body);
    expect('ok' in parsed && parsed.status).toBe(400);
  });

  it('ignoriert einen mitgeschickten Blueprint vollständig', () => {
    const parsed = parseRestoreBody({
      tenant_id: 't', slug: 's', base_sha256: 'a'.repeat(64), restore_version: 1,
      blueprint: { slug: 's', body: 'eingeschleust' },
    });
    expect(parsed).not.toHaveProperty('blueprint');
  });
});

describe('siteos/restore — Ablauf', () => {
  it('legt Version n+1 mit dem Inhalt von Version k an, Vorgänger-Hash = bisher jüngste Version', async () => {
    const { deps, persist, input, rows } = setup();
    const result = await runRestore(deps, input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.body.version).toBe(4);
    expect(result.body.prev_hash).toBe(rows[2].content_sha256);
    expect(result.body.content_sha256).toBe(rows[0].content_sha256);
    expect(result.body.blueprint).toEqual(rows[0].blueprint);
    expect(result.body.restored_from_version).toBe(1);

    expect(persist).toHaveBeenCalledTimes(1);
    const args = persist.mock.calls[0][0];
    expect(args.blueprint).toBe(rows[0].blueprint);
    // Befunde werden für die neue Version neu gebildet.
    expect(args.findings).toEqual(['finding:erste']);
    // Herkunft wie bei siteos/edit: die der Vorversion; Projekt = aktueller Stand.
    expect(args.originSource).toBe('manual');
    expect(args.originModel).toBeNull();
    expect(args.projectId).toBe('project-1');
    expect(args.expectedPrevSha256).toBe(rows[2].content_sha256);
    expect(args.auditPayload).toMatchObject({
      restored_from_version: 1,
      restored_from_id: 'id-v1',
      restored_from_sha256: rows[0].content_sha256,
      replaced_version: 3,
      base_sha256: rows[2].content_sha256,
    });
  });

  it('meldet „unverändert“, wenn Version k inhaltlich der aktuellen entspricht', async () => {
    const rows = [row(1, 'gleich'), row(2, 'anders'), row(3, 'gleich')];
    const { deps, input } = setup({ rows });
    const result = await runRestore(deps, { ...input, baseSha256: rows[2].content_sha256 });
    expect(result.ok && result.body.unchanged).toBe(true);
  });

  it('verweigert ohne Mitgliedschaft (fremder Mandant) und schreibt nichts', async () => {
    const { deps, persist, input } = setup();
    const result = await runRestore(deps, { ...input, tenantId: OTHER_TENANT });
    expect(result).toMatchObject({ ok: false, status: 403, code: 'FORBIDDEN' });
    expect(persist).not.toHaveBeenCalled();
  });

  it('verweigert Rollen ohne Bearbeitungsrecht', async () => {
    const { deps, persist, input } = setup({ role: 'viewer_auditor' });
    expect(await runRestore(deps, input)).toMatchObject({ ok: false, status: 403 });
    expect(persist).not.toHaveBeenCalled();
  });

  it('reicht eine fehlende Berechtigung im Tarif durch', async () => {
    const { deps, persist, input } = setup({ entitlement: { status: 403, code: 'FEATURE_NOT_ENTITLED', message: 'siteos.builder' } });
    expect(await runRestore(deps, input)).toMatchObject({ ok: false, status: 403, code: 'FEATURE_NOT_ENTITLED' });
    expect(persist).not.toHaveBeenCalled();
  });

  it('antwortet 409 STALE_BASE, wenn der Nutzer nicht auf der jüngsten Version steht', async () => {
    const { deps, persist, input, rows } = setup();
    const result = await runRestore(deps, { ...input, baseSha256: rows[1].content_sha256 });
    expect(result).toMatchObject({ ok: false, status: 409, code: 'STALE_BASE' });
    expect(persist).not.toHaveBeenCalled();
  });

  it.each([3, 4, 99])('lehnt Version %i ab (nicht älter als die aktuelle)', async (version) => {
    const { deps, persist, input } = setup();
    expect(await runRestore(deps, { ...input, restoreVersion: version })).toMatchObject({
      ok: false, status: 409, code: 'NOT_A_PREVIOUS_VERSION',
    });
    expect(persist).not.toHaveBeenCalled();
  });

  it('antwortet 404 für eine fehlende ältere Version', async () => {
    const rows = [row(1, 'a'), row(3, 'c')];
    const { deps, persist, input } = setup({ rows });
    expect(await runRestore(deps, { ...input, baseSha256: rows[1].content_sha256, restoreVersion: 2 })).toMatchObject({
      ok: false, status: 404, code: 'VERSION_NOT_FOUND',
    });
    expect(persist).not.toHaveBeenCalled();
  });

  it('stellt nichts wieder her, wenn der gespeicherte Hash nicht zum Inhalt passt (fail-closed)', async () => {
    const tampered = row(1, 'erste', { content_sha256: 'f'.repeat(64) });
    const rows = [tampered, row(2, 'zweite')];
    const { deps, persist, input } = setup({ rows });
    expect(await runRestore(deps, { ...input, baseSha256: rows[1].content_sha256 })).toMatchObject({
      ok: false, status: 409, code: 'INTEGRITY_MISMATCH',
    });
    expect(persist).not.toHaveBeenCalled();
  });

  it('stellt nichts wieder her, wenn die gespeicherte Version zu einer anderen Site gehört', async () => {
    const foreign: Row = { ...row(1, 'x'), blueprint: { slug: 'andere-site', body: 'x' } };
    foreign.content_sha256 = hashOf(foreign.blueprint);
    const rows = [foreign, row(2, 'zweite')];
    const { deps, persist, input } = setup({ rows });
    expect(await runRestore(deps, { ...input, baseSha256: rows[1].content_sha256 })).toMatchObject({
      ok: false, status: 409, code: 'INTEGRITY_MISMATCH',
    });
    expect(persist).not.toHaveBeenCalled();
  });

  it('überschreibt keine parallel gespeicherte Version (Lost Update → 409)', async () => {
    const { deps, input, rows } = setup();
    // Zwischen Vorprüfung und Schreiben speichert ein anderer Tab Version 4.
    const original = deps.persist;
    deps.persist = async (args) => {
      rows.push(row(4, 'vierte'));
      return original(args);
    };
    expect(await runRestore(deps, input)).toMatchObject({ ok: false, status: 409, code: 'STALE_BASE' });
  });

  it('meldet eine parallel vergebene Versionsnummer als 409, nicht als 500', async () => {
    const { deps, input } = setup();
    deps.persist = async () => ({ error: 'could not persist blueprint', conflict: true });
    expect(await runRestore(deps, input)).toMatchObject({ ok: false, status: 409, code: 'STALE_BASE' });
  });

  it('lädt keine Daten, bevor Mitgliedschaft, Rolle und Tarif geprüft sind', async () => {
    for (const opts of [
      { role: null },
      { role: 'viewer_auditor' },
      { entitlement: { status: 403, code: 'FEATURE_NOT_ENTITLED', message: 'x' } },
    ]) {
      const { deps, input } = setup(opts);
      await runRestore(deps, input);
      expect(deps.loadLatest).not.toHaveBeenCalled();
      expect(deps.loadVersion).not.toHaveBeenCalled();
    }
  });

  it('meldet 500, wenn die Persistenz scheitert', async () => {
    const { deps, input } = setup();
    deps.persist = async () => ({ error: 'could not persist blueprint' });
    expect(await runRestore(deps, input)).toMatchObject({ ok: false, status: 500, code: 'INTERNAL' });
  });
});
