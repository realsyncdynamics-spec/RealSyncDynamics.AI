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
import { bearerToken, tenantGatewayClient } from '../../supabase/functions/_shared/aiGateway/tenantGateway.ts';
import { KNOWN_INTERNAL_CALLERS } from '../../supabase/functions/_shared/aiGateway/access.ts';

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
    expect(h.checks).toEqual([expect_check(T1, 'user')]);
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

function expect_check(tenantId: string, path: 'user' | 'service'): QuotaCheck {
  return { tenantId, path, userId: path === 'user' ? 'u1' : null, internalCaller: null, feature: 'optimize_analyze', route: '/' };
}
