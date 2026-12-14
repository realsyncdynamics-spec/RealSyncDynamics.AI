/**
 * P1-04 — Rückkehr zu einer früheren Production-Version.
 *
 * Geprüft wird der Kern `supabase/functions/siteos/production-rollback.ts`
 * mit einem gefälschten service_role-Client und einem gefälschten
 * Cloudflare-Transport: Rechte, fremdes Projekt/Ziel, fail-closed,
 * Idempotenz (inkl. Doppelklick) und Cloudflare-Fehler.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  loadProductionHistory,
  rollbackProduction,
  type CloudflareRollbackTransport,
  type RollbackContext,
} from '../../supabase/functions/siteos/production-rollback';
import {
  PRODUCTION_HISTORY_KEY,
  PRODUCTION_HISTORY_LIMIT,
  readProductionHistory,
  recordProductionActivation,
  type ProductionHistoryEntry,
} from '../../supabase/functions/siteos/production-history';

const TENANT = '11111111-1111-1111-1111-111111111111';
const OTHER_TENANT = '22222222-2222-2222-2222-222222222222';
const USER = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const BLUEPRINT = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const PROJECT = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const SHA_OLD = 'a'.repeat(64);
const SHA_NEW = 'b'.repeat(64);

function entry(id: string, sha: string, version: number, evaluation: string): ProductionHistoryEntry {
  return {
    deployment_id: id,
    artifact_sha256: sha,
    evaluation_id: evaluation,
    blueprint_id: BLUEPRINT,
    blueprint_version: version,
    deployment_url: `https://${id}.example.pages.dev`,
    deployed_at: `2026-12-0${version}T10:00:00.000Z`,
    activated_at: `2026-12-0${version}T10:00:00.000Z`,
    trigger: 'publish',
    actor_user_id: USER,
  };
}

interface Row { [key: string]: unknown }

/** Minimaler Supabase-Query-Builder über In-Memory-Tabellen. */
interface FakeAdminOptions { failTables?: string[]; concurrentWrite?: (rows: Row[]) => void }

function fakeAdmin(tables: Record<string, Row[]>, opts: FakeAdminOptions = {}) {
  const inserts: Array<{ table: string; row: Row }> = [];
  const admin = {
    from(table: string) {
      const filters: Array<(r: Row) => boolean> = [];
      let mode: 'select' | 'update' | 'insert' = 'select';
      let patch: Row = {};
      let insertRow: Row = {};
      const fail = opts.failTables?.includes(table);
      const rows = () => (tables[table] ?? []).filter((r) => filters.every((f) => f(r)));
      const builder: Record<string, unknown> = {
        select() { return builder; },
        eq(col: string, val: unknown) { filters.push((r) => r[col] === val); return builder; },
        is(col: string, val: unknown) { filters.push((r) => (r[col] ?? null) === val); return builder; },
        update(p: Row) { mode = 'update'; patch = p; return builder; },
        insert(r: Row) { mode = 'insert'; insertRow = r; return builder; },
        async maybeSingle() {
          if (fail) return { data: null, error: { message: 'boom' } };
          return { data: rows()[0] ?? null, error: null };
        },
        then(resolve: (v: unknown) => void) {
          if (fail) return resolve({ data: null, error: { message: 'boom' } });
          if (mode === 'insert') {
            inserts.push({ table, row: insertRow });
            return resolve({ error: null });
          }
          if (mode === 'update') {
            opts.concurrentWrite?.(tables[table] ?? []);
            const hit = rows();
            hit.forEach((r) => Object.assign(r, patch));
            return resolve({ data: hit.map((r) => ({ id: r.id })), error: null });
          }
          return resolve({ data: rows(), error: null });
        },
      };
      return builder;
    },
  };
  return { admin, inserts };
}

function baseTables(opts: { role?: string; current?: string; evaluationPublishable?: boolean } = {}) {
  const old = entry('dep-old', SHA_OLD, 1, 'eval-old');
  const neu = entry('dep-new', SHA_NEW, 2, 'eval-new');
  const current = opts.current ?? 'dep-new';
  return {
    memberships: [{ tenant_id: TENANT, user_id: USER, role: opts.role ?? 'owner' }],
    siteos_blueprints: [{ id: BLUEPRINT, tenant_id: TENANT, project_id: PROJECT }],
    website_projects: [{
      id: PROJECT,
      tenant_id: TENANT,
      cloudflare_project_id: 'cf-proj-id',
      last_deployed_at: '2026-12-02T10:00:00.000Z',
      deployment_url: 'https://dep-new.example.pages.dev',
      configuration: {
        siteos_cloudflare_project_name: 'site-cccccccc',
        siteos_last_production: {
          deployment_id: current,
          artifact_sha256: current === 'dep-new' ? SHA_NEW : SHA_OLD,
          evaluation_id: current === 'dep-new' ? 'eval-new' : 'eval-old',
          deployed_at: '2026-12-02T10:00:00.000Z',
        },
        [PRODUCTION_HISTORY_KEY]: [neu, old],
      },
    }],
    siteos_publish_evaluations: [
      { id: 'eval-old', tenant_id: TENANT, artifact_sha256: SHA_OLD, publishable: opts.evaluationPublishable ?? true },
      { id: 'eval-new', tenant_id: TENANT, artifact_sha256: SHA_NEW, publishable: true },
    ],
    deployment_logs: [],
    governance_admin_log: [],
  } as Record<string, Row[]>;
}

function fakeCloudflare(overrides: Partial<CloudflareRollbackTransport> = {}): CloudflareRollbackTransport {
  return {
    configured: true,
    getProject: vi.fn(async () => ({ id: 'cf-proj-id', name: 'site-cccccccc' })),
    getDeployment: vi.fn(async (_p: string, id: string) => ({
      id, url: `https://${id}.example.pages.dev`, environment: 'production', branch: 'main',
    })),
    rollback: vi.fn(async (_p: string, id: string) => ({
      id, url: `https://${id}.example.pages.dev`, environment: 'production', branch: 'main',
    })),
    ...overrides,
  };
}

function ctxFor(tables: Record<string, Row[]>, cloudflare = fakeCloudflare(), adminOpts: FakeAdminOptions = {}) {
  const { admin, inserts } = fakeAdmin(tables, adminOpts);
  const ctx: RollbackContext = { admin, cloudflare, userId: USER, now: () => '2026-12-07T12:00:00.000Z' };
  return { ctx, inserts, cloudflare };
}

const INPUT = { tenantId: TENANT, blueprintId: BLUEPRINT, targetDeploymentId: 'dep-old', confirm: true };

describe('production-history', () => {
  it('übernimmt Altbestand aus siteos_last_production und dedupliziert', () => {
    const legacy = readProductionHistory({
      siteos_last_production: { deployment_id: 'd1', artifact_sha256: SHA_OLD, evaluation_id: 'e1', deployed_at: '2026-12-01T00:00:00Z' },
    });
    expect(legacy).toHaveLength(1);
    expect(legacy[0]).toMatchObject({ deployment_id: 'd1', trigger: 'publish', blueprint_id: null });
  });

  it('hält höchstens PRODUCTION_HISTORY_LIMIT Versionen, neueste zuerst, ohne Dubletten', () => {
    let history: ProductionHistoryEntry[] = [];
    for (let i = 1; i <= PRODUCTION_HISTORY_LIMIT + 2; i += 1) {
      history = recordProductionActivation(history, entry(`d${i}`, SHA_OLD, 1, `e${i}`));
    }
    expect(history).toHaveLength(PRODUCTION_HISTORY_LIMIT);
    expect(history[0].deployment_id).toBe(`d${PRODUCTION_HISTORY_LIMIT + 2}`);
    history = recordProductionActivation(history, { ...entry('d4', SHA_OLD, 1, 'e4'), trigger: 'rollback' });
    expect(history.filter((h) => h.deployment_id === 'd4')).toHaveLength(1);
    expect(history[0]).toMatchObject({ deployment_id: 'd4', trigger: 'rollback' });
  });

  it('verwirft Einträge ohne gültigen Artefakt-Hash', () => {
    expect(readProductionHistory({
      [PRODUCTION_HISTORY_KEY]: [{ deployment_id: 'x', artifact_sha256: 'nope', deployed_at: '2026-12-01' }],
    })).toEqual([]);
  });
});

describe('publish-history (Liste)', () => {
  it('liefert die Versionen mit Live-Markierung; viewer darf lesen, aber nicht zurückkehren', async () => {
    const { ctx } = ctxFor(baseTables({ role: 'viewer' }));
    const result = await loadProductionHistory(ctx, { tenantId: TENANT, blueprintId: BLUEPRINT });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.can_rollback).toBe(false);
    expect(result.data.versions.map((v) => [v.deployment_id, v.current])).toEqual([['dep-new', true], ['dep-old', false]]);
    expect(JSON.stringify(result.data)).not.toContain('actor_user_id');
  });

  it('Nichtmitglied bekommt 403', async () => {
    const { ctx } = ctxFor(baseTables());
    const result = await loadProductionHistory(ctx, { tenantId: OTHER_TENANT, blueprintId: BLUEPRINT });
    expect(result).toMatchObject({ ok: false, status: 403 });
  });
});

describe('publish-rollback', () => {
  it('kehrt als owner zur früheren Version zurück und schreibt Zustand, Historie und Prüfpfad', async () => {
    const tables = baseTables();
    const { ctx, inserts, cloudflare } = ctxFor(tables);
    const result = await rollbackProduction(ctx, INPUT);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.already_current).toBe(false);
    expect(result.data.production).toMatchObject({ deployment_id: 'dep-old', previous_deployment_id: 'dep-new', recording_complete: true });
    expect(cloudflare.rollback).toHaveBeenCalledWith('site-cccccccc', 'dep-old');

    const project = tables.website_projects[0];
    const config = project.configuration as Record<string, unknown>;
    expect((config.siteos_last_production as Row).deployment_id).toBe('dep-old');
    expect((config.siteos_last_production as Row).rolled_back_from).toBe('dep-new');
    const history = config[PRODUCTION_HISTORY_KEY] as ProductionHistoryEntry[];
    expect(history.map((h) => h.deployment_id)).toEqual(['dep-old', 'dep-new']);
    expect(history[0].trigger).toBe('rollback');
    expect(project.last_deployed_at).toBe('2026-12-07T12:00:00.000Z');

    const audits = inserts.filter((i) => i.table === 'governance_admin_log');
    expect(audits.map((a) => a.row.action)).toEqual([
      'siteos.publish.production.rollback.start',
      'siteos.publish.production.rolled_back',
    ]);
    for (const a of audits) {
      expect(a.row.actor_email).toBeNull();
      expect(a.row.payload).toMatchObject({ from_deployment_id: 'dep-new', to_deployment_id: 'dep-old' });
    }
    const log = inserts.find((i) => i.table === 'deployment_logs');
    expect(log?.row).toMatchObject({ event_type: 'deploy', status: 'success', triggered_by_user_id: USER });
  });

  it.each(['editor', 'viewer', 'member'])('Rolle %s darf nicht zurückkehren (403, kein Cloudflare-Aufruf)', async (role) => {
    const { ctx, cloudflare } = ctxFor(baseTables({ role }));
    const result = await rollbackProduction(ctx, INPUT);
    expect(result).toMatchObject({ ok: false, status: 403, code: 'FORBIDDEN' });
    expect(cloudflare.rollback).not.toHaveBeenCalled();
  });

  it('fremder Mandant: 403, kein Zugriff auf Projekt oder Cloudflare', async () => {
    const { ctx, cloudflare } = ctxFor(baseTables());
    const result = await rollbackProduction(ctx, { ...INPUT, tenantId: OTHER_TENANT });
    expect(result).toMatchObject({ ok: false, status: 403 });
    expect(cloudflare.getProject).not.toHaveBeenCalled();
  });

  it('Blueprint eines fremden Mandanten wird nicht gefunden (404)', async () => {
    const tables = baseTables();
    tables.memberships.push({ tenant_id: OTHER_TENANT, user_id: USER, role: 'owner' });
    const { ctx, cloudflare } = ctxFor(tables);
    const result = await rollbackProduction(ctx, { ...INPUT, tenantId: OTHER_TENANT });
    expect(result).toMatchObject({ ok: false, status: 404, code: 'NOT_FOUND' });
    expect(cloudflare.rollback).not.toHaveBeenCalled();
  });

  it('Ziel außerhalb der Projekthistorie wird abgelehnt (404)', async () => {
    const { ctx, cloudflare } = ctxFor(baseTables());
    const result = await rollbackProduction(ctx, { ...INPUT, targetDeploymentId: 'dep-of-another-project' });
    expect(result).toMatchObject({ ok: false, status: 404, code: 'ROLLBACK_TARGET_NOT_FOUND' });
    expect(cloudflare.getDeployment).not.toHaveBeenCalled();
  });

  it('verlangt confirm_rollback', async () => {
    const { ctx } = ctxFor(baseTables());
    expect(await rollbackProduction(ctx, { ...INPUT, confirm: false })).toMatchObject({ ok: false, status: 400 });
  });

  it('fail-closed ohne Cloudflare-Token: 503, nichts geändert', async () => {
    const tables = baseTables();
    const before = JSON.stringify(tables.website_projects);
    const { ctx } = ctxFor(tables, fakeCloudflare({ configured: false }));
    const result = await rollbackProduction(ctx, INPUT);
    expect(result).toMatchObject({ ok: false, status: 503, code: 'CLOUDFLARE_NOT_CONFIGURED' });
    expect(JSON.stringify(tables.website_projects)).toBe(before);
  });

  it('fail-closed bei Lesefehler der Mitgliedschaft (503)', async () => {
    const { ctx } = ctxFor(baseTables(), fakeCloudflare(), { failTables: ['memberships'] });
    expect(await rollbackProduction(ctx, INPUT)).toMatchObject({ ok: false, status: 503 });
  });

  it('Zielversion ohne veröffentlichbare Bewertung wird abgelehnt (409)', async () => {
    const { ctx, cloudflare } = ctxFor(baseTables({ evaluationPublishable: false }));
    const result = await rollbackProduction(ctx, INPUT);
    expect(result).toMatchObject({ ok: false, status: 409, code: 'ROLLBACK_TARGET_UNGOVERNED' });
    expect(cloudflare.rollback).not.toHaveBeenCalled();
  });

  it('Ziel ist bei Cloudflare kein Production-Deployment: 409, kein Rollback', async () => {
    const cloudflare = fakeCloudflare({
      getDeployment: vi.fn(async (_p: string, id: string) => ({ id, url: 'https://x.pages.dev', environment: 'preview', branch: 'preview-x' })),
    });
    const { ctx } = ctxFor(baseTables(), cloudflare);
    expect(await rollbackProduction(ctx, INPUT)).toMatchObject({ ok: false, status: 409, code: 'ROLLBACK_TARGET_NOT_PRODUCTION' });
    expect(cloudflare.rollback).not.toHaveBeenCalled();
  });

  it('Cloudflare-Fehler: Fehler weitergeben, lokaler Zustand unverändert, Fehlschlag im Prüfpfad', async () => {
    const tables = baseTables();
    const before = JSON.stringify(tables.website_projects);
    const err = Object.assign(new Error('Deployment cannot be rolled back'), { status: 400, code: 'CLOUDFLARE_8000077' });
    const { ctx, inserts } = ctxFor(tables, fakeCloudflare({ rollback: vi.fn(async () => { throw err; }) }));
    const result = await rollbackProduction(ctx, INPUT);
    expect(result).toMatchObject({ ok: false, status: 400, code: 'CLOUDFLARE_8000077' });
    expect(JSON.stringify(tables.website_projects)).toBe(before);
    expect(inserts.some((i) => i.table === 'governance_admin_log' && i.row.action === 'siteos.publish.production.rollback.failed')).toBe(true);
    expect(inserts.some((i) => i.table === 'deployment_logs' && i.row.status === 'failed')).toBe(true);
  });

  it('Cloudflare-5xx wird als 502 gemeldet', async () => {
    const err = Object.assign(new Error('upstream'), { status: 500, code: 'CLOUDFLARE_API_ERROR' });
    const { ctx } = ctxFor(baseTables(), fakeCloudflare({ rollback: vi.fn(async () => { throw err; }) }));
    expect(await rollbackProduction(ctx, INPUT)).toMatchObject({ ok: false, status: 502 });
  });

  it('idempotent: Ziel bereits live → ok, kein Cloudflare-Aufruf, kein Schreiben', async () => {
    const tables = baseTables({ current: 'dep-old' });
    const before = JSON.stringify(tables.website_projects);
    const { ctx, cloudflare, inserts } = ctxFor(tables);
    const result = await rollbackProduction(ctx, INPUT);
    expect(result).toMatchObject({ ok: true, data: { already_current: true } });
    expect(cloudflare.rollback).not.toHaveBeenCalled();
    expect(inserts).toHaveLength(0);
    expect(JSON.stringify(tables.website_projects)).toBe(before);
  });

  it('Doppelklick: paralleler Abschluss derselben Rückkehr gilt als Erfolg', async () => {
    const tables = baseTables();
    const { ctx } = ctxFor(tables, fakeCloudflare(), {
      // Zwischen Lesen und Schreiben hat ein zweiter Request dieselbe Rückkehr abgeschlossen.
      concurrentWrite: (rows: Row[]) => {
        rows[0].last_deployed_at = '2026-12-07T11:59:59.000Z';
        (rows[0].configuration as Record<string, Row>).siteos_last_production.deployment_id = 'dep-old';
      },
    });
    const result = await rollbackProduction(ctx, INPUT);
    expect(result).toMatchObject({ ok: true, data: { already_current: true } });
  });

  it('paralleler anderer Stand: 409, kein stilles Überschreiben', async () => {
    const tables = baseTables();
    const { ctx, inserts } = ctxFor(tables, fakeCloudflare(), {
      concurrentWrite: (rows: Row[]) => {
        rows[0].last_deployed_at = '2026-12-07T11:59:59.000Z';
        (rows[0].configuration as Record<string, Row>).siteos_last_production.deployment_id = 'dep-third';
      },
    });
    const result = await rollbackProduction(ctx, INPUT);
    expect(result).toMatchObject({ ok: false, status: 409, code: 'ROLLBACK_CONCURRENT_CHANGE' });
    expect(inserts.some((i) => i.row.action === 'siteos.publish.production.rollback.failed')).toBe(true);
  });
});

describe('publish-rollback — Handler-Vertrag (Quelltext)', () => {
  it('Nutzer nur aus dem JWT, keine Rolle/Projekt/Datei/Hash aus dem Body, Rollback nur über den Kern', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const root = resolve(__dirname, '../..');
    const handler = readFileSync(resolve(root, 'supabase/functions/siteos/handlers/publish-rollback.ts'), 'utf8');
    expect(handler).toContain('userClient.auth.getUser()');
    expect(handler).toContain('userId: userResp.user.id');
    for (const forbidden of ['body.role', 'body.user_id', 'body.project_id', 'body.artifact_sha256', 'body.files', 'body.cloudflare_project', 'body.deployment_url']) {
      expect(handler).not.toContain(forbidden);
    }
    expect(handler).toContain("confirm: body.confirm_rollback === true");

    const production = readFileSync(resolve(root, 'supabase/functions/siteos/handlers/publish-production.ts'), 'utf8');
    expect(production).toContain('nextConfiguration[PRODUCTION_HISTORY_KEY] = recordProductionActivation(');

    const transport = readFileSync(resolve(root, 'supabase/functions/siteos/cloudflare-pages.ts'), 'utf8');
    expect(transport).toContain('export async function rollbackPagesDeployment');
    expect(transport).toContain('/rollback`');
  });
});
