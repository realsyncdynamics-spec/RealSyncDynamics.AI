// M1 L6 — Rollback der Live-Veröffentlichung im Landingpage-Builder.
//
// Verhaltenstests des Rollback-Ablaufs (`supabase/functions/siteos/
// rollback-flow.ts`) mit Fakes für Auth, Mitgliedschaft, Entitlement,
// Deploy-Protokoll und Cloudflare — plus die reine Zielauswahl aus
// `packages/siteos-core/src/publish/rollback.ts` und ein Vertragstest auf
// Handler/Transport (Deno-Dateien, die Vitest nicht ausführen kann).

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  findCompletedRollback,
  parseProductionHistory,
  selectRollbackTarget,
} from '../../packages/siteos-core/src/publish/rollback';
import {
  type FlowFailure,
  type RemoteDeployment,
  type RollbackDeps,
  runRollback,
} from '../../supabase/functions/siteos/rollback-flow';

const TENANT = '11111111-1111-1111-1111-111111111111';
const OTHER_TENANT = '22222222-2222-2222-2222-222222222222';
const USER = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const BLUEPRINT = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const PROJECT = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const SHA_A = 'a'.repeat(64);
const SHA_B = 'b'.repeat(64);

function deployRow(id: string, at: string, sha: string, extra: Record<string, unknown> = {}) {
  return {
    event_type: 'deploy',
    status: 'success',
    created_at: at,
    completed_at: at,
    details: {
      preview_only: false,
      cloudflare_deployment_id: id,
      artifact_sha256: sha,
      evaluation_id: `eval-${id}`,
      ...extra,
    },
  };
}

interface World {
  role: string | null;
  memberOf: string;
  entitlement: FlowFailure | null;
  currentDeploymentId: string | null;
  rows: Record<string, unknown>[];
  remote: Record<string, RemoteDeployment>;
  auditFails: boolean;
  calls: { rollback: string[]; audits: string[]; logs: Record<string, unknown>[] };
}

function world(over: Partial<World> = {}): World {
  return {
    role: 'owner',
    memberOf: TENANT,
    entitlement: null,
    currentDeploymentId: 'dep-B',
    rows: [
      deployRow('dep-A', '2026-12-01T10:00:00Z', SHA_A),
      deployRow('dep-B', '2026-12-02T10:00:00Z', SHA_B),
      { event_type: 'deploy', status: 'success', created_at: '2026-12-02T09:00:00Z', details: { preview_only: true, cloudflare_deployment_id: 'prev-1' } },
    ],
    remote: {
      'dep-A': { id: 'dep-A', url: 'https://dep-a.example.pages.dev', environment: 'production' },
      'dep-B': { id: 'dep-B', url: 'https://dep-b.example.pages.dev', environment: 'production' },
    },
    auditFails: false,
    calls: { rollback: [], audits: [], logs: [] },
    ...over,
  };
}

function deps(w: World): RollbackDeps {
  let configuration: Record<string, unknown> = {
    siteos_cloudflare_project_name: 'site-cccccccc',
    siteos_last_production: { deployment_id: w.currentDeploymentId },
  };
  return {
    authenticate: async () => ({ userId: USER, email: 'owner@example.test' }),
    membershipRole: async (tenantId, userId) =>
      tenantId === w.memberOf && userId === USER ? w.role : null,
    publishEntitlement: async () => w.entitlement,
    loadProject: async (tenantId, blueprintId) => {
      if (tenantId !== TENANT || blueprintId !== BLUEPRINT) {
        return { status: 404, code: 'NOT_FOUND', message: 'blueprint not found for this tenant' };
      }
      return {
        id: PROJECT,
        cloudflareProjectName: 'site-cccccccc',
        currentDeploymentId: w.currentDeploymentId,
        configuration,
      };
    },
    loadProductionHistory: async () => w.rows,
    getRemoteDeployment: async (_p, id) => w.remote[id] ?? null,
    rollbackRemote: async (_p, id) => {
      w.calls.rollback.push(id);
      return { ...w.remote[id] };
    },
    saveProductionState: async (_t, _p, update) => {
      configuration = update.configuration;
      const last = update.configuration.siteos_last_production as { deployment_id: string };
      w.currentDeploymentId = last.deployment_id;
      return null;
    },
    insertDeploymentLog: async (row) => {
      w.calls.logs.push(row);
      if (row.status === 'success') {
        w.rows.push({ ...row, created_at: row.completed_at });
      }
      return null;
    },
    audit: async (_t, _a, entry) => {
      w.calls.audits.push(entry.action);
      return w.auditFails ? 'insert failed' : null;
    },
    now: () => '2026-12-05T12:00:00Z',
  };
}

const request = (over: Record<string, unknown> = {}) => ({
  tenant_id: TENANT,
  blueprint_id: BLUEPRINT,
  from_deployment_id: 'dep-B',
  confirm_rollback: true,
  ...over,
});

describe('SiteOS Rollback — Ablauf', () => {
  it('setzt Production auf die vorherige veröffentlichte Version zurück', async () => {
    const w = world();
    const res = await runRollback(request(), deps(w));

    expect(res.status).toBe(200);
    expect(res.body.rollback).toMatchObject({
      idempotent_replay: false,
      rolled_back_from: 'dep-B',
      deployment_id: 'dep-A',
      artifact_sha256: SHA_A,
      evaluation_id: 'eval-dep-A',
      recording_complete: true,
    });
    expect(w.calls.rollback).toEqual(['dep-A']);
    expect(w.currentDeploymentId).toBe('dep-A');
    expect(w.calls.audits).toEqual(['siteos.publish.rollback.start', 'siteos.publish.rollback.completed']);
    expect(w.calls.logs[0]).toMatchObject({
      tenant_id: TENANT,
      project_id: PROJECT,
      event_type: 'deploy',
      status: 'success',
      details: { rollback: true, rolled_back_from: 'dep-B', cloudflare_deployment_id: 'dep-A', preview_only: false },
    });
  });

  it('ist idempotent: Wiederholung löst keinen zweiten Cloudflare-Rollback aus', async () => {
    const w = world();
    const d = deps(w);
    await runRollback(request(), d);
    const again = await runRollback(request(), d);

    expect(again.status).toBe(200);
    expect(again.body.rollback).toMatchObject({ idempotent_replay: true, deployment_id: 'dep-A', rolled_back_from: 'dep-B' });
    expect(w.calls.rollback).toEqual(['dep-A']);
    expect(w.calls.audits.filter((a) => a.endsWith('.start'))).toHaveLength(1);
  });

  it('liefert ohne Vorversion einen definierten Fehler (409 NO_PREVIOUS_VERSION)', async () => {
    const w = world({ currentDeploymentId: 'dep-A' });
    const res = await runRollback(request({ from_deployment_id: 'dep-A' }), deps(w));
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: 'NO_PREVIOUS_VERSION' });
    expect(w.calls.rollback).toEqual([]);
    expect(w.calls.audits).toEqual([]);
  });

  it('liefert ohne erfasste Production-Version 409 NO_PRODUCTION', async () => {
    const w = world({ currentDeploymentId: null });
    const res = await runRollback(request(), deps(w));
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: 'NO_PRODUCTION' });
  });

  it('verweigert fremden Mandanten mit 403', async () => {
    const w = world({ memberOf: OTHER_TENANT });
    const res = await runRollback(request(), deps(w));
    expect(res.status).toBe(403);
    expect(res.body.error).toMatchObject({ code: 'FORBIDDEN' });
    expect(w.calls.rollback).toEqual([]);
  });

  it('verweigert Rollen ohne Veröffentlichungsrecht mit 403', async () => {
    const w = world({ role: 'editor' });
    const res = await runRollback(request(), deps(w));
    expect(res.status).toBe(403);
    expect(w.calls.rollback).toEqual([]);
  });

  it('verweigert ohne Entitlement siteos.publish mit 403 (fail-closed)', async () => {
    const w = world({ entitlement: { status: 403, code: 'FEATURE_NOT_ENTITLED', message: 'siteos.publish' } });
    const res = await runRollback(request(), deps(w));
    expect(res.status).toBe(403);
    expect(res.body.error).toMatchObject({ code: 'FEATURE_NOT_ENTITLED' });
    expect(w.calls.rollback).toEqual([]);
  });

  it('setzt nicht zurück, wenn der Prüfpfad-Eintrag nicht geschrieben werden kann', async () => {
    const w = world({ auditFails: true });
    const res = await runRollback(request(), deps(w));
    expect(res.status).toBe(500);
    expect(res.body.error).toMatchObject({ code: 'AUDIT_UNAVAILABLE' });
    expect(w.calls.rollback).toEqual([]);
  });

  it('verlangt ausdrückliche Bestätigung und die gesehene Live-Version', async () => {
    const w = world();
    expect((await runRollback(request({ confirm_rollback: undefined }), deps(w))).status).toBe(400);
    expect((await runRollback(request({ from_deployment_id: '' }), deps(w))).status).toBe(400);
    expect(w.calls.rollback).toEqual([]);
  });

  it('meldet 409 PRODUCTION_CHANGED, wenn die gesehene Version nicht mehr live ist', async () => {
    const w = world();
    const res = await runRollback(request({ from_deployment_id: 'dep-X' }), deps(w));
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: 'PRODUCTION_CHANGED' });
  });

  it('verweigert ein Ziel, das bei Cloudflare fehlt oder kein Production-Deploy ist', async () => {
    const missing = world({ remote: {} });
    expect((await runRollback(request(), deps(missing))).body.error).toMatchObject({ code: 'ROLLBACK_TARGET_MISSING' });
    const preview = world({ remote: { 'dep-A': { id: 'dep-A', url: 'x', environment: 'preview' } } });
    expect((await runRollback(request(), deps(preview))).body.error).toMatchObject({ code: 'ROLLBACK_TARGET_INVALID' });
    expect(missing.calls.rollback).toEqual([]);
    expect(preview.calls.rollback).toEqual([]);
  });
});

describe('SiteOS Rollback — Zielauswahl (siteos-core)', () => {
  const history = parseProductionHistory([
    deployRow('dep-A', '2026-12-01T10:00:00Z', SHA_A),
    deployRow('dep-B', '2026-12-02T10:00:00Z', SHA_B),
    deployRow('dep-C', '2026-12-03T10:00:00Z', SHA_A),
    { event_type: 'deploy', status: 'failed', created_at: '2026-12-02T12:00:00Z', details: { preview_only: false, cloudflare_deployment_id: 'dep-F' } },
  ]);

  it('ignoriert Preview-, Fehl- und unvollständige Einträge', () => {
    expect(history.map((h) => h.deploymentId)).toEqual(['dep-A', 'dep-B', 'dep-C']);
    expect(parseProductionHistory([null, 'x', { event_type: 'deploy', status: 'success', details: { preview_only: false } }])).toEqual([]);
  });

  it('wählt den unmittelbaren Vorgänger, nach einem Rollback den davor', () => {
    const first = selectRollbackTarget(history, 'dep-C');
    expect(first.ok && first.target.deploymentId).toBe('dep-B');

    const withRollback = [
      ...history,
      ...parseProductionHistory([deployRow('dep-B', '2026-12-04T10:00:00Z', SHA_B, { rollback: true, rolled_back_from: 'dep-C' })]),
    ];
    const second = selectRollbackTarget(withRollback, 'dep-B');
    expect(second.ok && second.target.deploymentId).toBe('dep-A');
    expect(findCompletedRollback(withRollback, 'dep-C', 'dep-B')?.deploymentId).toBe('dep-B');
  });

  it('verweigert eine Live-Version ohne Herkunftsnachweis im Protokoll', () => {
    expect(selectRollbackTarget(history, 'dep-unknown')).toMatchObject({ ok: false, code: 'CURRENT_NOT_IN_HISTORY' });
  });
});

describe('SiteOS Rollback — Handler- und Transportvertrag', () => {
  const ROOT = resolve(__dirname, '../..');
  const handler = readFileSync(resolve(ROOT, 'supabase/functions/siteos/handlers/publish-rollback.ts'), 'utf8');
  const transport = readFileSync(resolve(ROOT, 'supabase/functions/siteos/cloudflare-pages.ts'), 'utf8');
  const router = readFileSync(resolve(ROOT, 'supabase/functions/siteos/index.ts'), 'utf8');

  it('ist im bestehenden siteos-Router registriert (keine neue Function)', () => {
    expect(router).toContain("'publish-rollback': publishRollback");
  });

  it('prüft Mitgliedschaft und Entitlement serverseitig und mandantengebunden', () => {
    expect(handler).toContain("from('memberships')");
    expect(handler).toContain('gateSitePublish(admin, tenantId)');
    expect(handler.match(/\.eq\('tenant_id', tenantId\)/g)?.length ?? 0).toBeGreaterThanOrEqual(5);
  });

  it('nimmt Ziel, Projekt und Artefakt nie aus dem Browser', () => {
    expect(handler).not.toContain('body.target_deployment_id');
    expect(handler).not.toContain('body.project_id');
    expect(handler).not.toContain('body.cloudflare_project');
    expect(handler).not.toContain('body.artifact_sha256');
  });

  it('berührt keine Domains/DNS und nutzt die Cloudflare-Rollback-API', () => {
    expect(handler).not.toContain('website_domains');
    expect(handler).not.toContain('/domains');
    expect(transport).toContain('export async function rollbackPagesProduction');
    expect(transport).toContain('/deployments/${encodeURIComponent(args.deploymentId)}/rollback');
  });
});
