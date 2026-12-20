/** Portable adapter for the existing Avatar Worker. No service-role key,
 * session Map, custom JWT verifier or token transfer in URLs. Not yet wired
 * into avatar.realsyncdynamicsai.de: its source is not in this checkout. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CHANNELS = new Set(['phone', 'live_avatar_web', 'webchat', 'whatsapp', 'email', 'internal']);
const FIELDS = new Set(['avatar_mode', 'avatar_asset_path', 'avatar_sculpt_json', 'active_channels',
  'avatar_consent_id', 'voice_consent_id', 'operating_mode', 'kill_switch_engaged']);
export class EmployeeStoreError extends Error {
  constructor(code, status) { super(code); this.name = 'EmployeeStoreError'; this.status = status; }
}
const fail = (code, status) => { throw new EmployeeStoreError(code, status); };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function validateProfile(profile) {
  if (!object(profile) || Object.keys(profile).some(key => !FIELDS.has(key)) ||
      JSON.stringify(profile).length > 16384) fail('INVALID_PROFILE', 400);
  if ('avatar_mode' in profile && !['none', '2.5d-photo', '3d-model'].includes(profile.avatar_mode)) fail('INVALID_PROFILE', 400);
  if ('operating_mode' in profile && !['cloud', 'local'].includes(profile.operating_mode)) fail('INVALID_PROFILE', 400);
  if ('kill_switch_engaged' in profile && typeof profile.kill_switch_engaged !== 'boolean') fail('INVALID_PROFILE', 400);
  if ('avatar_sculpt_json' in profile && !object(profile.avatar_sculpt_json)) fail('INVALID_PROFILE', 400);
  if ('active_channels' in profile && (!object(profile.active_channels) ||
    Object.entries(profile.active_channels).some(([k, v]) => !CHANNELS.has(k) || typeof v !== 'boolean'))) fail('INVALID_PROFILE', 400);
  for (const key of ['avatar_consent_id', 'voice_consent_id']) {
    if (key in profile && profile[key] !== null && !UUID.test(profile[key])) fail('INVALID_PROFILE', 400);
  }
  if ('avatar_asset_path' in profile && profile.avatar_asset_path !== null && typeof profile.avatar_asset_path !== 'string') fail('INVALID_PROFILE', 400);
}

export function createDigitalEmployeeStore({ supabaseUrl, anonKey, fetchImpl = globalThis.fetch }) {
  const base = new URL(supabaseUrl);
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash ||
      base.pathname !== '/' || typeof anonKey !== 'string' || !anonKey) fail('INVALID_CONFIGURATION', 503);

  async function call(path, token, options = {}) {
    let response;
    try {
      response = await fetchImpl(new URL(path, base), {
        ...options,
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
        headers: { apikey: anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json',
          ...options.headers },
      });
    } catch { fail('BACKEND_UNAVAILABLE', 503); }
    if (!response.ok) {
      if (response.status === 401) fail('SESSION_INVALID', 401);
      if (response.status === 403) fail('ACCESS_DENIED', 403);
      if (response.status === 404) fail('NOT_FOUND', 404);
      if (response.status === 409) fail('PROFILE_CONFLICT', 409);
      fail('BACKEND_REJECTED', 503);
    }
    return response;
  }
  async function json(path, token, options) {
    const response = await call(path, token, options);
    try { return await response.json(); } catch { fail('INVALID_BACKEND_RESPONSE', 503); }
  }
  async function context(request, botId) {
    if (typeof botId !== 'string' || !UUID.test(botId)) fail('INVALID_BOT_ID', 400);
    const match = /^Bearer ([^\s]+)$/i.exec(request.headers.get('Authorization') ?? '');
    if (!match) fail('SESSION_REQUIRED', 401);
    const token = match[1];
    // Supabase Auth validates the session. Never trust a locally decoded payload.
    const user = await json('/auth/v1/user', token);
    if (!UUID.test(user?.id ?? '')) fail('SESSION_INVALID', 401);
    const bots = await json(`/rest/v1/bots?id=eq.${botId}&select=id,tenant_id,enabled`, token);
    // RLS must expose exactly this bot. Tenant always comes from the database.
    if (!Array.isArray(bots) || bots.length !== 1 || bots[0].id !== botId || !UUID.test(bots[0].tenant_id)) fail('NOT_FOUND', 404);
    return { token, bot: bots[0] };
  }
  const profilePath = bot => `/rest/v1/digital_employee_profiles?bot_id=eq.${bot.id}&tenant_id=eq.${bot.tenant_id}`;
  async function profileFor(ctx) {
    const rows = await json(`${profilePath(ctx.bot)}&select=*`, ctx.token);
    if (!Array.isArray(rows) || rows.length > 1) fail('INVALID_BACKEND_RESPONSE', 503);
    if (rows[0] && (rows[0].bot_id !== ctx.bot.id || rows[0].tenant_id !== ctx.bot.tenant_id)) fail('ACCESS_DENIED', 403);
    return rows[0] ?? null;
  }
  return {
    async readProfile({ request, botId }) {
      return profileFor(await context(request, botId));
    },
    async saveProfile({ request, botId, profile }) {
      validateProfile(profile);
      const ctx = await context(request, botId);
      if (profile.avatar_asset_path != null) {
        const path = profile.avatar_asset_path;
        if (!path.startsWith(`${ctx.bot.tenant_id}/${ctx.bot.id}/avatars/`) ||
          path.split('/').some(part => !part || part === '.' || part === '..' || /[%\\?#\u0000-\u001f]/.test(part))) fail('INVALID_ASSET_PATH', 400);
      }
      const exists = await profileFor(ctx);
      // Separate INSERT/PATCH preserves omitted fields. A concurrent first
      // insert returns 409 and can be retried; it never replaces another row.
      const body = exists ? profile : { ...profile, tenant_id: ctx.bot.tenant_id, bot_id: ctx.bot.id };
      const rows = await json(exists ? profilePath(ctx.bot) : '/rest/v1/digital_employee_profiles', ctx.token, {
        method: exists ? 'PATCH' : 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(body),
      });
      if (!Array.isArray(rows) || rows.length !== 1 || rows[0].tenant_id !== ctx.bot.tenant_id || rows[0].bot_id !== ctx.bot.id) fail('ACCESS_DENIED', 403);
      return rows[0];
    },
    async readAvatar({ request, botId }) {
      const ctx = await context(request, botId);
      const profile = await profileFor(ctx);
      if (!profile || profile.kill_switch_engaged !== false || ctx.bot.enabled !== true ||
          !['2.5d-photo', '3d-model'].includes(profile.avatar_mode) || !UUID.test(profile.avatar_consent_id ?? '')) fail('AVATAR_UNAVAILABLE', 403);
      const rows = await json(`/rest/v1/media_voice_consents?id=eq.${profile.avatar_consent_id}&bot_id=eq.${ctx.bot.id}&tenant_id=eq.${ctx.bot.tenant_id}&select=*`, ctx.token);
      const consent = Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
      const now = Date.now();
      if (!consent || consent.tenant_id !== ctx.bot.tenant_id || consent.bot_id !== ctx.bot.id ||
          consent.status !== 'verified' || consent.purpose !== 'avatar_display' || consent.revoked_at !== null ||
          !UUID.test(consent.verified_by ?? '') || !Number.isFinite(Date.parse(consent.verified_at)) || Date.parse(consent.verified_at) > now ||
          (consent.expires_at !== null && (!Number.isFinite(Date.parse(consent.expires_at)) || Date.parse(consent.expires_at) <= now)) ||
          consent.media_object_path !== profile.avatar_asset_path) fail('CONSENT_REQUIRED', 403);
      const path = consent.media_object_path;
      if (typeof path !== 'string' || !path.startsWith(`${ctx.bot.tenant_id}/${ctx.bot.id}/avatars/`) ||
          path.split('/').some(part => !part || part === '.' || part === '..' || /[%\\?#\u0000-\u001f]/.test(part))) fail('INVALID_ASSET_PATH', 403);
      // Proxy the authenticated object. No signed URL that survives a revoked
      // consent; Storage RLS evaluates the consent again on this request.
      const media = await call(`/storage/v1/object/authenticated/employee-media/${path.split('/').map(encodeURIComponent).join('/')}`, ctx.token);
      const type = media.headers.get('Content-Type')?.split(';')[0];
      if (!['image/jpeg','image/png','image/webp','model/gltf-binary'].includes(type)) fail('INVALID_MEDIA_TYPE', 503);
      return new Response(media.body, { headers: { 'Content-Type': type, 'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" } });
    },
  };
}
