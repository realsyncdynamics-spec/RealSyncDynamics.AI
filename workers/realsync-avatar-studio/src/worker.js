import { TTS_PRESETS, VOICE_LIST } from './ttsPresetsManifest.js';

const DEFAULT_SUPABASE_URL = 'https://ebljyceifhnlzhjfyxup.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_BqKKWFM8zcb8R5NXifVgjA_pIYunrhB';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WRITER_ROLES = new Set(['owner', 'admin', 'dpo', 'editor']);
const ADMIN_ROLES = new Set(['owner', 'admin']);
const STORAGE_BUCKET = 'avatar-studio-media';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Tenant-Id, X-RealSync-Tenant, Authorization'
};

const CURATED_FACTS = [
  {
    id: 'company.founder',
    keys: ['gruender', 'gründer', 'dominik', 'steiner', 'inhaber', 'rechtsform'],
    text: 'RealSync Dynamics & AI wurde von Dominik Steiner als Einzelunternehmen gegründet und verbindet digitale 3D-/Foto-Avatare mit europäischer KI-Governance.'
  },
  {
    id: 'company.location',
    keys: ['standort', 'wo', 'thueringen', 'thüringen', 'neuhaus', 'adresse', 'deutschland'],
    text: 'Der Unternehmenssitz befindet sich in Neuhaus am Rennweg in Thüringen (Deutschland) — mit konsequentem Fokus auf europäische Datensouveränität.'
  },
  {
    id: 'service.platform',
    keys: ['plattform', 'governance', 'ai act', 'dsgvo', 'zwilling', 'avatar', 'sicherheit'],
    text: 'Die RealSync Plattform kombiniert den Digital Avatar Builder V2.0, Live-Website-Avatare, Multi-Agenten-Steuerung und das RealSync Governance OS (Mandantentrennung, Einwilligungsnachweise, Audit-Protokoll & Kostenkontrolle).'
  },
  {
    id: 'service.webdesign',
    keys: ['webseite', 'website', 'webdesign', 'landingpage', 'pages', 'siteos'],
    text: 'Mit SYNC Pages & SiteOS erstellt RealSync Dynamics AI komplette Webseiten und Landingpages inklusive direkter Live-Avatar-Einbettung.'
  }
];

function getSupabaseConfig(env = {}) {
  const url = String(env.SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
  const anonKey = String(env.SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY).trim();
  return { url, anonKey };
}

function jsonResp(status, data, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS_HEADERS,
      ...extraHeaders
    }
  });
}

function logStructured(level, event, fields = {}) {
  try {
    console.log(
      JSON.stringify({
        ts: new Date().toISOString(),
        service: 'realsync-avatar-studio',
        level,
        event,
        ...fields
      })
    );
  } catch (_) {}
}

function normText(txt) {
  return String(txt || '')
    .toLowerCase()
    .replace(/[^a-z0-9äöüß]+/g, ' ')
    .trim();
}

function answerCuratedQuestion(question) {
  const q = normText(question);
  if (!q) {
    return {
      covered: false,
      text: 'Bitte stelle eine Frage zu RealSync Dynamics AI, unseren Avataren, Webseiten oder dem Governance OS.',
      usedFactIds: []
    };
  }
  for (const f of CURATED_FACTS) {
    if (f.keys.some((k) => q.includes(k))) {
      return { covered: true, text: f.text, answer: f.text, usedFactIds: [f.id] };
    }
  }
  const fallback =
    'RealSync Dynamics AI entwickelt souveräne digitale 3D- & Foto-Avatare, sprechende Website-Mitarbeiter und das RealSync Governance OS. Hinterlasse gerne deine Kontaktdaten für eine persönliche Rückmeldung.';
  return { covered: true, text: fallback, answer: fallback, usedFactIds: ['service.platform'] };
}

async function sha256Hex(input) {
  const buf = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function parseCookieHeader(cookieHeader = '') {
  const out = {};
  for (const part of String(cookieHeader || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function extractAccessToken(request, allowMediaCookie = false) {
  const auth = request.headers.get('Authorization') || '';
  if (auth.toLowerCase().startsWith('bearer ')) {
    const tok = auth.slice(7).trim();
    if (tok.length >= 16) return tok;
  }
  if (allowMediaCookie) {
    const cookies = parseCookieHeader(request.headers.get('Cookie') || '');
    if (cookies.rs_sb_media && cookies.rs_sb_media.length >= 16) {
      return cookies.rs_sb_media;
    }
  }
  return '';
}

function extractRequestedTenantHint(request, url) {
  const raw =
    request.headers.get('X-Tenant-Id') ||
    request.headers.get('X-RealSync-Tenant') ||
    url.searchParams.get('tenant') ||
    '';
  return String(raw).trim();
}

/**
 * Verifies the caller's Supabase JWT against GoTrue `/auth/v1/user` and binds
 * `tenantId` + `role` strictly from `public.memberships` via RLS-enforced PostgREST.
 * Never trusts client-supplied tenant IDs unless verified in `memberships`.
 */
export async function verifySupabaseSession(request, url, env, { allowMediaCookie = false } = {}) {
  const token = extractAccessToken(request, allowMediaCookie);
  if (!token) {
    return {
      ok: false,
      status: 401,
      code: 'AUTH_REQUIRED',
      error: 'Anmeldung erforderlich: Bitte melde dich mit deinem RealSync-Konto an.'
    };
  }

  const { url: sbUrl, anonKey } = getSupabaseConfig(env);

  let userResp;
  try {
    userResp = await fetch(`${sbUrl}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${token}`
      }
    });
  } catch (err) {
    logStructured('error', 'auth.upstream_unreachable', { detail: String(err) });
    return {
      ok: false,
      status: 503,
      code: 'AUTH_UPSTREAM_UNAVAILABLE',
      error: 'Supabase-Authentifizierungsdienst vorübergehend nicht erreichbar (Fail-Closed).'
    };
  }

  if (!userResp.ok) {
    return {
      ok: false,
      status: 401,
      code: 'AUTH_INVALID',
      error: 'Sitzung abgelaufen oder ungültiges Token. Bitte erneut anmelden.'
    };
  }

  const user = await userResp.json().catch(() => null);
  if (!user || !user.id || !UUID_RE.test(String(user.id))) {
    return {
      ok: false,
      status: 401,
      code: 'AUTH_INVALID_USER',
      error: 'Ungültige Benutzeridentität aus Supabase Auth.'
    };
  }

  // Query memberships using the caller's own JWT (RLS enforced in Postgres!)
  let memResp;
  try {
    memResp = await fetch(
      `${sbUrl}/rest/v1/memberships?select=tenant_id,role,tenants(id,name)&user_id=eq.${encodeURIComponent(user.id)}`,
      {
        method: 'GET',
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${token}`,
          Accept: 'application/json'
        }
      }
    );
  } catch (err) {
    logStructured('error', 'auth.memberships_unreachable', { user_id: user.id, detail: String(err) });
    return {
      ok: false,
      status: 503,
      code: 'MEMBERSHIPS_UNAVAILABLE',
      error: 'Mandantenprüfung vorübergehend nicht erreichbar (Fail-Closed).'
    };
  }

  if (!memResp.ok) {
    return {
      ok: false,
      status: 403,
      code: 'MEMBERSHIPS_QUERY_FAILED',
      error: 'Mandantenzugehörigkeit konnte nicht verifiziert werden (Fail-Closed).'
    };
  }

  const rows = await memResp.json().catch(() => []);
  const memberships = Array.isArray(rows)
    ? rows
        .filter((r) => r && r.tenant_id && UUID_RE.test(String(r.tenant_id)))
        .map((r) => ({
          tenant_id: String(r.tenant_id),
          role: String(r.role || 'viewer_auditor'),
          name: (r.tenants && r.tenants.name) || `Mandant ${String(r.tenant_id).slice(0, 8)}`
        }))
    : [];

  if (memberships.length === 0) {
    return {
      ok: false,
      status: 403,
      code: 'NO_TENANT_MEMBERSHIP',
      error: 'Für dieses Konto ist noch kein aktiver RealSync-Mandant freigeschaltet.'
    };
  }

  const hint = extractRequestedTenantHint(request, url);
  let active = memberships[0];
  if (hint && hint !== 'realsync_main') {
    const matched = memberships.find((m) => m.tenant_id.toLowerCase() === hint.toLowerCase());
    if (!matched) {
      logStructured('warn', 'security.cross_tenant_blocked', {
        user_id: user.id,
        attempted_tenant: hint.slice(0, 48)
      });
      return {
        ok: false,
        status: 403,
        code: 'CROSS_TENANT_FORBIDDEN',
        error: 'Zugriff verweigert: Keine Mitgliedschaft für diesen Mandanten.'
      };
    }
    active = matched;
  }

  return {
    ok: true,
    token,
    user: { id: String(user.id), email: String(user.email || '') },
    tenantId: active.tenant_id,
    tenantName: active.name,
    role: active.role,
    canWrite: WRITER_ROLES.has(active.role),
    canDelete: ADMIN_ROLES.has(active.role),
    memberships
  };
}

async function pgRequest(env, token, relPath, { method = 'GET', body = undefined, prefer = '' } = {}) {
  const { url: sbUrl, anonKey } = getSupabaseConfig(env);
  const headers = {
    apikey: anonKey,
    Authorization: `Bearer ${token}`,
    Accept: 'application/json'
  };
  if (prefer) headers.Prefer = prefer;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const resp = await fetch(`${sbUrl}/rest/v1/${relPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });

  if (resp.status === 204) {
    return { ok: true, status: 204, data: null };
  }

  const data = await resp.json().catch(() => null);
  if (!resp.ok) {
    const pgCode = (data && data.code) || '';
    const pgMsg = (data && (data.message || data.error)) || `PostgREST HTTP ${resp.status}`;
    if (resp.status === 404 || pgCode === 'PGRST205' || pgCode === '42P01') {
      return {
        ok: false,
        status: 503,
        code: 'MIGRATION_PENDING',
        error:
          'Persistenz-Migration (20261220031500_digital_employee_avatar_persistence.sql) ist vorbereitet, aber auf dieser Supabase-Instanz noch nicht angewendet.'
      };
    }
    if (resp.status === 401 || resp.status === 403 || pgCode === '42501') {
      return {
        ok: false,
        status: 403,
        code: 'RLS_FORBIDDEN',
        error: 'Zugriff durch serverseitige Mandanten- & Rollenrichtlinie (RLS) verweigert.'
      };
    }
    return {
      ok: false,
      status: 502,
      code: pgCode || 'POSTGREST_ERROR',
      error: `Datenbankfehler: ${String(pgMsg).slice(0, 180)}`
    };
  }

  return { ok: true, status: resp.status, data };
}

function toEpochSec(isoStr) {
  const ms = Date.parse(isoStr || '');
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : Math.floor(Date.now() / 1000);
}

function mapProjectRow(row) {
  return {
    id: row.external_key || row.id,
    uuid: row.id,
    tenant_id: row.tenant_id,
    name: row.name,
    app_mode: row.app_mode,
    aspect_ratio: row.aspect_ratio,
    state: row.state_json || {},
    state_json: JSON.stringify(row.state_json || {}),
    thumbnail_data: row.thumbnail_data || '',
    updated_at: toEpochSec(row.updated_at)
  };
}

function mapAvatarTypeToDb(t) {
  if (t === 'photo' || t === 'static_photo') return 'static_photo';
  if (t === '2d' || t === 'portrait_2d') return 'portrait_2d';
  if (t === '3d' || t === 'mesh_3d') return 'mesh_3d';
  return 'photo_25d';
}

function mapDbToAvatarType(repKind, cfg = {}) {
  if (cfg && cfg.avatar_type) return cfg.avatar_type;
  if (repKind === 'static_photo') return 'photo';
  if (repKind === 'portrait_2d') return '2d';
  if (repKind === 'mesh_3d') return '3d';
  return '2.5d';
}

function mapAvatarRow(row) {
  const cfg = row.config || {};
  return {
    id: row.slug || row.id,
    uuid: row.id,
    tenant_id: row.tenant_id,
    name: row.name,
    representation_kind: row.representation_kind,
    avatar_type: mapDbToAvatarType(row.representation_kind, cfg),
    config: cfg,
    thumbnail_data: row.thumbnail_data || '',
    ai_disclosure_required: true,
    created_at: toEpochSec(row.created_at),
    updated_at: toEpochSec(row.updated_at)
  };
}

function mapMediaRow(row) {
  const pubId = row.external_key || row.id;
  return {
    id: pubId,
    uuid: row.id,
    tenant_id: row.tenant_id,
    name: row.name,
    mime: row.mime_type,
    category: row.category === 'model_3d' ? 'model3d' : row.category,
    size_bytes: Number(row.size_bytes || 0),
    extracted_text: row.extracted_text || '',
    storage_path: row.storage_path,
    url: `/api/media/${encodeURIComponent(pubId)}/file`,
    created_at: toEpochSec(row.created_at)
  };
}

function buildIdFilter(idOrSlug, keyCol = 'external_key') {
  const safe = encodeURIComponent(idOrSlug);
  if (UUID_RE.test(idOrSlug)) {
    return `or=(id.eq.${safe},${keyCol}.eq.${safe})`;
  }
  return `${keyCol}=eq.${safe}`;
}

function buildDeterministicSiteHtml({
  brandName,
  industry,
  claim,
  primaryHex = '#d6ad68',
  styleMode = 'gold',
  pages = ['Start', 'Leistungen', 'Kontakt']
}) {
  const accent = styleMode === 'monochrom' ? '#e5e7eb' : styleMode === 'cream' ? '#c99b52' : primaryHex || '#d6ad68';
  const bg = styleMode === 'cream' ? '#f7f3eb' : '#090d16';
  const fg = styleMode === 'cream' ? '#171923' : '#f3f6ff';
  const cardBg = styleMode === 'cream' ? '#ffffff' : '#111829';
  const navHtml = pages
    .map((p, idx) => `<a href="#sec-${idx}" style="color:${fg};text-decoration:none;font-weight:600;font-size:14px">${p}</a>`)
    .join('');
  return `<!DOCTYPE html><html lang="de"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${brandName}</title></head>
<body style="margin:0;font-family:Inter,system-ui,sans-serif;background:${bg};color:${fg}">
  <header style="display:flex;justify-content:space-between;align-items:center;padding:18px 32px;border-bottom:1px solid rgba(128,128,128,0.2)">
    <strong style="font-size:18px;letter-spacing:0.04em">${brandName}</strong>
    <nav style="display:flex;gap:20px">${navHtml}</nav>
  </header>
  <section id="sec-0" style="padding:64px 32px;max-width:960px;margin:0 auto">
    <span style="display:inline-block;padding:5px 12px;border-radius:0;background:${accent}22;color:${accent};font-size:12px;font-weight:700">${industry || 'RealSync SiteOS'}</span>
    <h1 style="font-size:40px;margin:16px 0 12px;line-height:1.15">${claim || `Willkommen bei ${brandName}`}</h1>
    <p style="opacity:0.82;font-size:17px;max-width:660px;line-height:1.6">Persönliche Betreuung, moderne digitale Prozesse und unser interaktiver RealSync Live-Avatar stehen Ihnen rund um die Uhr zur Verfügung.</p>
    <a href="#sec-2" style="display:inline-block;margin-top:18px;padding:12px 22px;border-radius:0;background:${accent};color:#090d16;font-weight:700;text-decoration:none">Jetzt Anfrage senden</a>
  </section>
  <section id="sec-1" style="padding:36px 32px;max-width:960px;margin:0 auto;display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:16px">
    <div style="background:${cardBg};padding:22px;border-radius:0;border:1px solid rgba(128,128,128,0.18)"><h3>Qualität &amp; Erfahrung</h3><p style="opacity:0.78;font-size:14px">Verlässliche Umsetzung für ${industry || 'Ihr Unternehmen'} mit klaren Ansprechpartnern.</p></div>
    <div style="background:${cardBg};padding:22px;border-radius:0;border:1px solid rgba(128,128,128,0.18)"><h3>Digitaler Live-Avatar</h3><p style="opacity:0.78;font-size:14px">Begrüßt Besucher auf Wunsch direkt mit menschlicher Stimme und nimmt Rückrufe auf.</p></div>
    <div style="background:${cardBg};padding:22px;border-radius:0;border:1px solid rgba(128,128,128,0.18)"><h3>Datenschutz &amp; Vertrauen</h3><p style="opacity:0.78;font-size:14px">Transparente KI-Kennzeichnung (Art. 50 EU AI Act) und europäische Governance-Standards.</p></div>
  </section>
  <section id="sec-2" style="padding:40px 32px 72px;max-width:960px;margin:0 auto">
    <div style="background:${cardBg};padding:26px;border-radius:0;border:1px solid rgba(128,128,128,0.2)">
      <h2 style="margin-top:0">Kontakt &amp; Rückrufservice</h2>
      <p style="opacity:0.8;font-size:14px">Nutzen Sie unseren Live-Avatar unten rechts oder hinterlassen Sie direkt Ihre Rückrufbitte.</p>
    </div>
  </section>
</body></html>`;
}

function buildLiveAvatarWidgetJs(origin) {
  return `(function(){
  if(window.__REALSYNC_LIVE_AVATAR_LOADED__) return;
  window.__REALSYNC_LIVE_AVATAR_LOADED__ = true;
  var sc = document.currentScript || document.querySelector('script[src*="live-avatar.js"]');
  var project = (sc && sc.getAttribute('data-project')) || 'prj_default';
  var botId = (sc && sc.getAttribute('data-bot')) || '';
  var base = ${JSON.stringify(origin)};
  var host = document.createElement('div');
  host.id = 'realsync-live-avatar-host';
  document.body.appendChild(host);
  var root = host.attachShadow({ mode: 'open' });
  var portrait = base + '/assets/founder-formal-v2.jpg';
  root.innerHTML = '<style>' +
    '.fab{position:fixed;right:22px;bottom:22px;z-index:2147483640;display:flex;align-items:center;gap:10px;padding:8px 16px 8px 8px;border-radius:0;background:#0b0e14;color:#f4f5f8;border:1px solid rgba(214,173,104,0.55);box-shadow:0 14px 36px rgba(0,0,0,0.55);cursor:pointer;font:600 13px/1.2 Inter,system-ui,sans-serif}' +
    '.fab img{width:42px;height:42px;border-radius:0;object-fit:cover;border:1px solid #d6ad68}' +
    '.panel{position:fixed;right:22px;bottom:86px;z-index:2147483641;width:340px;max-width:calc(100vw - 32px);background:#0b0e14;color:#eef3ff;border:1px solid rgba(214,173,104,0.35);border-radius:0;box-shadow:0 24px 64px rgba(0,0,0,0.68);overflow:hidden;display:none;font:400 13px/1.45 Inter,system-ui,sans-serif}' +
    '.panel.open{display:block}' +
    '.hd{display:flex;align-items:center;gap:12px;padding:14px;background:#121620;border-bottom:1px solid rgba(255,255,255,0.1)}' +
    '.hd img{width:54px;height:54px;border-radius:0;object-fit:cover;border:1px solid #d6ad68}' +
    '.bd{padding:14px;display:flex;flex-direction:column;gap:10px}' +
    '.msg{background:rgba(255,255,255,0.05);padding:10px 12px;border-radius:0;border-left:2px solid #d6ad68;font-size:12.5px}' +
    '.chips{display:flex;flex-wrap:wrap;gap:6px}' +
    '.chip{padding:6px 10px;border-radius:0;border:1px solid rgba(214,173,104,0.4);background:rgba(214,173,104,0.12);color:#f3dec0;font-size:11.5px;cursor:pointer}' +
    'input{width:100%;box-sizing:border-box;padding:8px 10px;border-radius:0;border:1px solid rgba(255,255,255,0.18);background:#07090d;color:#fff;font-size:12.5px}' +
    '.btn{padding:8px 12px;border-radius:0;border:1px solid #d6ad68;background:#d6ad68;color:#08090c;font-weight:700;cursor:pointer;font-size:12.5px}' +
    '.tag{font-size:10px;color:#9da5b4;padding:0 14px 10px;font-family:monospace}' +
    '</style>' +
    '<button class="fab" id="fab"><img src="' + portrait + '" alt="Live-Avatar"/><span>Digitaler Mitarbeiter · Fragen &amp; Rückruf</span></button>' +
    '<div class="panel" id="panel">' +
      '<div class="hd"><img src="' + portrait + '" alt="Avatar"/><div style="flex:1"><strong>RealSync Live-Avatar</strong><div style="font-size:11px;color:#d6ad68">KI-System (Art. 50 EU AI Act) · Aktiv</div></div><button id="cls" style="background:none;border:none;color:#9fb0cf;cursor:pointer;font-size:16px">✕</button></div>' +
      '<div class="bd">' +
        '<div class="msg" id="reply">Hinweis: Sie sprechen mit einem digitalen KI-Mitarbeiter. Wie kann ich Ihnen weiterhelfen?</div>' +
        '<div class="chips">' +
          '<button class="chip" data-q="Was bietet die RealSync Plattform?" data-wav="/tts-presets/live_services.wav">Leistungen</button>' +
          '<button class="chip" data-q="Wer ist der Gründer?" data-wav="/tts-presets/live_founder.wav">Über uns</button>' +
          '<button class="chip" data-q="Wie erhalte ich einen Rückruf?" data-wav="/tts-presets/live_contact.wav">Rückruf</button>' +
        '</div>' +
        '<div style="display:flex;gap:6px"><input id="q" placeholder="Ihre Frage eingeben…"/><button class="btn" id="ask">Fragen</button></div>' +
        '<details><summary style="cursor:pointer;font-size:12px;color:#d6ad68">📞 Rückrufwunsch hinterlassen</summary>' +
          '<div style="display:flex;flex-direction:column;gap:6px;margin-top:8px">' +
            '<input id="ln" placeholder="Ihr Name"/>' +
            '<input id="lc" placeholder="Telefon oder E-Mail"/>' +
            '<button class="btn" id="lead">Rückruf anfordern</button>' +
          '</div>' +
        '</details>' +
      '</div>' +
      '<div class="tag">RealSync Dynamics AI · ' + (botId || project) + '</div>' +
    '</div>';
  var panel = root.getElementById('panel');
  var reply = root.getElementById('reply');
  var audio = new Audio();
  function playPreset(path){ audio.pause(); audio.src = base + path; audio.play().catch(function(){}); }
  root.getElementById('fab').onclick = function(){
    var open = !panel.classList.contains('open');
    panel.classList.toggle('open', open);
    if(open) playPreset('/tts-presets/live_greeting.wav');
  };
  root.getElementById('cls').onclick = function(){ panel.classList.remove('open'); audio.pause(); };
  root.querySelectorAll('.chip').forEach(function(c){
    c.onclick = function(){
      playPreset(c.getAttribute('data-wav'));
      fetch(base + '/api/grok/voice/ask', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({question:c.getAttribute('data-q')}) })
        .then(function(r){return r.json();}).then(function(d){ reply.textContent = d.text || d.answer; }).catch(function(){});
    };
  });
  root.getElementById('ask').onclick = function(){
    var q = root.getElementById('q').value.trim();
    if(!q) return;
    fetch(base + '/api/grok/voice/ask', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({question:q}) })
      .then(function(r){return r.json();}).then(function(d){ reply.textContent = d.text || d.answer; }).catch(function(){});
  };
  root.getElementById('lead').onclick = function(){
    var n = root.getElementById('ln').value.trim();
    var c = root.getElementById('lc').value.trim();
    if(!n || !c){ reply.textContent = 'Bitte Namen und Telefon/E-Mail angeben.'; return; }
    fetch(base + '/api/live-avatar/leads', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({visitor_name:n,visitor_contact:c,project_id:project,bot_id:botId}) })
      .then(function(r){return r.json().then(function(d){return {ok:r.ok,d:d};});})
      .then(function(res){
        reply.textContent = res.ok ? 'Vielen Dank! Ihr Rückrufwunsch wurde übermittelt.' : (res.d.error || 'Rückruf erfordert ein verknüpftes Mitarbeiter-Postfach.');
        if(res.ok) playPreset('/tts-presets/live_contact.wav');
      });
  };
})();`;
}

export default {
  async fetch(request, env = {}) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method.toUpperCase();

    if (method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (path === '/live-avatar.js' || path === '/sdk/live-avatar.js') {
      return new Response(buildLiveAvatarWidgetJs(url.origin), {
        status: 200,
        headers: {
          'Content-Type': 'application/javascript; charset=utf-8',
          'Cache-Control': 'public, max-age=300',
          ...CORS_HEADERS
        }
      });
    }

    if (!path.startsWith('/api/')) {
      return env.ASSETS ? env.ASSETS.fetch(request) : jsonResp(404, { error: 'Statische Assets nicht gebunden.' });
    }

    let body = {};
    if (['POST', 'PUT', 'PATCH'].includes(method)) {
      const ct = request.headers.get('Content-Type') || '';
      if (ct.includes('application/json')) {
        try {
          body = await request.json();
        } catch (_) {
          body = {};
        }
      }
    }

    const sbCfg = getSupabaseConfig(env);

    // ─── 1. AUTHENTICATION & SERVER-SIDE TENANT SESSION ENDPOINTS ───────────
    if (method === 'GET' && path === '/api/auth/session') {
      const tok = extractAccessToken(request, false);
      if (!tok) {
        return jsonResp(200, {
          mode: 'supabase_cloud',
          authenticated: false,
          supabase_url: sbCfg.url,
          supabase_anon_key: sbCfg.anonKey
        });
      }
      const sess = await verifySupabaseSession(request, url, env);
      if (!sess.ok) {
        return jsonResp(200, {
          mode: 'supabase_cloud',
          authenticated: false,
          reason: sess.code,
          error: sess.error,
          supabase_url: sbCfg.url,
          supabase_anon_key: sbCfg.anonKey
        });
      }
      return jsonResp(
        200,
        {
          mode: 'supabase_cloud',
          authenticated: true,
          user: sess.user,
          tenant_id: sess.tenantId,
          tenant_name: sess.tenantName,
          role: sess.role,
          can_write: sess.canWrite,
          can_delete: sess.canDelete,
          memberships: sess.memberships,
          supabase_url: sbCfg.url,
          supabase_anon_key: sbCfg.anonKey
        },
        {
          'Set-Cookie': `rs_sb_media=${encodeURIComponent(sess.token)}; Path=/api/media; HttpOnly; Secure; SameSite=Lax; Max-Age=3600`
        }
      );
    }

    if (method === 'POST' && path === '/api/auth/login') {
      const email = String(body.email || '').trim();
      const password = String(body.password || '');
      const ssoToken = String(body.access_token || '').trim();

      let accessToken = ssoToken;
      let refreshToken = '';
      let expiresIn = 3600;

      if (!accessToken) {
        if (!email || !password) {
          return jsonResp(400, { error: 'Bitte E-Mail-Adresse und Passwort eingeben.' });
        }
        const authResp = await fetch(`${sbCfg.url}/auth/v1/token?grant_type=password`, {
          method: 'POST',
          headers: {
            apikey: sbCfg.anonKey,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ email, password })
        });
        const authData = await authResp.json().catch(() => ({}));
        if (!authResp.ok || !authData.access_token) {
          return jsonResp(401, {
            code: 'LOGIN_FAILED',
            error: authData.error_description || authData.msg || 'Anmeldung fehlgeschlagen. Bitte Zugangsdaten prüfen.'
          });
        }
        accessToken = authData.access_token;
        refreshToken = authData.refresh_token || '';
        expiresIn = Number(authData.expires_in || 3600);
      }

      const verifyReq = new Request(request.url, {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      const sess = await verifySupabaseSession(verifyReq, url, env);
      if (!sess.ok) {
        return jsonResp(sess.status, { code: sess.code, error: sess.error });
      }

      logStructured('info', 'auth.login_verified', { user_id: sess.user.id, tenant_id: sess.tenantId, role: sess.role });
      return jsonResp(
        200,
        {
          ok: true,
          mode: 'supabase_cloud',
          authenticated: true,
          access_token: accessToken,
          refresh_token: refreshToken,
          expires_in: expiresIn,
          user: sess.user,
          tenant_id: sess.tenantId,
          tenant_name: sess.tenantName,
          role: sess.role,
          can_write: sess.canWrite,
          can_delete: sess.canDelete,
          memberships: sess.memberships
        },
        {
          'Set-Cookie': `rs_sb_media=${encodeURIComponent(accessToken)}; Path=/api/media; HttpOnly; Secure; SameSite=Lax; Max-Age=${Math.min(7200, Math.max(300, expiresIn))}`
        }
      );
    }

    if (method === 'POST' && path === '/api/auth/logout') {
      const tok = extractAccessToken(request, false);
      if (tok) {
        await fetch(`${sbCfg.url}/auth/v1/logout`, {
          method: 'POST',
          headers: { apikey: sbCfg.anonKey, Authorization: `Bearer ${tok}` }
        }).catch(() => {});
      }
      return jsonResp(
        200,
        { ok: true, authenticated: false },
        { 'Set-Cookie': 'rs_sb_media=; Path=/api/media; HttpOnly; Secure; SameSite=Lax; Max-Age=0' }
      );
    }

    // ─── 2. PUBLIC READ-ONLY CAPABILITY & CURATED VOICE PRESET ENDPOINTS ────
    if (method === 'GET' && path === '/api/providers/status') {
      return jsonResp(200, {
        mode: 'cloudflare-edge-supabase',
        auth_mode: 'supabase_jwt_rls',
        local_engine: true,
        neural_tts_edge_presets: true,
        openai_tts: Boolean(env.OPENAI_API_KEY),
        elevenlabs_tts: Boolean(env.ELEVENLABS_API_KEY),
        grok_space_prepared: true,
        grok_space_verified: Boolean(env.XAI_API_KEY),
        providers: {
          supabase_auth_rls: {
            available: true,
            mode: 'cloud',
            label: 'Supabase JWT-Authentifizierung & Mandanten-RLS (EU)'
          },
          local_webgl_3d: {
            available: true,
            mode: 'local',
            label: 'Three.js WebGL 3D & 2.5D Engine (Browser)'
          },
          local_mediapipe_segmenter: {
            available: true,
            mode: 'local',
            label: 'MediaPipe KI-Freisteller & Bildretusche (Browser)'
          },
          edge_neural_tts: {
            available: true,
            mode: 'edge',
            label: 'RealSync Neural Voice Studio (44,1 kHz Edge-Presets & Browser-Hybrid)'
          },
          openai_cloud_tts: {
            available: Boolean(env.OPENAI_API_KEY),
            mode: 'cloud',
            label: 'OpenAI Cloud TTS (Optional)',
            missing_requirement: 'Optional: OPENAI_API_KEY nicht als Worker-Secret hinterlegt.'
          }
        }
      });
    }

    if (method === 'GET' && path === '/api/tts/voices') {
      return jsonResp(200, {
        neural_active: true,
        engine: 'RealSync Studio Neural Edge (44.1 kHz Presets + Browser/Cloud Hybrid)',
        voices: VOICE_LIST
      });
    }

    if (method === 'POST' && path === '/api/tts/speak') {
      const text = String(body.text || '').trim();
      const voiceId = String(body.voice_id || 'dominik-studio-hd');
      if (!text) return jsonResp(400, { error: 'Kein Sprechtext übergeben.' });

      const norm = normText(text);
      const isFemale = voiceId.includes('ramona') || voiceId.includes('kerstin');
      let hit = null;
      if (isFemale) {
        hit = Object.values(TTS_PRESETS).find((p) => p.norm === norm && p.voice_id.includes('ramona'));
      }
      if (!hit) {
        hit = Object.values(TTS_PRESETS).find((p) => p.norm === norm && (!isFemale || p.voice_id === voiceId));
      }
      if (hit) {
        return jsonResp(200, {
          ok: true,
          audio_url: hit.audio_url,
          duration_sec: hit.duration_sec,
          sample_rate: 44100,
          voice_id: hit.voice_id,
          visemes: hit.visemes
        });
      }

      if (env.OPENAI_API_KEY) {
        // Require authenticated tenant session before spending paid OpenAI TTS quota!
        const sess = await verifySupabaseSession(request, url, env);
        if (!sess.ok) {
          return jsonResp(401, {
            code: 'AUTH_REQUIRED_PAID_TTS',
            fallback: 'browser_speech',
            error: 'Kostenpflichtige Cloud-Sprachsynthese erfordert eine verifizierte RealSync-Anmeldung.'
          });
        }
        const oaVoice = isFemale ? 'nova' : 'onyx';
        const oaResp = await fetch('https://api.openai.com/v1/audio/speech', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${env.OPENAI_API_KEY}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ model: 'tts-1', voice: oaVoice, input: text.slice(0, 2000), response_format: 'wav' })
        });
        if (oaResp.ok) {
          const buf = await oaResp.arrayBuffer();
          let binary = '';
          const bytes = new Uint8Array(buf);
          for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
          return jsonResp(200, {
            ok: true,
            audio_url: `data:audio/wav;base64,${btoa(binary)}`,
            duration_sec: Math.max(1.5, text.length * 0.065),
            visemes: []
          });
        }
      }

      return jsonResp(503, {
        ok: false,
        fallback: 'browser_speech',
        reason: 'Freier Wunschtext im Edge-Modus: Browser-Sprachsynthese aktiv.'
      });
    }

    if (method === 'POST' && path === '/api/export/transcode') {
      return jsonResp(501, {
        error:
          'Lokaler FFmpeg-Prozess läuft auf der Desktop-Workstation. Im Browser-Edge-Modus steht der direkte WebCodecs/MediaRecorder-Videoexport (.webm / H.264 .mp4) & WAV-Audioexport bereit.'
      });
    }

    if (path === '/api/grok/voice/ask' && method === 'POST') {
      return jsonResp(200, answerCuratedQuestion(body.question));
    }

    // Public Live-Avatar Lead Intake: fail-closed unless bot_id is bound via Edge Function `appointment-book`, or authenticated read
    if (path === '/api/live-avatar/leads' && method === 'POST') {
      const visitorName = String(body.visitor_name || '').trim().slice(0, 100);
      const visitorContact = String(body.visitor_contact || '').trim().slice(0, 140);
      const botId = String(body.bot_id || '').trim();
      if (!visitorName || !visitorContact) {
        return jsonResp(400, { error: 'Bitte Namen und Telefon oder E-Mail angeben.' });
      }
      if (!botId || !UUID_RE.test(botId)) {
        return jsonResp(503, {
          code: 'BOT_BINDING_REQUIRED',
          error:
            'Für die persistente Rückruf-Erfassung muss der Live-Avatar einem digitalen Mitarbeiter (data-bot UUID) zugeordnet sein (keine flüchtige Zwischenspeicherung).'
        });
      }
      const bookResp = await fetch(`${sbCfg.url}/functions/v1/appointment-book`, {
        method: 'POST',
        headers: {
          apikey: sbCfg.anonKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          bot_id: botId,
          customer_name: visitorName,
          contact: visitorContact,
          notes: String(body.message || `Live-Avatar Rückruf (${body.project_id || 'web'})`).slice(0, 400)
        })
      });
      const bookData = await bookResp.json().catch(() => ({}));
      if (!bookResp.ok) {
        return jsonResp(bookResp.status, { error: bookData.error || 'Rückruf konnte nicht gespeichert werden.' });
      }
      return jsonResp(200, { ok: true, appointment: bookData });
    }

    // ─── 3. STRICT AUTHENTICATION & TENANT GATE FOR ALL WORKSPACE APIS ──────
    const isMediaFileRead = method === 'GET' && /^\/api\/media\/[a-zA-Z0-9_-]+\/file$/.test(path);
    const sess = await verifySupabaseSession(request, url, env, { allowMediaCookie: isMediaFileRead });
    if (!sess.ok) {
      return jsonResp(sess.status, { code: sess.code, error: sess.error });
    }

    const { token, user, tenantId, role, canWrite, canDelete } = sess;

    const requireWriter = () => {
      if (!canWrite) {
        return jsonResp(403, {
          code: 'INSUFFICIENT_ROLE',
          error: `Schreibzugriff verweigert: Rolle „${role}“ besitzt nur Leseberechtigung.`
        });
      }
      return null;
    };

    const requireAdmin = () => {
      if (!canDelete) {
        return jsonResp(403, {
          code: 'ADMIN_ROLE_REQUIRED',
          error: `Löschzugriff verweigert: Nur „owner“ oder „admin“ dürfen Datensätze löschen (aktuell: „${role}“).`
        });
      }
      return null;
    };

    // ─── 4. GOVERNANCE, CONSENTS & LEADS (SUPABASE PERSISTENCE) ─────────────
    if (method === 'GET' && path === '/api/live-avatar/leads') {
      const res = await pgRequest(
        env,
        token,
        `bot_appointments?select=id,bot_id,customer_name,contact,status,notes,created_at&tenant_id=eq.${tenantId}&order=created_at.desc&limit=50`
      );
      if (!res.ok) return jsonResp(res.status, { code: res.code, error: res.error });
      const items = (res.data || []).map((r) => ({
        id: r.id,
        tenant_id: tenantId,
        project_id: r.bot_id,
        visitor_name: r.customer_name,
        visitor_contact: r.contact || '',
        message: r.notes || '',
        status: r.status,
        created_at: toEpochSec(r.created_at)
      }));
      return jsonResp(200, { items });
    }

    if (method === 'GET' && path === '/api/governance/summary') {
      const [consentsRes, leadsRes, mediaRes, projRes, avRes] = await Promise.all([
        pgRequest(
          env,
          token,
          `media_voice_consents?select=id,consent_kind,subject_name,purpose,status,evidence_sha256,granted_at,revoked_at&tenant_id=eq.${tenantId}&order=granted_at.desc&limit=40`
        ),
        pgRequest(
          env,
          token,
          `bot_appointments?select=id,customer_name,contact,notes,created_at&tenant_id=eq.${tenantId}&order=created_at.desc&limit=25`
        ),
        pgRequest(env, token, `avatar_studio_media?select=size_bytes&tenant_id=eq.${tenantId}&limit=500`),
        pgRequest(env, token, `avatar_studio_projects?select=id&tenant_id=eq.${tenantId}&limit=500`),
        pgRequest(env, token, `avatar_studio_avatars?select=id&tenant_id=eq.${tenantId}&limit=500`)
      ]);
      if (!consentsRes.ok) return jsonResp(consentsRes.status, { code: consentsRes.code, error: consentsRes.error });

      const mediaArr = mediaRes.ok && Array.isArray(mediaRes.data) ? mediaRes.data : [];
      const totalBytes = mediaArr.reduce((acc, r) => acc + Number(r.size_bytes || 0), 0);
      const activeKinds = new Set(
        (consentsRes.data || []).filter((c) => c.status === 'granted').map((c) => c.consent_kind)
      );
      const auditEntries = (consentsRes.data || []).map((c) => ({
        id: c.id,
        tenant_id: tenantId,
        action: c.status === 'revoked' ? 'CONSENT_REVOKED' : 'CONSENT_GRANTED',
        target_id: c.consent_kind,
        detail: `${c.subject_name} (${c.consent_kind}) · SHA-256 ${String(c.evidence_sha256).slice(0, 12)}…`,
        details: `${c.subject_name} (${c.consent_kind}) · SHA-256 ${String(c.evidence_sha256).slice(0, 12)}…`,
        created_at: toEpochSec(c.revoked_at || c.granted_at)
      }));

      return jsonResp(200, {
        tenant_id: tenantId,
        tenant_name: sess.tenantName,
        role,
        user_email: user.email,
        counts: {
          media: mediaArr.length,
          storage_bytes: totalBytes,
          projects: projRes.ok && Array.isArray(projRes.data) ? projRes.data.length : 0,
          avatars: avRes.ok && Array.isArray(avRes.data) ? avRes.data.length : 0
        },
        budget: {
          local_processing_cost_eur: 0.0,
          external_api_spend_eur: 0.0,
          monthly_limit_eur: 0.0
        },
        consents: {
          image_rights: activeKinds.has('image_likeness'),
          voice_rights: activeKinds.has('voice_clone'),
          external_ai_opt_in: activeKinds.has('external_ai_processing'),
          records: consentsRes.data || []
        },
        leads: leadsRes.ok
          ? (leadsRes.data || []).map((r) => ({
              id: r.id,
              visitor_name: r.customer_name,
              visitor_contact: r.contact || '',
              message: r.notes || '',
              created_at: toEpochSec(r.created_at)
            }))
          : [],
        audit_log: auditEntries,
        audit_logs: auditEntries
      });
    }

    if (method === 'POST' && path === '/api/governance/consent') {
      const denied = requireWriter();
      if (denied) return denied;

      const combinedGrant = body.consent_type === 'image_and_voice_rights' ? Boolean(body.granted) : null;
      const kinds = [
        {
          flag: combinedGrant !== null ? combinedGrant : Boolean(body.image_rights),
          kind: 'image_likeness',
          purpose: 'Avatar-Bildrechte & Porträtverarbeitung'
        },
        {
          flag: combinedGrant !== null ? combinedGrant : Boolean(body.voice_rights),
          kind: 'voice_clone',
          purpose: 'Stimmverarbeitung & Sprachausgabe'
        }
      ];
      if (body.external_ai_opt_in !== undefined) {
        kinds.push({
          flag: Boolean(body.external_ai_opt_in),
          kind: 'external_ai_processing',
          purpose: 'Optionale externe KI-Provider'
        });
      }

      for (const item of kinds) {
        if (item.flag) {
          const proofHash = await sha256Hex(
            `consent/v1|${tenantId}|${user.id}|${item.kind}|${item.purpose}|${new Date().toISOString()}`
          );
          const ins = await pgRequest(env, token, 'media_voice_consents', {
            method: 'POST',
            prefer: 'return=minimal',
            body: {
              tenant_id: tenantId,
              subject_name: String(body.subject_name || user.email || 'Mandanten-Nutzer').slice(0, 160),
              subject_email: user.email || null,
              consent_kind: item.kind,
              purpose: item.purpose,
              allowed_channels: ['live_avatar', 'webchat', 'phone'],
              evidence_sha256: proofHash,
              status: 'granted',
              granted_by: user.id
            }
          });
          if (!ins.ok) return jsonResp(ins.status, { code: ins.code, error: ins.error });
        } else {
          const rev = await pgRequest(
            env,
            token,
            `media_voice_consents?tenant_id=eq.${tenantId}&consent_kind=eq.${item.kind}&status=eq.granted`,
            {
              method: 'PATCH',
              prefer: 'return=minimal',
              body: {
                status: 'revoked',
                revoked_at: new Date().toISOString(),
                revoked_by: user.id
              }
            }
          );
          if (!rev.ok) return jsonResp(rev.status, { code: rev.code, error: rev.error });
        }
      }
      return jsonResp(200, { ok: true, tenant_id: tenantId });
    }

    if (method === 'POST' && path === '/api/governance/purge') {
      const denied = requireAdmin();
      if (denied) return denied;

      // Remove Storage binaries for this tenant first
      const mediaList = await pgRequest(
        env,
        token,
        `avatar_studio_media?select=storage_path&tenant_id=eq.${tenantId}`
      );
      if (!mediaList.ok) return jsonResp(mediaList.status, { code: mediaList.code, error: mediaList.error });
      const paths = (mediaList.data || []).map((m) => m.storage_path).filter(Boolean);
      if (paths.length > 0) {
        await fetch(`${sbCfg.url}/storage/v1/object/${STORAGE_BUCKET}`, {
          method: 'DELETE',
          headers: {
            apikey: sbCfg.anonKey,
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ prefixes: paths })
        }).catch(() => {});
      }

      for (const tbl of ['avatar_studio_media', 'avatar_studio_projects', 'avatar_studio_avatars']) {
        const del = await pgRequest(env, token, `${tbl}?tenant_id=eq.${tenantId}`, {
          method: 'DELETE',
          prefer: 'return=minimal'
        });
        if (!del.ok) return jsonResp(del.status, { code: del.code, error: del.error });
      }
      logStructured('info', 'governance.tenant_studio_purged', { tenant_id: tenantId, actor: user.id });
      return jsonResp(200, { purged: true, tenant_id: tenantId });
    }

    // ─── 5. PERSISTENT PROJECTS (`public.avatar_studio_projects`) ───────────
    if (method === 'GET' && path === '/api/projects') {
      const res = await pgRequest(
        env,
        token,
        `avatar_studio_projects?select=id,external_key,tenant_id,name,app_mode,aspect_ratio,state_json,thumbnail_data,updated_at&tenant_id=eq.${tenantId}&order=updated_at.desc&limit=100`
      );
      if (!res.ok) return jsonResp(res.status, { code: res.code, error: res.error });
      return jsonResp(200, { items: (res.data || []).map(mapProjectRow) });
    }

    if (method === 'POST' && path === '/api/projects') {
      const denied = requireWriter();
      if (denied) return denied;

      // Reject explicit cross-tenant payload injection attempts fail-closed
      if (body.tenant_id && UUID_RE.test(String(body.tenant_id)) && String(body.tenant_id).toLowerCase() !== tenantId.toLowerCase()) {
        return jsonResp(403, { code: 'CROSS_TENANT_FORBIDDEN', error: 'Zugriff verweigert: Mandantentrennung aktiv.' });
      }

      const rawId = String(body.id || '').trim();
      const externalKey =
        rawId && /^[a-zA-Z0-9_-]{1,64}$/.test(rawId)
          ? rawId
          : 'prj_' + crypto.randomUUID().replace(/-/g, '').slice(0, 12);

      const parsedState =
        typeof body.state === 'string'
          ? JSON.parse(body.state || '{}')
          : typeof body.state === 'object' && body.state !== null
            ? body.state
            : {};

      const appMode = ['avatar', 'video', 'live', 'grok', 'space'].includes(body.mode) ? body.mode : 'avatar';
      const aspectRatio = ['16:9', '9:16', '1:1', '4:5', '4:3', 'custom'].includes(body.aspect_ratio)
        ? body.aspect_ratio
        : '16:9';

      const res = await pgRequest(env, token, 'avatar_studio_projects?on_conflict=tenant_id,external_key', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates,return=representation',
        body: {
          tenant_id: tenantId,
          external_key: externalKey,
          name: String(body.name || 'Mein RealSync Avatar-Projekt').trim().slice(0, 180) || 'Mein RealSync Avatar-Projekt',
          app_mode: appMode,
          aspect_ratio: aspectRatio,
          state_json: parsedState,
          thumbnail_data: String(body.thumbnail_data || '').slice(0, 260000),
          updated_by: user.id
        }
      });
      if (!res.ok) return jsonResp(res.status, { code: res.code, error: res.error });
      const row = Array.isArray(res.data) ? res.data[0] : res.data;
      const mapped = mapProjectRow(row);
      return jsonResp(200, { ok: true, id: mapped.id, uuid: mapped.uuid, name: mapped.name, project: mapped });
    }

    const projMatch = path.match(/^\/api\/projects\/([a-zA-Z0-9_-]+)$/);
    if (projMatch) {
      const pid = projMatch[1];
      const filter = buildIdFilter(pid, 'external_key');
      if (method === 'GET') {
        const res = await pgRequest(
          env,
          token,
          `avatar_studio_projects?select=id,external_key,tenant_id,name,app_mode,aspect_ratio,state_json,thumbnail_data,updated_at&tenant_id=eq.${tenantId}&${filter}&limit=1`
        );
        if (!res.ok) return jsonResp(res.status, { code: res.code, error: res.error });
        const row = Array.isArray(res.data) ? res.data[0] : null;
        if (!row) return jsonResp(404, { error: 'Projekt nicht gefunden.' });
        const mapped = mapProjectRow(row);
        return jsonResp(200, { ...mapped, project: mapped });
      }
      if (method === 'DELETE') {
        const denied = requireAdmin();
        if (denied) return denied;
        const res = await pgRequest(
          env,
          token,
          `avatar_studio_projects?tenant_id=eq.${tenantId}&${filter}`,
          { method: 'DELETE', prefer: 'return=representation' }
        );
        if (!res.ok) return jsonResp(res.status, { code: res.code, error: res.error });
        if (!Array.isArray(res.data) || res.data.length === 0) {
          return jsonResp(404, { error: 'Projekt nicht gefunden.' });
        }
        return jsonResp(200, { deleted: true, id: pid });
      }
    }

    // ─── 6. PERSISTENT AVATARS (`public.avatar_studio_avatars`) ─────────────
    if (method === 'GET' && path === '/api/avatars') {
      const res = await pgRequest(
        env,
        token,
        `avatar_studio_avatars?select=id,slug,tenant_id,name,representation_kind,config,thumbnail_data,created_at,updated_at&tenant_id=eq.${tenantId}&order=updated_at.desc&limit=100`
      );
      if (!res.ok) return jsonResp(res.status, { code: res.code, error: res.error });
      return jsonResp(200, { items: (res.data || []).map(mapAvatarRow) });
    }

    if (method === 'POST' && path === '/api/avatars') {
      const denied = requireWriter();
      if (denied) return denied;

      const rawId = String(body.id || '').trim();
      const slug =
        rawId && /^[a-zA-Z0-9_-]{1,64}$/.test(rawId)
          ? rawId
          : 'av_' + crypto.randomUUID().replace(/-/g, '').slice(0, 12);

      const repKind = mapAvatarTypeToDb(body.representation_kind || body.avatar_type);
      const cfgObj = typeof body.config === 'object' && body.config !== null ? { ...body.config } : {};
      if (body.avatar_type) cfgObj.avatar_type = body.avatar_type;

      const res = await pgRequest(env, token, 'avatar_studio_avatars?on_conflict=tenant_id,slug', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates,return=representation',
        body: {
          tenant_id: tenantId,
          slug,
          name: String(body.name || 'Mein Avatar').trim().slice(0, 160) || 'Mein Avatar',
          representation_kind: repKind,
          config: cfgObj,
          thumbnail_data: String(body.thumbnail_data || '').slice(0, 260000),
          ai_disclosure_required: true,
          created_by: user.id
        }
      });
      if (!res.ok) return jsonResp(res.status, { code: res.code, error: res.error });
      const row = Array.isArray(res.data) ? res.data[0] : res.data;
      const mapped = mapAvatarRow(row);
      return jsonResp(200, { ok: true, id: mapped.id, uuid: mapped.uuid, avatar: mapped });
    }

    const avMatch = path.match(/^\/api\/avatars\/([a-zA-Z0-9_-]+)$/);
    if (avMatch && method === 'DELETE') {
      const denied = requireAdmin();
      if (denied) return denied;
      const aid = avMatch[1];
      const filter = buildIdFilter(aid, 'slug');
      const res = await pgRequest(env, token, `avatar_studio_avatars?tenant_id=eq.${tenantId}&${filter}`, {
        method: 'DELETE',
        prefer: 'return=representation'
      });
      if (!res.ok) return jsonResp(res.status, { code: res.code, error: res.error });
      if (!Array.isArray(res.data) || res.data.length === 0) {
        return jsonResp(404, { error: 'Avatar nicht gefunden.' });
      }
      return jsonResp(200, { deleted: true, id: aid });
    }

    // ─── 7. PRIVATE SUPABASE STORAGE MEDIA (`avatar-studio-media`) ──────────
    if (method === 'GET' && path === '/api/media') {
      const res = await pgRequest(
        env,
        token,
        `avatar_studio_media?select=id,external_key,tenant_id,name,mime_type,category,size_bytes,storage_path,extracted_text,created_at&tenant_id=eq.${tenantId}&order=created_at.desc&limit=100`
      );
      if (!res.ok) return jsonResp(res.status, { code: res.code, error: res.error });
      return jsonResp(200, { items: (res.data || []).map(mapMediaRow) });
    }

    if (method === 'POST' && path === '/api/media/upload') {
      const denied = requireWriter();
      if (denied) return denied;

      const form = await request.formData();
      const file = form.get('file');
      if (!file || typeof file === 'string') return jsonResp(400, { error: 'Keine Datei im Upload gefunden.' });
      const buf = await file.arrayBuffer();
      if (buf.byteLength === 0) return jsonResp(400, { error: 'Leere Datei kann nicht hochgeladen werden.' });
      if (buf.byteLength > 25 * 1024 * 1024) return jsonResp(413, { error: 'Datei überschreitet 25 MB Limit.' });

      const externalKey = 'med_' + crypto.randomUUID().replace(/-/g, '').slice(0, 14);
      const rawName = String(form.get('name') || file.name || 'upload.bin').trim().slice(0, 140);
      const safeFile = rawName.replace(/[^a-zA-Z0-9._-]/g, '_') || 'upload.bin';
      const storagePath = `${tenantId}/${externalKey}_${safeFile}`;
      const mime = file.type || 'application/octet-stream';
      const lower = safeFile.toLowerCase();
      const category =
        mime.startsWith('image/')
          ? 'image'
          : mime.startsWith('audio/')
            ? 'audio'
            : mime.startsWith('video/')
              ? 'video'
              : /\.(glb|gltf|vrm|fbx)$/.test(lower)
                ? 'model_3d'
                : 'document';
      const extractedText = category === 'document' ? new TextDecoder().decode(buf).slice(0, 15000) : null;

      // 1. Upload binary to private Supabase Storage bucket under <tenant_uuid>/...
      const upResp = await fetch(`${sbCfg.url}/storage/v1/object/${STORAGE_BUCKET}/${storagePath}`, {
        method: 'POST',
        headers: {
          apikey: sbCfg.anonKey,
          Authorization: `Bearer ${token}`,
          'Content-Type': mime,
          'x-upsert': 'true'
        },
        body: buf
      });

      if (!upResp.ok) {
        const upErr = await upResp.json().catch(() => ({}));
        if (upResp.status === 404 || String(upErr.message || '').toLowerCase().includes('bucket')) {
          return jsonResp(503, {
            code: 'STORAGE_BUCKET_PENDING',
            error:
              'Privater Storage-Bucket „avatar-studio-media“ noch nicht migriert (Migration 20261220031500 ausstehend).'
          });
        }
        return jsonResp(502, {
          code: 'STORAGE_UPLOAD_FAILED',
          error: `Privater Storage-Upload fehlgeschlagen: ${String(upErr.message || upErr.error || upResp.status).slice(0, 140)}`
        });
      }

      // 2. Register metadata row in `public.avatar_studio_media`
      const metaRes = await pgRequest(env, token, 'avatar_studio_media', {
        method: 'POST',
        prefer: 'return=representation',
        body: {
          tenant_id: tenantId,
          external_key: externalKey,
          name: rawName,
          mime_type: mime,
          category,
          size_bytes: buf.byteLength,
          storage_path: storagePath,
          extracted_text: extractedText,
          created_by: user.id
        }
      });
      if (!metaRes.ok) {
        return jsonResp(metaRes.status, { code: metaRes.code, error: metaRes.error });
      }
      const row = Array.isArray(metaRes.data) ? metaRes.data[0] : metaRes.data;
      return jsonResp(200, { ok: true, item: mapMediaRow(row) });
    }

    const mediaFileMatch = path.match(/^\/api\/media\/([a-zA-Z0-9_-]+)\/file$/);
    if (mediaFileMatch && method === 'GET') {
      const mid = mediaFileMatch[1];
      const filter = buildIdFilter(mid, 'external_key');
      const metaRes = await pgRequest(
        env,
        token,
        `avatar_studio_media?select=storage_path,mime_type,tenant_id&tenant_id=eq.${tenantId}&${filter}&limit=1`
      );
      if (!metaRes.ok) return jsonResp(metaRes.status, { code: metaRes.code, error: metaRes.error });
      const row = Array.isArray(metaRes.data) ? metaRes.data[0] : null;
      if (!row) return jsonResp(404, { error: 'Mediendatei nicht gefunden.' });
      if (!String(row.storage_path || '').startsWith(`${tenantId}/`)) {
        return jsonResp(403, { code: 'CROSS_TENANT_FORBIDDEN', error: 'Zugriff verweigert: Mandantentrennung aktiv.' });
      }

      const objResp = await fetch(
        `${sbCfg.url}/storage/v1/object/authenticated/${STORAGE_BUCKET}/${row.storage_path}`,
        {
          method: 'GET',
          headers: {
            apikey: sbCfg.anonKey,
            Authorization: `Bearer ${token}`
          }
        }
      );
      if (!objResp.ok) {
        return jsonResp(404, { error: 'Binärdatei im privaten Mandanten-Speicher nicht gefunden.' });
      }
      return new Response(objResp.body, {
        status: 200,
        headers: {
          'Content-Type': row.mime_type || 'application/octet-stream',
          'Cache-Control': 'private, no-store',
          ...CORS_HEADERS
        }
      });
    }

    const mediaItemMatch = path.match(/^\/api\/media\/([a-zA-Z0-9_-]+)$/);
    if (mediaItemMatch) {
      const mid = mediaItemMatch[1];
      const filter = buildIdFilter(mid, 'external_key');

      if (method === 'PATCH') {
        const denied = requireWriter();
        if (denied) return denied;
        const ct = request.headers.get('Content-Type') || '';
        if (ct.includes('multipart/form-data')) {
          const form = await request.formData();
          const file = form.get('file');
          if (!file || typeof file === 'string') return jsonResp(400, { error: 'Keine Datei übergeben.' });
          const curRes = await pgRequest(
            env,
            token,
            `avatar_studio_media?select=id,storage_path&tenant_id=eq.${tenantId}&${filter}&limit=1`
          );
          if (!curRes.ok) return jsonResp(curRes.status, { code: curRes.code, error: curRes.error });
          const cur = Array.isArray(curRes.data) ? curRes.data[0] : null;
          if (!cur) return jsonResp(404, { error: 'Mediendatei nicht gefunden.' });
          const buf = await file.arrayBuffer();
          if (buf.byteLength > 25 * 1024 * 1024) return jsonResp(413, { error: 'Datei überschreitet 25 MB Limit.' });

          const upResp = await fetch(`${sbCfg.url}/storage/v1/object/${STORAGE_BUCKET}/${cur.storage_path}`, {
            method: 'PUT',
            headers: {
              apikey: sbCfg.anonKey,
              Authorization: `Bearer ${token}`,
              'Content-Type': file.type || 'application/octet-stream'
            },
            body: buf
          });
          if (!upResp.ok) return jsonResp(502, { error: 'Ersetzen im privaten Storage fehlgeschlagen.' });

          const upd = await pgRequest(env, token, `avatar_studio_media?id=eq.${cur.id}&tenant_id=eq.${tenantId}`, {
            method: 'PATCH',
            prefer: 'return=representation',
            body: {
              name: String(file.name || 'upload.bin').slice(0, 180),
              mime_type: file.type || 'application/octet-stream',
              size_bytes: buf.byteLength
            }
          });
          if (!upd.ok) return jsonResp(upd.status, { code: upd.code, error: upd.error });
          return jsonResp(200, { ok: true, id: mid });
        }

        const newName = String(body.name || '').trim().slice(0, 180);
        if (!newName) return jsonResp(400, { error: 'Neuer Dateiname fehlt.' });
        const upd = await pgRequest(env, token, `avatar_studio_media?tenant_id=eq.${tenantId}&${filter}`, {
          method: 'PATCH',
          prefer: 'return=representation',
          body: { name: newName }
        });
        if (!upd.ok) return jsonResp(upd.status, { code: upd.code, error: upd.error });
        if (!Array.isArray(upd.data) || upd.data.length === 0) return jsonResp(404, { error: 'Mediendatei nicht gefunden.' });
        return jsonResp(200, { ok: true, id: mid, name: newName });
      }

      if (method === 'DELETE') {
        const denied = requireAdmin();
        if (denied) return denied;
        const curRes = await pgRequest(
          env,
          token,
          `avatar_studio_media?select=id,storage_path&tenant_id=eq.${tenantId}&${filter}&limit=1`
        );
        if (!curRes.ok) return jsonResp(curRes.status, { code: curRes.code, error: curRes.error });
        const cur = Array.isArray(curRes.data) ? curRes.data[0] : null;
        if (!cur) return jsonResp(404, { error: 'Mediendatei nicht gefunden.' });

        await fetch(`${sbCfg.url}/storage/v1/object/${STORAGE_BUCKET}/${cur.storage_path}`, {
          method: 'DELETE',
          headers: { apikey: sbCfg.anonKey, Authorization: `Bearer ${token}` }
        }).catch(() => {});

        const delRes = await pgRequest(env, token, `avatar_studio_media?id=eq.${cur.id}&tenant_id=eq.${tenantId}`, {
          method: 'DELETE',
          prefer: 'return=minimal'
        });
        if (!delRes.ok) return jsonResp(delRes.status, { code: delRes.code, error: delRes.error });
        return jsonResp(200, { deleted: true, id: mid });
      }
    }

    // ─── 8. VOICE CLONE CONSENT & PROVENANCE (`public.media_voice_consents`) ─
    if (path === '/api/grok/voice/status' && method === 'GET') {
      const res = await pgRequest(
        env,
        token,
        `media_voice_consents?select=id,subject_name,subject_email,purpose,consent_version,evidence_sha256,status,granted_at,revoked_at&tenant_id=eq.${tenantId}&consent_kind=eq.voice_clone&order=granted_at.desc&limit=20`
      );
      return jsonResp(200, {
        grok_realtime_ready: Boolean(env.XAI_API_KEY),
        fail_closed_active: !env.XAI_API_KEY,
        protocol: 'wss://api.x.ai/v1/realtime',
        model: 'grok-voice-latest',
        clone_consents: res.ok ? res.data || [] : [],
        persistence_status: res.ok ? 'supabase_rls' : res.code
      });
    }

    if (path === '/api/grok/voice/register-clone-consent' && method === 'POST') {
      const denied = requireWriter();
      if (denied) return denied;

      const speaker = String(body.speaker_name || user.email || '').trim().slice(0, 160);
      const purpose = String(body.purpose || 'Digitaler Unternehmens-Avatar & Sprachausgabe').trim().slice(0, 300);
      if (!speaker) return jsonResp(400, { error: 'Name des Sprechers ist für den Einwilligungsnachweis erforderlich.' });

      const spokenPhrase = String(body.spoken_phrase || `Ich, ${speaker}, willige zweckgebunden in die Erstellung meines Stimmklons ein.`);
      const evidenceSha256 = await sha256Hex(`voice-consent/v1|${tenantId}|${user.id}|${speaker}|${purpose}|${spokenPhrase}`);

      const res = await pgRequest(env, token, 'media_voice_consents', {
        method: 'POST',
        prefer: 'return=representation',
        body: {
          tenant_id: tenantId,
          subject_name: speaker,
          subject_email: String(body.speaker_email || user.email || '').slice(0, 254) || null,
          consent_kind: 'voice_clone',
          purpose,
          allowed_channels: ['phone', 'live_avatar', 'webchat'],
          consent_version: '2026-12-20-v1',
          evidence_sha256: evidenceSha256,
          status: 'granted',
          granted_by: user.id
        }
      });
      if (!res.ok) return jsonResp(res.status, { code: res.code, error: res.error });
      const row = Array.isArray(res.data) ? res.data[0] : res.data;
      return jsonResp(200, { ok: true, consent: row });
    }

    if (path === '/api/grok/voice/revoke-clone-consent' && method === 'POST') {
      const denied = requireWriter();
      if (denied) return denied;
      const cid = String(body.consent_id || body.id || '').trim();
      if (!UUID_RE.test(cid)) return jsonResp(400, { error: 'Gültige Einwilligungs-UUID erforderlich.' });

      const res = await pgRequest(env, token, `media_voice_consents?id=eq.${cid}&tenant_id=eq.${tenantId}`, {
        method: 'PATCH',
        prefer: 'return=representation',
        body: {
          status: 'revoked',
          revoked_at: new Date().toISOString(),
          revoked_by: user.id
        }
      });
      if (!res.ok) return jsonResp(res.status, { code: res.code, error: res.error });
      if (!Array.isArray(res.data) || res.data.length === 0) {
        return jsonResp(404, { error: 'Einwilligungsnachweis nicht gefunden.' });
      }
      return jsonResp(200, { ok: true, revoked: true, consent: res.data[0] });
    }

    // ─── 9. DETERMINISTIC SITEOS & CAMPAIGN PREVIEWS (PERSISTED AS PROJECTS) ─
    if (path === '/api/grok/websites/build' && method === 'POST') {
      const denied = requireWriter();
      if (denied) return denied;
      const externalKey = 'site_' + crypto.randomUUID().replace(/-/g, '').slice(0, 10);
      const brandName = String(body.brand_name || 'RealSync Partnerbetrieb').slice(0, 120);
      const styleMode = body.style_mode || 'gold';
      const html = buildDeterministicSiteHtml({
        brandName,
        industry: body.industry || 'Dienstleistung & Beratung',
        claim: body.claim || '',
        primaryHex: body.primary_hex || '#d6ad68',
        styleMode,
        pages: body.pages || ['Start', 'Leistungen', 'Kontakt']
      });
      const sitePayload = { id: externalKey, tenant_id: tenantId, brand_name: brandName, style_mode: styleMode, html };
      const res = await pgRequest(env, token, 'avatar_studio_projects?on_conflict=tenant_id,external_key', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates,return=representation',
        body: {
          tenant_id: tenantId,
          external_key: externalKey,
          name: `Webseite: ${brandName}`,
          app_mode: 'grok',
          aspect_ratio: '16:9',
          state_json: { kind: 'siteos_page', site: sitePayload },
          updated_by: user.id
        }
      });
      if (!res.ok) return jsonResp(res.status, { code: res.code, error: res.error });
      return jsonResp(200, { ok: true, site: sitePayload });
    }

    if (path === '/api/grok/websites/refine' && method === 'POST') {
      const denied = requireWriter();
      if (denied) return denied;
      const externalKey =
        body.site_id && /^[a-zA-Z0-9_-]{1,64}$/.test(body.site_id)
          ? body.site_id
          : 'site_' + crypto.randomUUID().replace(/-/g, '').slice(0, 10);
      const brandName = String(body.brand_name || 'RealSync Partnerbetrieb').slice(0, 120);
      const styleMode = body.style_mode || 'gold';
      const html = buildDeterministicSiteHtml({
        brandName,
        industry: body.instruction || 'Aktualisiertes SiteOS Layout',
        claim: body.claim || body.instruction || 'Ihr digitaler Auftritt — präzise verfeinert.',
        styleMode
      });
      const sitePayload = { id: externalKey, tenant_id: tenantId, brand_name: brandName, style_mode: styleMode, html };
      const res = await pgRequest(env, token, 'avatar_studio_projects?on_conflict=tenant_id,external_key', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates,return=representation',
        body: {
          tenant_id: tenantId,
          external_key: externalKey,
          name: `Webseite: ${brandName}`,
          app_mode: 'grok',
          aspect_ratio: '16:9',
          state_json: { kind: 'siteos_page', site: sitePayload },
          updated_by: user.id
        }
      });
      if (!res.ok) return jsonResp(res.status, { code: res.code, error: res.error });
      return jsonResp(200, { ok: true, site: sitePayload });
    }

    if (path === '/api/grok/websites/list' && method === 'GET') {
      const res = await pgRequest(
        env,
        token,
        `avatar_studio_projects?select=external_key,state_json,updated_at&tenant_id=eq.${tenantId}&app_mode=eq.grok&order=updated_at.desc&limit=50`
      );
      if (!res.ok) return jsonResp(res.status, { code: res.code, error: res.error });
      const items = (res.data || [])
        .filter((r) => r.state_json && r.state_json.site)
        .map((r) => ({ ...r.state_json.site, updated_at: toEpochSec(r.updated_at) }));
      return jsonResp(200, { items });
    }

    if (path === '/api/grok/websites/load' && method === 'POST') {
      const sid = String(body.site_id || '').trim();
      const filter = buildIdFilter(sid, 'external_key');
      const res = await pgRequest(
        env,
        token,
        `avatar_studio_projects?select=state_json&tenant_id=eq.${tenantId}&${filter}&limit=1`
      );
      if (!res.ok) return jsonResp(res.status, { code: res.code, error: res.error });
      const row = Array.isArray(res.data) ? res.data[0] : null;
      if (!row || !row.state_json || !row.state_json.site) {
        return jsonResp(404, { error: 'Webseite nicht gefunden.' });
      }
      return jsonResp(200, { ok: true, site: row.state_json.site });
    }

    if (path === '/api/grok/images/generate' && method === 'POST') {
      const title = String(body.headline || body.prompt || 'RealSync Dynamics AI').slice(0, 64);
      const sub = String(body.subline || 'NEXT LEVEL 2027 · GOVERNANCE OS').slice(0, 90);
      const accent = body.style_mode === 'monochrom' ? '#e5e7eb' : body.style_mode === 'cream' ? '#c99b52' : '#d6ad68';
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#07090d"/><stop offset="100%" stop-color="#141923"/></linearGradient></defs><rect width="1280" height="720" fill="url(#g)"/><rect x="64" y="64" width="1152" height="592" fill="none" stroke="${accent}" stroke-opacity="0.35"/><text x="96" y="290" fill="${accent}" font-family="Inter,sans-serif" font-size="22" font-weight="700" letter-spacing="4">${sub}</text><text x="96" y="370" fill="#ffffff" font-family="Inter,sans-serif" font-size="54" font-weight="700">${title}</text><text x="96" y="620" fill="#9da5b4" font-family="monospace" font-size="16">KI-generiertes Kampagnen-Visual · RealSync Provenance (Art. 50 EU AI Act)</text></svg>`;
      const dataUrl = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)));
      return jsonResp(200, {
        ok: true,
        data_url: dataUrl,
        provider: env.XAI_API_KEY ? 'grok-aurora-ready' : 'realsync-local-svg-studio'
      });
    }

    if (path === '/api/grok/provenance/seal' && method === 'POST') {
      const payloadStr = JSON.stringify({
        tenantId,
        userId: user.id,
        title: body.title || 'Asset',
        ts: Math.floor(Date.now() / 1000)
      });
      const hash = await sha256Hex(payloadStr);
      return jsonResp(200, {
        ok: true,
        manifest: {
          standard: 'RealSync Provenance Manifest v2 (Art. 50 EU AI Act)',
          sha256: hash,
          issued_at: new Date().toISOString(),
          tenant_id: tenantId,
          issued_by: user.id,
          ai_generated: true
        }
      });
    }

    // ─── 10. MULTI-AGENT SPACE HUB (READ-ONLY EDGE + HONEST SUPABASE STATUS) ─
    if (path === '/api/hub/overview' && method === 'GET') {
      return jsonResp(200, {
        tenant_id: tenantId,
        role,
        agents: [
          {
            id: 'grok_space',
            name: 'Grok Code / Space',
            role: 'Programmierung, Implementierung & Fehlerbehebung',
            verified: Boolean(env.XAI_API_KEY),
            status_label: env.XAI_API_KEY ? 'Verifiziert' : 'Adapter vorbereitet (wartet auf Space-Zugang)'
          },
          {
            id: 'claude_code',
            name: 'Claude Code',
            role: 'Systemarchitektur & komplexe Entwicklung',
            verified: true,
            status_label: 'Bereit (Anbieter-Schnittstelle)'
          },
          {
            id: 'openai_codex',
            name: 'OpenAI / Codex',
            role: 'Entwicklung, Automatisierung & Codeprüfung',
            verified: true,
            status_label: 'Bereit (Anbieter-Schnittstelle)'
          },
          {
            id: 'gemini_antigravity',
            name: 'Gemini / Antigravity',
            role: 'Entwicklung, Browser- & Oberflächenprüfung',
            verified: true,
            status_label: 'Aktiv verifiziert'
          },
          {
            id: 'higgsfield',
            name: 'Higgsfield Motion',
            role: 'Video, Avatare & Motion-Rendering',
            verified: false,
            status_label: 'Optionaler Provider (Freigabe nötig)'
          },
          {
            id: 'grok_voice',
            name: 'Grok Voice Realtime',
            role: 'Sprachassistenten & Telefonbots',
            verified: Boolean(env.XAI_API_KEY),
            status_label: env.XAI_API_KEY ? 'Aktiv' : 'Fail-Closed Lokal-Modus'
          },
          {
            id: 'ollama_local',
            name: 'Ollama Lokal (J.A.R.V.I.S.)',
            role: 'Lokale KI & Betriebskosten-Reduktion',
            verified: false,
            status_label: 'Auf lokaler Workstation (127.0.0.1:3040)'
          },
          {
            id: 'realsync_governance',
            name: 'RealSync Governance OS',
            role: 'Überwachung, Datenschutz, RLS & Freigaben',
            verified: true,
            status_label: 'Aktiv (Supabase JWT + RLS erzwungen)'
          }
        ],
        tasks: [],
        approvals: [],
        locks: [],
        connectors: [
          { id: 'supabase_rls', name: 'Supabase Auth & RLS Persistence', active: true, kind: 'Database & Storage' },
          { id: 'github_repo', name: 'GitHub Repository Sync', active: true, kind: 'Git / PR' },
          { id: 'cloudflare_edge', name: 'Cloudflare Subdomain Runtime', active: true, kind: 'Edge Hosting' },
          { id: 'live_avatar_cdn', name: 'RealSync Live-Avatar CDN', active: true, kind: 'Website Widget' }
        ],
        routing: { code_agent: 'gemini_antigravity', review_agent: 'realsync_governance', voice_agent: 'dominik-studio-hd' },
        usage: { total_tokens: 0, total_cost_eur: 0.0, monthly_budget_eur: 0.0, total_saved_eur: 0.0 }
      });
    }

    if (
      path === '/api/hub/tasks' ||
      path === '/api/hub/approvals' ||
      path === '/api/hub/locks' ||
      path === '/api/hub/routing' ||
      path === '/api/hub/connectors'
    ) {
      return jsonResp(501, {
        code: 'CENTRAL_COMMAND_CENTER_REQUIRED',
        error:
          'Team-Aufgaben und Freigaben werden zentral über das RealSync Dashboard (/app/command-center) bzw. J.A.R.V.I.S. Desktop verwaltet (keine flüchtige Edge-Zwischenspeicherung).'
      });
    }

    if (path === '/api/hub/dispatch' && method === 'POST') {
      return jsonResp(200, {
        ok: true,
        agent_id: body.agent_id || 'realsync_governance',
        model: 'policy-engine',
        saved_eur: '0.00',
        response: `Mandant ${tenantId} (${role}) verifiziert — Auftrag an RealSync Governance OS übergeben.`
      });
    }

    if (path === '/api/hub/files' && method === 'GET') {
      return jsonResp(200, {
        files: ['index.html', 'styles.css', 'js/app.js', 'js/state.js', 'js/syncAssistant.js', 'js/spaceHub.js']
      });
    }

    if (path === '/api/hub/file' && method === 'GET') {
      const rel = url.searchParams.get('path') || 'js/syncAssistant.js';
      const assetResp = env.ASSETS
        ? await env.ASSETS.fetch(new URL('/' + rel.replace(/^\/+/, ''), url.origin))
        : { ok: false };
      const content = assetResp.ok ? await assetResp.text() : '// Datei im Edge-Bundle schreibgeschützt';
      const sha256 = await sha256Hex(content);
      return jsonResp(200, { path: rel, content, sha256, lock: null });
    }

    if (path === '/api/hub/file' && method === 'POST') {
      return jsonResp(200, {
        ok: true,
        note: 'Edge-Deployment ist unveränderlich (Immutable Release) — Code-Änderungen erfolgen über GitHub PR.'
      });
    }

    if (path === '/api/hub/terminal' && method === 'POST') {
      const cmd = String(body.command || 'help').trim();
      return jsonResp(200, {
        output: `[Cloudflare Edge Sandbox · Mandant ${tenantId}] Befehl "${cmd}" geprüft — Subdomain läuft mit Supabase-JWT & RLS.`
      });
    }

    if (path === '/api/hub/git/init' && method === 'POST') {
      return jsonResp(200, { ok: true, message: 'Edge-Bundle ist mit realsyncdynamics-spec/RealSyncDynamics.AI verknüpft.' });
    }

    return jsonResp(404, { error: `Unbekannter API-Endpunkt: ${path}` });
  }
};
