import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDigitalEmployeeStore, EmployeeStoreError } from '../../workers/shared/digital-employee-store.mjs';

const tenant = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const otherTenant = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const botId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const userId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const consentId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const path = `${tenant}/${botId}/avatars/photo.webp`;
const request = () => new Request('https://avatar.example/api/profile', { headers: { Authorization: 'Bearer test-user-session' } });
const profile = { tenant_id: tenant, bot_id: botId, avatar_mode: '2.5d-photo', avatar_asset_path: path,
  avatar_consent_id: consentId, kill_switch_engaged: false, active_channels: {} };
const consent = { id: consentId, tenant_id: tenant, bot_id: botId, status: 'verified', purpose: 'avatar_display',
  verified_by: userId, verified_at: '2020-01-01T00:00:00Z', expires_at: null, revoked_at: null, media_object_path: path };

function fixture(overrides = {}) {
  const calls = [];
  const store = createDigitalEmployeeStore({ supabaseUrl: 'https://project.supabase.co', anonKey: 'public-anon-key',
    async fetchImpl(url, options) {
      calls.push({ url: String(url), options });
      const u = new URL(url);
      assert.equal(u.origin, 'https://project.supabase.co');
      assert.equal(options.headers.Authorization, 'Bearer test-user-session');
      assert.equal(options.headers.apikey, 'public-anon-key');
      assert.equal(options.redirect, 'error');
      assert.ok(!String(url).includes('test-user-session'));
      if (overrides.networkError) throw new Error('internal information must not escape');
      if (u.pathname === '/auth/v1/user') return Response.json({ id: userId }, { status: overrides.authStatus ?? 200 });
      if (u.pathname === '/rest/v1/bots') return Response.json(overrides.bots ?? [{ id: botId, tenant_id: tenant, enabled: true }]);
      if (u.pathname === '/rest/v1/media_voice_consents') return Response.json(overrides.consents ?? [consent]);
      if (u.pathname === '/rest/v1/digital_employee_profiles') {
        if (options.method) {
          if (overrides.writeStatus) return Response.json({ message: 'private detail' }, { status: overrides.writeStatus });
          return Response.json([{ ...profile, ...JSON.parse(options.body), tenant_id: tenant, bot_id: botId }]);
        }
        return Response.json(overrides.profiles ?? [profile]);
      }
      if (u.pathname.startsWith('/storage/v1/object/')) {
        if (overrides.storageStatus) return new Response(null, { status: overrides.storageStatus });
        return new Response('synthetic image', { headers: { 'Content-Type': overrides.mediaType ?? 'image/webp' } });
      }
      throw new Error(`unexpected route ${u.pathname}`);
    },
  });
  return { store, calls };
}
const reject = (promise, code, status) => assert.rejects(promise, error =>
  error instanceof EmployeeStoreError && error.message === code && error.status === status);

test('requires a bearer session before any network request', async () => {
  const { store, calls } = fixture();
  await reject(store.readProfile({ request: new Request('https://avatar.example/?access_token=ignored'), botId }), 'SESSION_REQUIRED', 401);
  assert.equal(calls.length, 0);
});
test('expired session stops before querying bots or profiles', async () => {
  const { store, calls } = fixture({ authStatus: 401 });
  await reject(store.readProfile({ request: request(), botId }), 'SESSION_INVALID', 401);
  assert.equal(calls.length, 1);
});
test('invisible bot cannot reveal profile or media', async () => {
  const { store, calls } = fixture({ bots: [] });
  await reject(store.readAvatar({ request: request(), botId }), 'NOT_FOUND', 404);
  assert.equal(calls.length, 2);
});
test('rejects request-supplied tenant and identity fields', async () => {
  const { store, calls } = fixture();
  for (const patch of [{ tenant_id: otherTenant }, { bot_id: botId }, { verified_at: '2020-01-01' }]) {
    await reject(store.saveProfile({ request: request(), botId, profile: patch }), 'INVALID_PROFILE', 400);
  }
  assert.equal(calls.length, 0);
});
test('first insert derives tenant from the visible bot and uses the user JWT', async () => {
  const { store, calls } = fixture({ profiles: [] });
  const saved = await store.saveProfile({ request: request(), botId, profile: { operating_mode: 'local' } });
  const write = calls.at(-1);
  assert.equal(write.options.method, 'POST');
  assert.deepEqual(JSON.parse(write.options.body), { operating_mode: 'local', bot_id: botId, tenant_id: tenant });
  assert.equal(saved.operating_mode, 'local');
});
test('patch updates only supplied fields, scoped to bot and database tenant', async () => {
  const { store, calls } = fixture();
  await store.saveProfile({ request: request(), botId, profile: { kill_switch_engaged: true } });
  const write = calls.at(-1);
  assert.equal(write.options.method, 'PATCH');
  assert.deepEqual(JSON.parse(write.options.body), { kill_switch_engaged: true });
  assert.equal(new URL(write.url).searchParams.get('tenant_id'), `eq.${tenant}`);
});
test('does not turn a database permission denial or a concurrent insert into success', async () => {
  for (const [status, code] of [[403, 'ACCESS_DENIED'], [409, 'PROFILE_CONFLICT']]) {
    const { store } = fixture({ writeStatus: status });
    await reject(store.saveProfile({ request: request(), botId, profile: {} }), code, status);
  }
});
test('defensively rejects a foreign profile returned by the backend', async () => {
  const { store } = fixture({ profiles: [{ ...profile, tenant_id: otherTenant }] });
  await reject(store.readProfile({ request: request(), botId }), 'ACCESS_DENIED', 403);
});
test('rejects traversal and foreign tenant media paths', async () => {
  const { store } = fixture();
  for (const asset of [`${otherTenant}/${botId}/avatars/x.webp`, `${tenant}/${botId}/avatars/../x`,
    `${tenant}/${botId}/avatars/%2e%2e/x`, `${tenant}/${botId}/avatars/a?secret`]) {
    await reject(store.saveProfile({ request: request(), botId, profile: { avatar_asset_path: asset } }), 'INVALID_ASSET_PATH', 400);
  }
});
test('rejects nonboolean and unknown channel flags', async () => {
  const { store } = fixture();
  for (const channels of [{ phone: 'true' }, { unknown: true }]) {
    await reject(store.saveProfile({ request: request(), botId, profile: { active_channels: channels } }), 'INVALID_PROFILE', 400);
  }
});
test('kill switch or disabled bot stops before consent and media lookup', async () => {
  for (const change of [{ profiles: [{ ...profile, kill_switch_engaged: true }] },
    { bots: [{ id: botId, tenant_id: tenant, enabled: false }] }]) {
    const { store, calls } = fixture(change);
    await reject(store.readAvatar({ request: request(), botId }), 'AVATAR_UNAVAILABLE', 403);
    assert.equal(calls.length, 3);
  }
});
test('pending, revoked, expired, wrong-purpose and mismatched consent cannot load media', async () => {
  for (const change of [{ status: 'pending' }, { status: 'revoked', revoked_at: '2020-01-01' },
    { expires_at: '2020-01-01' }, { expires_at: 'invalid' }, { verified_at: 'invalid' },
    { purpose: 'voice_synthesis' }, { media_object_path: `${tenant}/${botId}/avatars/other.webp` },
    { tenant_id: otherTenant }]) {
    const { store, calls } = fixture({ consents: [{ ...consent, ...change }] });
    await reject(store.readAvatar({ request: request(), botId }), 'CONSENT_REQUIRED', 403);
    assert.equal(calls.length, 4);
  }
});
test('proxies authenticated media without a signed URL or cacheable response', async () => {
  const { store, calls } = fixture();
  const media = await store.readAvatar({ request: request(), botId });
  assert.equal(await media.text(), 'synthetic image');
  assert.equal(media.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(media.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(calls.length, 5);
  assert.ok(calls.at(-1).url.includes('/object/authenticated/employee-media/'));
});
test('storage denial after consent lookup remains a denial', async () => {
  const { store } = fixture({ storageStatus: 403 });
  await reject(store.readAvatar({ request: request(), botId }), 'ACCESS_DENIED', 403);
});
test('rejects executable media and hides backend/network details', async () => {
  const { store } = fixture({ mediaType: 'text/html' });
  await reject(store.readAvatar({ request: request(), botId }), 'INVALID_MEDIA_TYPE', 503);
  const broken = fixture({ networkError: true });
  await reject(broken.store.readProfile({ request: request(), botId }), 'BACKEND_UNAVAILABLE', 503);
});
test('reauthenticates each operation instead of reusing a process-local session cache', async () => {
  const { store, calls } = fixture();
  await store.readProfile({ request: request(), botId });
  await store.readProfile({ request: request(), botId });
  assert.equal(calls.filter(call => new URL(call.url).pathname === '/auth/v1/user').length, 2);
});
