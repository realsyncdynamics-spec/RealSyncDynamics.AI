// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import worker from '../../workers/realsync-avatar-studio/src/worker.js';

const ROOT = process.cwd();
const WORKER_PUBLIC = join(ROOT, 'workers/realsync-avatar-studio/public');

const TENANT_A = '11111111-1111-4111-8111-111111111111';
const TENANT_B = '22222222-2222-4222-8222-222222222222';
const USER_OWNER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_VIEWER_A = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const USER_NO_TENANT = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const TOKEN_OWNER_A = 'sb_jwt_valid_owner_tenant_a_token_12345';
const TOKEN_VIEWER_A = 'sb_jwt_valid_viewer_tenant_a_token_12345';
const TOKEN_NO_TENANT = 'sb_jwt_valid_user_without_tenant_12345';
const TOKEN_EXPIRED = 'sb_jwt_expired_or_tampered_token_12345';

const ENV = {
  SUPABASE_URL: 'https://mock-supabase.realsync.test',
  SUPABASE_ANON_KEY: 'sb_publishable_test_key',
};

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function installSupabaseMock({ migrationPending = false } = {}) {
  const projectsDb: Array<Record<string, unknown>> = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init.method || 'GET').toUpperCase();
    const headers = new Headers(init.headers || {});
    const auth = headers.get('Authorization') || '';

    if (urlStr.endsWith('/auth/v1/user')) {
      if (auth === `Bearer ${TOKEN_OWNER_A}`) {
        return Response.json({ id: USER_OWNER_A, email: 'dominik@realsyncdynamicsai.de' }, { status: 200 });
      }
      if (auth === `Bearer ${TOKEN_VIEWER_A}`) {
        return Response.json({ id: USER_VIEWER_A, email: 'auditor@realsyncdynamicsai.de' }, { status: 200 });
      }
      if (auth === `Bearer ${TOKEN_NO_TENANT}`) {
        return Response.json({ id: USER_NO_TENANT, email: 'orphan@realsyncdynamicsai.de' }, { status: 200 });
      }
      return Response.json({ msg: 'Invalid JWT' }, { status: 401 });
    }

    if (urlStr.includes('/rest/v1/memberships')) {
      if (auth === `Bearer ${TOKEN_OWNER_A}`) {
        return Response.json(
          [{ tenant_id: TENANT_A, role: 'owner', tenants: { id: TENANT_A, name: 'RealSync Hauptmandant' } }],
          { status: 200 },
        );
      }
      if (auth === `Bearer ${TOKEN_VIEWER_A}`) {
        return Response.json(
          [{ tenant_id: TENANT_A, role: 'viewer_auditor', tenants: { id: TENANT_A, name: 'RealSync Hauptmandant' } }],
          { status: 200 },
        );
      }
      return Response.json([], { status: 200 });
    }

    if (migrationPending && urlStr.includes('/rest/v1/')) {
      return Response.json(
        { code: 'PGRST205', message: "Could not find the table 'public.avatar_studio_projects'" },
        { status: 404 },
      );
    }

    if (urlStr.includes('/rest/v1/avatar_studio_projects')) {
      if (method === 'POST') {
        const payload = JSON.parse(String(init.body || '{}')) as Record<string, unknown>;
        const rec = {
          id: '99999999-9999-4999-8999-999999999999',
          ...payload,
          updated_at: new Date().toISOString(),
        };
        projectsDb.push(rec);
        return Response.json([rec], { status: 201 });
      }
      if (method === 'GET') {
        return Response.json(
          projectsDb.filter((p) => urlStr.includes(`tenant_id=eq.${String(p.tenant_id)}`)),
          { status: 200 },
        );
      }
      if (method === 'DELETE') {
        return Response.json([{ id: 'deleted' }], { status: 200 });
      }
    }

    if (urlStr.includes('/storage/v1/object/avatar-studio-media/')) {
      return Response.json({ Key: urlStr.split('/storage/v1/object/')[1] }, { status: 200 });
    }

    if (urlStr.includes('/rest/v1/avatar_studio_media') && method === 'POST') {
      const payload = JSON.parse(String(init.body || '{}')) as Record<string, unknown>;
      return Response.json(
        [{ id: '88888888-8888-4888-8888-888888888888', ...payload, created_at: new Date().toISOString() }],
        { status: 201 },
      );
    }

    return Response.json([], { status: 200 });
  }) as typeof fetch;

  return { projectsDb };
}

describe('Phase P0 · Avatar Studio Edge Worker & Studio-Anmeldepfad', () => {
  it('blockiert unauthentifizierte Zugriffe auf alle Mandanten-Endpunkte fail-closed mit 401 AUTH_REQUIRED', async () => {
    installSupabaseMock();
    const endpoints: Array<[string, string]> = [
      ['GET', '/api/projects'],
      ['POST', '/api/projects'],
      ['GET', '/api/avatars'],
      ['GET', '/api/media'],
      ['GET', '/api/governance/summary'],
      ['POST', '/api/governance/consent'],
      ['POST', '/api/governance/purge'],
      ['POST', '/api/grok/voice/register-clone-consent'],
    ];

    for (const [method, path] of endpoints) {
      const res = await worker.fetch(new Request(`https://avatar.realsyncdynamicsai.de${path}`, { method }), ENV);
      expect(res.status, `${method} ${path}`).toBe(401);
      const body = (await res.json()) as { code?: string };
      expect(body.code).toBe('AUTH_REQUIRED');
    }
  });

  it('liefert 401 AUTH_INVALID bei ungültigem JWT und 403 NO_TENANT_MEMBERSHIP ohne Mandantenmitgliedschaft', async () => {
    installSupabaseMock();

    const invalidRes = await worker.fetch(
      new Request('https://avatar.realsyncdynamicsai.de/api/projects', {
        headers: { Authorization: `Bearer ${TOKEN_EXPIRED}` },
      }),
      ENV,
    );
    expect(invalidRes.status).toBe(401);
    expect(((await invalidRes.json()) as { code?: string }).code).toBe('AUTH_INVALID');

    const orphanRes = await worker.fetch(
      new Request('https://avatar.realsyncdynamicsai.de/api/projects', {
        headers: { Authorization: `Bearer ${TOKEN_NO_TENANT}` },
      }),
      ENV,
    );
    expect(orphanRes.status).toBe(403);
    expect(((await orphanRes.json()) as { code?: string }).code).toBe('NO_TENANT_MEMBERSHIP');
  });

  it('verhindert mandantenübergreifende Zugriffe über Header, Query oder JSON-Body-Injection mit 403 CROSS_TENANT_FORBIDDEN', async () => {
    installSupabaseMock();

    const rHeader = await worker.fetch(
      new Request('https://avatar.realsyncdynamicsai.de/api/projects', {
        headers: { Authorization: `Bearer ${TOKEN_OWNER_A}`, 'X-Tenant-Id': TENANT_B },
      }),
      ENV,
    );
    expect(rHeader.status).toBe(403);
    expect(((await rHeader.json()) as { code?: string }).code).toBe('CROSS_TENANT_FORBIDDEN');

    const rQuery = await worker.fetch(
      new Request(`https://avatar.realsyncdynamicsai.de/api/projects?tenant=${TENANT_B}`, {
        headers: { Authorization: `Bearer ${TOKEN_OWNER_A}` },
      }),
      ENV,
    );
    expect(rQuery.status).toBe(403);

    const rBody = await worker.fetch(
      new Request('https://avatar.realsyncdynamicsai.de/api/projects', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${TOKEN_OWNER_A}`,
          'X-Tenant-Id': TENANT_A,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ tenant_id: TENANT_B, name: 'Hijack Projekt', state: {} }),
      }),
      ENV,
    );
    expect(rBody.status).toBe(403);
    expect(((await rBody.json()) as { code?: string }).code).toBe('CROSS_TENANT_FORBIDDEN');
  });

  it('setzt Rollentrennung durch: viewer_auditor darf lesen (200), aber weder schreiben (403) noch löschen (403)', async () => {
    installSupabaseMock();

    const rRead = await worker.fetch(
      new Request('https://avatar.realsyncdynamicsai.de/api/projects', {
        headers: { Authorization: `Bearer ${TOKEN_VIEWER_A}` },
      }),
      ENV,
    );
    expect(rRead.status).toBe(200);

    const rWrite = await worker.fetch(
      new Request('https://avatar.realsyncdynamicsai.de/api/projects', {
        method: 'POST',
        headers: { Authorization: `Bearer ${TOKEN_VIEWER_A}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Verbotener Schreibversuch', state: {} }),
      }),
      ENV,
    );
    expect(rWrite.status).toBe(403);
    expect(((await rWrite.json()) as { code?: string }).code).toBe('INSUFFICIENT_ROLE');

    const rDelete = await worker.fetch(
      new Request('https://avatar.realsyncdynamicsai.de/api/projects/prj_123', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${TOKEN_VIEWER_A}` },
      }),
      ENV,
    );
    expect(rDelete.status).toBe(403);
    expect(((await rDelete.json()) as { code?: string }).code).toBe('ADMIN_ROLE_REQUIRED');
  });

  it('persistiert Projekte unter verifizierter tenant_id in PostgREST und Medien unter <tenant_uuid>/ im privaten Bucket', async () => {
    const { projectsDb } = installSupabaseMock();

    const saveRes = await worker.fetch(
      new Request('https://avatar.realsyncdynamicsai.de/api/projects', {
        method: 'POST',
        headers: { Authorization: `Bearer ${TOKEN_OWNER_A}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 'prj_handwerk_01',
          name: 'Meisterbetrieb Avatar',
          mode: 'avatar',
          state: { aspectRatio: '16:9' },
        }),
      }),
      ENV,
    );
    expect(saveRes.status).toBe(200);
    expect(projectsDb[0]?.tenant_id).toBe(TENANT_A);
    expect(projectsDb[0]?.updated_by).toBe(USER_OWNER_A);

    const fd = new FormData();
    fd.append('file', new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], { type: 'image/jpeg' }), 'founder.jpg');
    const upRes = await worker.fetch(
      new Request('https://avatar.realsyncdynamicsai.de/api/media/upload', {
        method: 'POST',
        headers: { Authorization: `Bearer ${TOKEN_OWNER_A}` },
        body: fd,
      }),
      ENV,
    );
    expect(upRes.status).toBe(200);
    const upBody = (await upRes.json()) as { item: { storage_path: string } };
    expect(upBody.item.storage_path.startsWith(`${TENANT_A}/`)).toBe(true);
  });

  it('meldet bei fehlender DB-Migration (PGRST205) ehrlich 503 MIGRATION_PENDING und schützt kostenpflichtiges OpenAI-TTS', async () => {
    installSupabaseMock({ migrationPending: true });
    const pendingRes = await worker.fetch(
      new Request('https://avatar.realsyncdynamicsai.de/api/projects', {
        headers: { Authorization: `Bearer ${TOKEN_OWNER_A}` },
      }),
      ENV,
    );
    expect(pendingRes.status).toBe(503);
    expect(((await pendingRes.json()) as { code?: string }).code).toBe('MIGRATION_PENDING');

    installSupabaseMock();
    const paidBlocked = await worker.fetch(
      new Request('https://avatar.realsyncdynamicsai.de/api/tts/speak', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'Unauthentifizierte freie Synthese' }),
      }),
      { ...ENV, OPENAI_API_KEY: 'sk-test-secret' },
    );
    expect(paidBlocked.status).toBe(401);
    expect(((await paidBlocked.json()) as { code?: string }).code).toBe('AUTH_REQUIRED_PAID_TTS');

    const widgetRes = await worker.fetch(new Request('https://avatar.realsyncdynamicsai.de/live-avatar.js'), ENV);
    expect(widgetRes.status).toBe(200);
    expect(await widgetRes.text()).toContain('Art. 50 EU AI Act');
  });

  it('versioniert den Studio-Anmeldedialog (#modal-auth) ohne offene Demo-Mandanten und ohne Service-Keys im Frontend', () => {
    const indexHtml = readFileSync(join(WORKER_PUBLIC, 'index.html'), 'utf8');
    const stateJs = readFileSync(join(WORKER_PUBLIC, 'js/state.js'), 'utf8');
    const appJs = readFileSync(join(WORKER_PUBLIC, 'js/app.js'), 'utf8');
    const spaceHubJs = readFileSync(join(WORKER_PUBLIC, 'js/spaceHub.js'), 'utf8');

    expect(indexHtml).toContain('id="btn-auth-account"');
    expect(indexHtml).toContain('id="modal-auth"');
    expect(indexHtml).toContain('id="auth-login-form-box"');
    expect(indexHtml).toContain('id="btn-auth-submit"');
    expect(indexHtml).toContain('id="btn-auth-logout"');
    expect(indexHtml).not.toContain('value="handwerk_demo"');
    expect(indexHtml).not.toContain('value="kanzlei_demo"');

    expect(stateJs).toContain('consumeSsoTokenFromLocation');
    expect(stateJs).toContain('loginWithSupabase');
    expect(stateJs).toContain('Authorization');
    expect(appJs).toContain('renderAuthSessionUI');
    expect(appJs).toContain('modal-auth');
    expect(spaceHubJs).toContain('authenticated');

    for (const bundle of [indexHtml, stateJs, appJs, spaceHubJs]) {
      expect(bundle).not.toMatch(/service_role|sb_secret_|sk-proj-/i);
    }

    const grokSuiteJs = readFileSync(join(WORKER_PUBLIC, 'js/grokStudioSuite.js'), 'utf8');
    expect(grokSuiteJs).toContain('ev.source !== iframe.contentWindow');
    expect(grokSuiteJs).toContain("ev.origin !== window.location.origin && ev.origin !== 'null'");
  });
});
