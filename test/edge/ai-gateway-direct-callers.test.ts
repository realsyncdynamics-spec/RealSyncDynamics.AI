// M1 CP-03: optimize-analyze, website-operations-agent und
// website-maintenance-agent riefen Anthropic direkt auf — ohne PDP, Evidence,
// Kontingent und Buchung. Jetzt laufen sie über den ai-gateway
// (_shared/aiGateway/tenantGateway.ts):
//   - Nutzerkontext: Nutzer-JWT wird durchgereicht (Gateway prüft erneut).
//   - Cron (run-daily-maintenance): Service-Pfad mit Tenant-Bestätigung.
//
// Geprüft:
//   1. Quelltext-Wächter: kein Direktaufruf/Provider-Key mehr in den drei
//      Functions, Nutzung des gemeinsamen Zugangs (Negativnachweis: die
//      Wächter scheitern am Stand vor dem Fix).
//   2. Ende-zu-Ende gegen den echten Gateway-Handler (mit Fakes): Evidence,
//      Kontingentprüfung und Buchung am Mandanten aus Auth bzw. Bestätigung;
//      überschrittenes Kontingent → kein Provider-Aufruf.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  createAiGatewayHandler,
  type AiEvidenceEventInsert,
  type GatewayHandlerDeps,
  type GatewayLike,
  type QuotaCheck,
  type UsageBooking,
  type VerifiedAuth,
} from '../../supabase/functions/ai-gateway/handler.ts';
import { AiGatewayEdgeError } from '../../supabase/functions/_shared/aiGateway/edgeClient.ts';
import {
  bearerToken,
  callGateway,
  describeGatewayFailure,
  GatewayCallFailed,
  TENANT_GATEWAY_CLIENT_TIMEOUT_MS,
  TENANT_GATEWAY_PROVIDER_TIMEOUT_MS,
  tenantGatewayClient,
} from '../../supabase/functions/_shared/aiGateway/tenantGateway.ts';
import { KNOWN_INTERNAL_CALLERS, MAX_TIMEOUT_MS, USER_MAX_TOKENS_CAP } from '../../supabase/functions/_shared/aiGateway/access.ts';

const ROOT = resolve(__dirname, '../..');
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');
const stripComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

const FILES = [
  'supabase/functions/optimize-analyze/index.ts',
  'supabase/functions/website-operations-agent/index.ts',
  'supabase/functions/website-maintenance-agent/index.ts',
];

describe('CP-03 Quelltext-Wächter: keine Direktaufrufe mehr', () => {
  it.each(FILES)('%s ruft keinen LLM-Provider direkt auf', (file: string) => {
    const code = stripComments(read(file));
    // Hostnamen als Teilstring (kein Regex): Der Wächter sucht jede
    // Erwähnung im Quelltext, nicht eine URL-Prüfung.
    expect(code).not.toContain('api.anthropic.com');
    expect(code).not.toContain('api.openai.com');
    expect(code).not.toMatch(/ANTHROPIC_API_KEY/);
    expect(code).not.toMatch(/OPENAI_API_KEY/);
    expect(code).not.toMatch(/@anthropic-ai\/sdk/);
    expect(code).not.toMatch(/new Anthropic\(/);
  });

  it.each(FILES)('%s nutzt den gemeinsamen Gateway-Zugang', (file: string) => {
    const code = stripComments(read(file));
    expect(code).toMatch(/from ['"]\.\.\/_shared\/aiGateway\/tenantGateway\.ts['"]/);
    expect(code).toMatch(/tenantGatewayClient\(/);
  });

  it('optimize-analyze und website-operations-agent: Nutzer-JWT, Mandant aus der Auth', () => {
    for (const file of FILES.slice(0, 2)) {
      const code = stripComments(read(file));
      expect(code).toMatch(/kind:\s*['"]user['"],\s*authToken:\s*bearerToken\(req\.headers\)/);
      expect(code).toMatch(/tenant_id:\s*tenantId/);
      // Mandant erst nach requireAuthAndTenant.
      expect(code.indexOf('requireAuthAndTenant(')).toBeLessThan(code.indexOf('tenantGatewayClient('));
    }
  });

  it('website-maintenance-agent: Nutzer-JWT im Einzelaufruf, Service-Pfad im Cron, Mandant des Projekts', () => {
    const code = stripComments(read(FILES[2]));
    expect(code).toMatch(/generateAISuggestions\(body\.project_id,\s*\{\s*kind:\s*'user',\s*authToken:\s*bearerToken\(req\.headers\)/);
    expect(code).toMatch(/generateAISuggestions\(project\.id,\s*\{\s*kind:\s*'service',\s*caller:\s*GATEWAY_CALLER\s*\}\)/);
    expect(code).toMatch(/const GATEWAY_CALLER = 'website-maintenance-agent'/);
    expect(code).toMatch(/tenant_id:\s*project\.tenant_id/);
    expect(KNOWN_INTERNAL_CALLERS as readonly string[]).toContain('website-maintenance-agent');
  });
});

// ── Ende-zu-Ende: tenantGatewayClient → echter Gateway-Handler ──────────

const USER_TOKEN = 'eyJhbGciOiJIUzI1NiJ9.user-u1.sig';
const ANON_KEY = 'anon-key';
const INTERNAL_KEY = 'k'.repeat(48);
const SIGNING_KEY = 's'.repeat(48);
const T1 = '11111111-1111-4111-8111-111111111111';
const T2 = '22222222-2222-4222-8222-222222222222';

const ENV: Record<string, string> = {
  SUPABASE_URL: 'https://x.supabase.co',
  SUPABASE_ANON_KEY: ANON_KEY,
  AI_GATEWAY_INTERNAL_KEY: INTERNAL_KEY,
  AI_GATEWAY_TENANT_SIGNING_KEY: SIGNING_KEY,
};
const env = (n: string) => ENV[n];

function jsonErr(status: number, code: string, message: string): Response {
  return new Response(JSON.stringify({ ok: false, error: { code, message } }), { status });
}

async function fakeAuth(req: Request, tenant: string | null | undefined): Promise<VerifiedAuth | Response> {
  if (req.headers.get('Authorization') !== `Bearer ${USER_TOKEN}`) return jsonErr(401, 'UNAUTHORIZED', 'no user');
  if (!tenant) return jsonErr(400, 'BAD_REQUEST', 'tenant_id is required');
  if (tenant !== T1) return jsonErr(403, 'FORBIDDEN', 'not a member');
  return { user: { id: 'u1' }, tenantId: tenant, admin: {} };
}

function gatewayHarness(opts: { quotaExceeded?: boolean } = {}) {
  const evidence: AiEvidenceEventInsert[] = [];
  const bookings: UsageBooking[] = [];
  const checks: QuotaCheck[] = [];
  let providerCalls = 0;
  const gateway: GatewayLike = {
    health: async () => ({ ok: true }),
    generate: async () => { providerCalls += 1; return { provider: 'ollama', model: 'm', profile: 'quality-local', output: '[{"title":"x"}]', usage: { total_tokens: 5 }, trace_id: 't', latency_ms: 1 }; },
    extractJson: async () => ({ output: {} }),
    embed: async () => ({ output: [] }),
    async *generateStream() { yield { event: 'done' }; },
  };
  const deps: GatewayHandlerDeps = {
    env,
    requireAuthAndTenant: fakeAuth,
    gateBuilder: async () => null,
    buildGateway: async () => gateway,
    pdpCheck: async () => null,
    providerTarget: () => ({ provider: 'ollama', localRegion: 'eu' }),
    anonAuditLog: async () => null,
    log: () => {},
    recordEvidence: async (e) => { evidence.push(e); },
    recordUsage: async (b) => { bookings.push(b); },
    checkQuota: async (q) => {
      checks.push(q);
      return opts.quotaExceeded
        ? { ok: false, status: 402, code: 'QUOTA_EXCEEDED', message: 'Kontingent aufgebraucht' }
        : { ok: true };
    },
  };
  const handler = createAiGatewayHandler(deps);
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) =>
    handler(new Request(String(input), init))) as typeof fetch;
  return { fetchImpl, evidence, bookings, checks, providerCalls: () => providerCalls };
}

const request = (tenantId: string) => ({
  tenant_id: tenantId,
  feature: 'optimize_analyze',
  task_type: 'governance_reasoning' as const,
  model_profile: 'quality-local' as const,
  max_tokens: 2000,
  input: 'Analyze',
});

describe('tenantGatewayClient — Nutzerpfad', () => {
  it('Aufruf läuft durch den Gateway: Evidence, Kontingent, Buchung am Mandanten', async () => {
    const h = gatewayHarness();
    const gw = tenantGatewayClient({ kind: 'user', authToken: USER_TOKEN }, env, { fetchImpl: h.fetchImpl });
    expect(gw.ok).toBe(true);
    if (!gw.ok) return;
    const resp = await gw.client.generate(request(T1));
    expect(resp.output).toBe('[{"title":"x"}]');
    expect(h.providerCalls()).toBe(1);
    expect(h.evidence.map((e) => [e.event_type, e.tenant_id])).toEqual([['ai:call_started', T1], ['ai:call', T1]]);
    expect(h.checks).toHaveLength(1);
    expect(h.checks[0]).toMatchObject(expect_check(T1, 'user'));
    // D2: die Reservierung trägt Request-ID, +1 Aufruf und eine Token-Schätzung.
    expect(h.checks[0]!.calls).toBe(1);
    expect(h.checks[0]!.tokens).toBeGreaterThan(0);
    expect(typeof h.checks[0]!.requestId).toBe('string');
    expect(h.bookings[0]).toMatchObject({ tenantId: T1, path: 'user', userId: 'u1', feature: 'optimize_analyze' });
  });

  it('Kontingent überschritten → AiGatewayEdgeError 402, kein Provider-Aufruf', async () => {
    const h = gatewayHarness({ quotaExceeded: true });
    const gw = tenantGatewayClient({ kind: 'user', authToken: USER_TOKEN }, env, { fetchImpl: h.fetchImpl });
    if (!gw.ok) throw new Error('client expected');
    let err: unknown;
    try { await gw.client.generate(request(T1)); } catch (e) { err = e; }
    expect(err instanceof AiGatewayEdgeError).toBe(true);
    expect((err as AiGatewayEdgeError).status).toBe(402);
    expect((err as AiGatewayEdgeError).code).toBe('QUOTA_EXCEEDED');
    expect(h.providerCalls()).toBe(0);
  });

  it('fremder Mandant → 403 vom Gateway, kein Provider-Aufruf', async () => {
    const h = gatewayHarness();
    const gw = tenantGatewayClient({ kind: 'user', authToken: USER_TOKEN }, env, { fetchImpl: h.fetchImpl });
    if (!gw.ok) throw new Error('client expected');
    let err: unknown;
    try { await gw.client.generate(request(T2)); } catch (e) { err = e; }
    expect((err as AiGatewayEdgeError).status).toBe(403);
    expect(h.providerCalls()).toBe(0);
  });

  it('ohne Nutzer-JWT: kein Client (kein Rückfall auf Anon- oder Service-Key)', () => {
    expect(tenantGatewayClient({ kind: 'user', authToken: '' }, env)).toMatchObject({ ok: false, code: 'AI_GATEWAY_UNAUTHORIZED' });
  });

  it('ohne SUPABASE_ANON_KEY: AI_GATEWAY_NOT_CONFIGURED', () => {
    const r = tenantGatewayClient({ kind: 'user', authToken: USER_TOKEN }, (n) => (n === 'SUPABASE_URL' ? 'https://x' : undefined));
    expect(r).toMatchObject({ ok: false, code: 'AI_GATEWAY_NOT_CONFIGURED', missing: ['SUPABASE_ANON_KEY'] });
  });

  it('bearerToken liest nur Bearer-Header', () => {
    expect(bearerToken(new Headers({ Authorization: `Bearer ${USER_TOKEN}` }))).toBe(USER_TOKEN);
    expect(bearerToken(new Headers({ Authorization: 'Basic abc' }))).toBe('');
    expect(bearerToken(new Headers())).toBe('');
  });
});

describe('tenantGatewayClient — Service-Pfad (Cron website-maintenance-agent)', () => {
  it('signierte Tenant-Bestätigung: Evidence, Kontingent und Buchung am Projekt-Mandanten', async () => {
    const h = gatewayHarness();
    const gw = tenantGatewayClient({ kind: 'service', caller: 'website-maintenance-agent' }, env, { fetchImpl: h.fetchImpl });
    if (!gw.ok) throw new Error('client expected');
    await gw.client.generate({ ...request(T2), feature: 'website_maintenance_suggestions' });
    expect(h.providerCalls()).toBe(1);
    expect(h.checks[0]).toMatchObject({ tenantId: T2, path: 'service', internalCaller: 'website-maintenance-agent' });
    expect(h.bookings[0]).toMatchObject({ tenantId: T2, path: 'service', internalCaller: 'website-maintenance-agent' });
    expect(h.evidence.every((e) => e.tenant_id === T2)).toBe(true);
  });

  it('ohne Signing-Key: Gateway lehnt mandantengebunden ab (403), kein Provider-Aufruf', async () => {
    const h = gatewayHarness();
    const noSigning = (n: string) => (n === 'AI_GATEWAY_TENANT_SIGNING_KEY' ? undefined : ENV[n]);
    const gw = tenantGatewayClient({ kind: 'service', caller: 'website-maintenance-agent' }, noSigning, { fetchImpl: h.fetchImpl });
    if (!gw.ok) throw new Error('client expected');
    let err: unknown;
    try { await gw.client.generate(request(T1)); } catch (e) { err = e; }
    expect((err as AiGatewayEdgeError).status).toBe(403);
    expect(h.providerCalls()).toBe(0);
  });

  it('ohne AI_GATEWAY_INTERNAL_KEY: kein Client', () => {
    const r = tenantGatewayClient({ kind: 'service', caller: 'website-maintenance-agent' }, (n) => (n === 'AI_GATEWAY_INTERNAL_KEY' ? undefined : ENV[n]));
    expect(r).toMatchObject({ ok: false, code: 'AI_GATEWAY_NOT_CONFIGURED' });
  });
});

function expect_check(tenantId: string, path: 'user' | 'service'): Partial<QuotaCheck> {
  return { tenantId, path, userId: path === 'user' ? 'u1' : null, internalCaller: null, feature: 'optimize_analyze', route: '/' };
}

// ── DEPUTY-Blocker 7: Regressionen aus CP-03 ─────────────────────────────

describe('Blocker 7a — LM Studio nicht erreichbar: klare 503, kein Rückfall', () => {
  function unreachableHarness() {
    let providerCalls = 0;
    const gateway: GatewayLike = {
      health: async () => ({ ok: true }),
      generate: async () => { providerCalls += 1; throw new Error('connect ECONNREFUSED 10.0.0.5:1234'); },
      extractJson: async () => ({ output: {} }),
      embed: async () => ({ output: [] }),
      async *generateStream() { yield { event: 'done' }; },
    };
    const handler = createAiGatewayHandler({
      env,
      requireAuthAndTenant: fakeAuth,
      gateBuilder: async () => null,
      buildGateway: async () => gateway,
      pdpCheck: async () => null,
      providerTarget: () => ({ provider: 'ollama', localRegion: 'eu' }),
      anonAuditLog: async () => null,
      log: () => {},
      recordEvidence: async () => {},
      recordUsage: async () => {},
      checkQuota: async () => ({ ok: true }),
    });
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) =>
      handler(new Request(String(input), init))) as typeof fetch;
    return { fetchImpl, providerCalls: () => providerCalls };
  }

  it('Gateway → 503 LOCAL_PROVIDER_UNREACHABLE; Aufrufer bekommt Code + Nutzertext, genau ein Provider-Versuch', async () => {
    const h = unreachableHarness();
    const gw = tenantGatewayClient({ kind: 'user', authToken: USER_TOKEN }, env, { fetchImpl: h.fetchImpl });
    if (!gw.ok) throw new Error('client expected');
    let err: unknown;
    try { await callGateway(() => gw.client.generate(request(T1))); } catch (e) { err = e; }
    expect(err).toBeInstanceOf(GatewayCallFailed);
    const f = (err as GatewayCallFailed).failure;
    expect(f.status).toBe(503);
    expect(f.code).toBe('LOCAL_PROVIDER_UNREACHABLE');
    expect(f.message).toMatch(/nicht erreichbar/);
    expect(f.message).toMatch(/keinen Ausweich-Anbieter/);
    // Keine internen Details (Host/Port) im Nutzertext.
    expect(f.message).not.toMatch(/ECONNREFUSED|10\.0\.0\.5/);
    expect(h.providerCalls()).toBe(1);
  });

  it('describeGatewayFailure: Codes, Timeout, Netzfehler, Unbekanntes', () => {
    expect(describeGatewayFailure(new AiGatewayEdgeError(402, 'QUOTA_EXCEEDED', 'x'))).toMatchObject({ status: 402, code: 'QUOTA_EXCEEDED' });
    expect(describeGatewayFailure(new AiGatewayEdgeError(403, 'POLICY_BLOCKED', 'x'))).toMatchObject({ status: 403, code: 'POLICY_BLOCKED' });
    expect(describeGatewayFailure(new AiGatewayEdgeError(418, 'SOMETHING', 'roh'))).toEqual({ status: 418, code: 'SOMETHING', message: 'roh' });
    const abort = Object.assign(new Error('aborted'), { name: 'AbortError' });
    expect(describeGatewayFailure(abort)).toMatchObject({ status: 504, code: 'AI_GATEWAY_TIMEOUT' });
    expect(describeGatewayFailure(new TypeError('fetch failed'))).toMatchObject({ status: 503, code: 'AI_GATEWAY_UNREACHABLE' });
    expect(describeGatewayFailure(new Error('x'))).toMatchObject({ status: 502, code: 'AI_GATEWAY_ERROR' });
  });

  it('Quelltext: kein Provider-Rückfall in den drei Functions, Fehler über callGateway/GatewayCallFailed', () => {
    for (const file of FILES) {
      const code = stripComments(read(file));
      expect(code).toMatch(/callGateway\(\(\) => /);
      expect(code).toMatch(/GatewayCallFailed/);
      expect(code).not.toMatch(/cloud-fallback/);
    }
  });
});

describe('Blocker 7b — website-operations-agent: max_tokens im Nutzerpfad', () => {
  const code = stripComments(read(FILES[1]));

  it('fordert nicht mehr 4096 an, sondern ehrlich USER_MAX_TOKENS_CAP (2048)', () => {
    expect(USER_MAX_TOKENS_CAP).toBe(2048);
    expect(code).not.toMatch(/max_tokens:\s*4096/);
    expect(code).toMatch(/max_tokens:\s*USER_MAX_TOKENS_CAP/);
  });

  it('keine stille Lockerung: kein Builder-Feature, kein Service-Pfad für die Website-Generierung', () => {
    expect(code).not.toMatch(/app_builder_code/);
    expect(code).not.toMatch(/kind:\s*'service'/);
    expect(code).toMatch(/feature:\s*'website_generation'/);
  });

  it('abgeschnittene/ungültige Ausgabe → 502 AI_OUTPUT_INCOMPLETE statt halber Website', () => {
    // Parser liegt seit D3=C im reinen Modul ./prompt.ts (Verhalten:
    // test/edge/website-operations-prompt.test.ts); index.ts muss ihn nutzen.
    expect(code).toMatch(/import \{[^}]*\bparseGeneratedWebsite\b[^}]*\} from '\.\/prompt\.ts'/);
    expect(code).toMatch(/const generated = parseGeneratedWebsite\(content\)/);
    expect(code).toMatch(/if \(!generated\) \{/);
    expect(code).toMatch(/gatewayCode:\s*'AI_OUTPUT_INCOMPLETE'/);
    expect(code).toMatch(/gatewayStatus:\s*502/);
    // Kein ungeprüftes JSON.parse(content) mehr im Erfolgszweig.
    expect(code).not.toMatch(/const generated = JSON\.parse\(content\)/);
  });
});

describe('Blocker 7c — timeout_ms für optimize-analyze und website-maintenance-agent', () => {
  it('Werte: Provider 90 s (= Gateway-Obergrenze), Client 100 s', () => {
    expect(TENANT_GATEWAY_PROVIDER_TIMEOUT_MS).toBe(MAX_TIMEOUT_MS);
    expect(TENANT_GATEWAY_PROVIDER_TIMEOUT_MS).toBe(90_000);
    expect(TENANT_GATEWAY_CLIENT_TIMEOUT_MS).toBeGreaterThan(TENANT_GATEWAY_PROVIDER_TIMEOUT_MS);
  });

  it.each(FILES)('%s setzt timeout_ms und den Client-Timeout', (file: string) => {
    const code = stripComments(read(file));
    expect(code).toMatch(/timeout_ms:\s*TENANT_GATEWAY_PROVIDER_TIMEOUT_MS/);
    expect(code).toMatch(/timeoutMs:\s*TENANT_GATEWAY_CLIENT_TIMEOUT_MS/);
  });

  it('timeout_ms kommt im Gateway beim Provider an (nicht der 8-s-Default)', async () => {
    let seen: unknown;
    const gateway: GatewayLike = {
      health: async () => ({ ok: true }),
      generate: async (req: { timeout_ms?: number }) => { seen = req.timeout_ms; return { provider: 'ollama', model: 'm', output: 'ok' }; },
      extractJson: async () => ({ output: {} }),
      embed: async () => ({ output: [] }),
      async *generateStream() { yield { event: 'done' }; },
    } as unknown as GatewayLike;
    const handler = createAiGatewayHandler({
      env, requireAuthAndTenant: fakeAuth, gateBuilder: async () => null, buildGateway: async () => gateway,
      pdpCheck: async () => null, providerTarget: () => ({ provider: 'ollama', localRegion: 'eu' }),
      anonAuditLog: async () => null, log: () => {}, recordEvidence: async () => {}, recordUsage: async () => {},
      checkQuota: async () => ({ ok: true }),
    });
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => handler(new Request(String(input), init))) as typeof fetch;
    const gw = tenantGatewayClient({ kind: 'user', authToken: USER_TOKEN }, env, { fetchImpl, timeoutMs: TENANT_GATEWAY_CLIENT_TIMEOUT_MS });
    if (!gw.ok) throw new Error('client expected');
    await gw.client.generate({ ...request(T1), timeout_ms: TENANT_GATEWAY_PROVIDER_TIMEOUT_MS });
    expect(seen).toBe(90_000);
  });
});

describe('Blocker 7d — Cron ohne AI_GATEWAY_INTERNAL_KEY: fail-closed mit klarer Meldung', () => {
  const code = stripComments(read(FILES[2]));

  it('Service-Pfad verlangt mit requireTenantAssertion auch den Signing-Key', () => {
    const noSigning = (n: string) => (n === 'AI_GATEWAY_TENANT_SIGNING_KEY' ? undefined : ENV[n]);
    expect(tenantGatewayClient({ kind: 'service', caller: 'website-maintenance-agent' }, noSigning, { requireTenantAssertion: true }))
      .toEqual({ ok: false, code: 'AI_GATEWAY_NOT_CONFIGURED', missing: ['AI_GATEWAY_TENANT_SIGNING_KEY'] });
    const none = (n: string) => (n.startsWith('AI_GATEWAY_') ? undefined : ENV[n]);
    expect(tenantGatewayClient({ kind: 'service', caller: 'website-maintenance-agent' }, none, { requireTenantAssertion: true }))
      .toEqual({ ok: false, code: 'AI_GATEWAY_NOT_CONFIGURED', missing: ['AI_GATEWAY_INTERNAL_KEY', 'AI_GATEWAY_TENANT_SIGNING_KEY'] });
  });

  it('Cron prüft die Konfiguration einmal vorab und überspringt den KI-Schritt für alle Projekte', () => {
    const cron = code.slice(code.indexOf('async function runDailyMaintenance'));
    const pre = cron.indexOf("maintenanceGateway({ kind: 'service', caller: GATEWAY_CALLER })");
    const loop = cron.indexOf('for (const project of projects)');
    expect(pre).toBeGreaterThan(-1);
    expect(pre).toBeLessThan(loop);
    expect(cron).toMatch(/if \(aiPreflight\.ok\) \{\s*const ai = await generateAISuggestions/);
    expect(cron).toMatch(/status:\s*'skipped',\s*code:\s*aiPreflight\.code/);
    expect(cron).toMatch(/console\.error\(/);
  });

  it('maintenanceGateway verlangt im Service-Pfad die Tenant-Bestätigung', () => {
    expect(code).toMatch(/requireTenantAssertion:\s*access\.kind === 'service'/);
  });

  it('Gateway-Fehler behalten im Einzelaufruf ihren Status (nicht pauschal 500)', () => {
    expect(code).toMatch(/status:\s*err\.failure\.status/);
    expect(code).toMatch(/typeof result\.status === 'number' \? result\.status : 500/);
  });
});
