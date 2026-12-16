// M1 CP-02: Not-Aus (Kill Switch) je Mandant über das bestehende Feld
// `public.agent_configuration.enabled` (keine Migration).
//
// Geprüft:
//   - Leser: keine Zeile → aktiv, enabled=false → gesperrt, true/NULL → aktiv,
//     Lesefehler / fehlender Client / fehlender Mandant → wirft
//   - ai-gateway: gesperrt → 403 AGENT_DISABLED ohne PDP, Kontingent,
//     Evidence-Reservierung und Provider; Evidence nur `ai:call_blocked` mit
//     Grund `kill_switch`; Lesefehler → 503 KILL_SWITCH_UNAVAILABLE; kein
//     Eintrag → durch; Mandant aus dem Principal; frisch pro Aufruf
//   - enterprise-ai-os-agents-run: guardAgentRun analog (403/503/durch, Audit
//     `ai:call_blocked`) und Verdrahtung vor executeAgent
//   - index.ts verdrahtet den Not-Aus; Onboarding setzt `enabled` nicht zurück

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  createAiGatewayHandler,
  type AiEvidenceEventInsert,
  type GatewayHandlerDeps,
  type GatewayLike,
  type VerifiedAuth,
} from '../../supabase/functions/ai-gateway/handler.ts';
import { mintTenantAssertion, TENANT_ASSERTION_HEADER } from '../../supabase/functions/_shared/aiGateway/serviceTenant.ts';
import {
  AGENT_DISABLED_CODE,
  KILL_SWITCH_REASON,
  KILL_SWITCH_UNAVAILABLE_CODE,
  guardAgentRun,
  readAgentKillSwitch,
  type KillSwitchClient,
  type KillSwitchState,
} from '../../supabase/functions/_shared/agentKillSwitch.ts';

const ROOT = resolve(__dirname, '../..');
const USER_TOKEN = 'eyJhbGciOiJIUzI1NiJ9.user-u1.sig';
const INTERNAL_KEY = 'k'.repeat(48);
const TENANT_SIGNING_KEY = 's'.repeat(48);
const T1 = '11111111-1111-4111-8111-111111111111';
const T2 = '22222222-2222-4222-8222-222222222222';
const URL_OP = 'https://x.supabase.co/functions/v1/ai-gateway';
const URL_CHAT = 'https://x.supabase.co/functions/v1/ai-gateway/v1/chat/completions';

// ── Fake-DB für agent_configuration / enterprise_ai_audit_events ──────────

interface FakeDb {
  client: KillSwitchClient;
  rows: Map<string, { enabled: boolean | null }>;
  reads: string[];
  audits: Record<string, unknown>[];
  failRead: boolean;
  failAudit: boolean;
}

function fakeDb(): FakeDb {
  const db: FakeDb = { client: null as unknown as KillSwitchClient, rows: new Map(), reads: [], audits: [], failRead: false, failAudit: false };
  db.client = {
    from(table: string) {
      if (table === 'agent_configuration') {
        let tenant: string | null = null;
        const q = {
          select: (cols: string) => { expect(cols).toBe('enabled'); return q; },
          eq: (col: string, v: string) => { expect(col).toBe('tenant_id'); tenant = v; return q; },
          maybeSingle: async () => {
            db.reads.push(tenant ?? '');
            if (db.failRead) return { data: null, error: { message: 'connection refused' } };
            const row = tenant ? db.rows.get(tenant) : undefined;
            return { data: row ? { ...row } : null, error: null };
          },
        };
        return q;
      }
      if (table === 'enterprise_ai_audit_events') {
        return {
          insert: async (row: Record<string, unknown>) => {
            if (db.failAudit) return { error: { message: 'insert failed' } };
            db.audits.push(row);
            return { error: null };
          },
        };
      }
      throw new Error(`unexpected table ${table}`);
    },
  };
  return db;
}

describe('readAgentKillSwitch', () => {
  it('kein Eintrag → aktiv', async () => {
    const db = fakeDb();
    expect(await readAgentKillSwitch(db.client, T1)).toBe('active');
    expect(db.reads).toEqual([T1]);
  });

  it('enabled = false → gesperrt', async () => {
    const db = fakeDb();
    db.rows.set(T1, { enabled: false });
    expect(await readAgentKillSwitch(db.client, T1)).toBe('disabled');
  });

  it('enabled = true bzw. NULL → aktiv (nur ein ausdrückliches false sperrt)', async () => {
    const db = fakeDb();
    db.rows.set(T1, { enabled: true });
    db.rows.set(T2, { enabled: null });
    expect(await readAgentKillSwitch(db.client, T1)).toBe('active');
    expect(await readAgentKillSwitch(db.client, T2)).toBe('active');
  });

  it('Lesefehler, fehlender Client oder Mandant → wirft (fail-closed)', async () => {
    const db = fakeDb();
    db.failRead = true;
    await expect(readAgentKillSwitch(db.client, T1)).rejects.toThrow(/kill switch read failed/);
    await expect(readAgentKillSwitch(null, T1)).rejects.toThrow(/not configured/);
    await expect(readAgentKillSwitch(fakeDb().client, '')).rejects.toThrow(/without tenant/);
  });
});

// ── ai-gateway ─────────────────────────────────────────────────────────────

function jsonErr(status: number, code: string, message: string): Response {
  return new Response(JSON.stringify({ ok: false, error: { code, message } }), { status });
}

async function fakeAuth(req: Request, tenant: string | null | undefined): Promise<VerifiedAuth | Response> {
  if (req.headers.get('Authorization') !== `Bearer ${USER_TOKEN}`) return jsonErr(401, 'UNAUTHORIZED', 'no user');
  if (!tenant) return jsonErr(400, 'BAD_REQUEST', 'tenant_id is required');
  if (tenant !== T1) return jsonErr(403, 'FORBIDDEN', 'not a member');
  return { user: { id: 'u1' }, tenantId: tenant, admin: {} };
}

type KsMode = 'active' | 'disabled' | 'throws' | 'invalid' | 'absent' | 'db';

function harness(mode: KsMode = 'active', db?: FakeDb) {
  const ksCalls: string[] = [];
  const evidence: AiEvidenceEventInsert[] = [];
  const order: string[] = [];
  let providerCalls = 0;
  const reply = async () => {
    providerCalls += 1;
    order.push('provider');
    return { provider: 'ollama', model: 'm', output: 'ok', usage: { input_tokens: 3, output_tokens: 4 } };
  };
  const gateway: GatewayLike = {
    health: async () => ({ ok: true }),
    generate: reply,
    extractJson: async () => ({ ...(await reply()), output: { ok: true } }),
    embed: async () => ({ ...(await reply()), output: [0.1] }),
    async *generateStream() {
      providerCalls += 1;
      order.push('provider');
      yield { event: 'delta', text: 'ok' };
      yield { event: 'done', usage: { total_tokens: 7 } };
    },
  };
  const deps: GatewayHandlerDeps = {
    env: (n) => (n === 'AI_GATEWAY_INTERNAL_KEY' ? INTERNAL_KEY : n === 'AI_GATEWAY_TENANT_SIGNING_KEY' ? TENANT_SIGNING_KEY : undefined),
    requireAuthAndTenant: fakeAuth,
    gateBuilder: async () => null,
    buildGateway: async () => gateway,
    pdpCheck: async () => { order.push('pdp'); return null; },
    providerTarget: () => ({ provider: 'ollama', localRegion: 'eu' }),
    anonAuditLog: async () => null,
    log: () => {},
    recordEvidence: async (e) => { order.push(e.event_type); evidence.push(e); },
    recordUsage: async () => {},
    checkQuota: async () => { order.push('quota'); return { ok: true }; },
    ...(mode === 'absent' ? {} : {
      checkKillSwitch: async (tenantId: string): Promise<KillSwitchState> => {
        order.push('kill_switch');
        ksCalls.push(tenantId);
        if (mode === 'db') return await readAgentKillSwitch(db!.client, tenantId);
        if (mode === 'throws') throw new Error('db down');
        if (mode === 'invalid') return 'maybe' as unknown as KillSwitchState;
        return mode;
      },
    }),
  };
  return { handler: createAiGatewayHandler(deps), ksCalls, evidence, order, providerCalls: () => providerCalls };
}

const base = { op: 'generate', tenant_id: T1, feature: 'governance_ai_workspace', task_type: 'chat', model_profile: 'fast-local', input: 'Hallo' };
const user = { Authorization: `Bearer ${USER_TOKEN}` };
const internal = { 'x-internal-key': INTERNAL_KEY, 'x-internal-caller': 'governance-agent' };

function opReq(body: Record<string, unknown>, headers: Record<string, string>): Request {
  return new Request(URL_OP, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
}

function chatReq(extra: Record<string, unknown> = {}): Request {
  return new Request(URL_CHAT, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...user },
    body: JSON.stringify({ model: 'fast-local', messages: [{ role: 'user', content: 'hi' }], tenant_id: T1, ...extra }),
  });
}

async function codeOf(res: Response): Promise<string> {
  return ((await res.json()) as { error: { code: string } }).error.code;
}

describe('ai-gateway — Not-Aus je Mandant (M1 CP-02)', () => {
  it('kein Not-Aus: Verhalten unverändert, Reihenfolge Not-Aus → PDP → Kontingent → Evidence → Provider', async () => {
    const h = harness('active');
    const res = await h.handler(opReq(base, user));
    expect(res.status).toBe(200);
    expect(h.order.slice(0, 5)).toEqual(['kill_switch', 'pdp', 'quota', 'ai:call_started', 'provider']);
  });

  it('enabled=false: 403 AGENT_DISABLED, kein PDP/Kontingent/Provider, nur ai:call_blocked mit Grund kill_switch', async () => {
    const h = harness('disabled');
    const res = await h.handler(opReq(base, user));
    expect(res.status).toBe(403);
    expect(await codeOf(res)).toBe(AGENT_DISABLED_CODE);
    expect(h.providerCalls()).toBe(0);
    expect(h.order).toEqual(['kill_switch', 'ai:call_blocked']);
    expect(h.evidence).toHaveLength(1);
    const ev = h.evidence[0].evidence;
    expect(ev.reasons).toEqual([KILL_SWITCH_REASON, AGENT_DISABLED_CODE]);
    expect(ev.error_code).toBe(AGENT_DISABLED_CODE);
    expect(ev.stage).toBe('blocked');
    expect(h.evidence[0].tenant_id).toBe(T1);
  });

  it('Lesefehler: 503 KILL_SWITCH_UNAVAILABLE, kein Provider (fail-closed)', async () => {
    const h = harness('throws');
    const res = await h.handler(opReq(base, user));
    expect(res.status).toBe(503);
    expect(await codeOf(res)).toBe(KILL_SWITCH_UNAVAILABLE_CODE);
    expect(h.providerCalls()).toBe(0);
    expect(h.order).toEqual(['kill_switch', 'ai:call_blocked']);
    expect(h.evidence[0].evidence.reasons).toEqual([KILL_SWITCH_REASON, KILL_SWITCH_UNAVAILABLE_CODE]);
  });

  it('unklare Antwort gilt als Fehler, nicht als Freigabe (503)', async () => {
    const h = harness('invalid');
    const res = await h.handler(opReq(base, user));
    expect(res.status).toBe(503);
    expect(h.providerCalls()).toBe(0);
  });

  it('Mandant kommt aus der Auth, nicht aus Body-Feldern', async () => {
    const h = harness('active');
    await h.handler(opReq({ ...base, tenant: T2, agent_enabled: true, kill_switch: false }, user));
    expect(h.ksCalls).toEqual([T1]);
  });

  it('Stream und chat/completions (auch Stream): gesperrt → 403 ohne Provider', async () => {
    for (const req of [opReq({ ...base, op: 'stream' }, user), chatReq(), chatReq({ stream: true })]) {
      const h = harness('disabled');
      const res = await h.handler(req);
      expect(res.status).toBe(403);
      expect(h.providerCalls()).toBe(0);
    }
  });

  it('Service-Pfad mit signiertem Mandanten: gesperrt → 403', async () => {
    const h = harness('disabled');
    const assertion = await mintTenantAssertion({ caller: 'governance-agent', tenantId: T1, signingKey: TENANT_SIGNING_KEY });
    const res = await h.handler(opReq(base, { ...internal, [TENANT_ASSERTION_HEADER]: assertion }));
    expect(res.status).toBe(403);
    expect(h.ksCalls).toEqual([T1]);
    expect(h.providerCalls()).toBe(0);
  });

  it('Service-Pfad ohne Mandant: kein Not-Aus anwendbar', async () => {
    const h = harness('disabled');
    const b: Record<string, unknown> = { ...base };
    delete b.tenant_id;
    const res = await h.handler(opReq(b, internal));
    expect(res.status).toBe(200);
    expect(h.ksCalls).toHaveLength(0);
  });

  it('mit echtem Leser: kein Eintrag → durch, enabled=false → 403, Lesefehler → 503; frisch pro Aufruf', async () => {
    const db = fakeDb();
    const h = harness('db', db);
    expect((await h.handler(opReq(base, user))).status).toBe(200);
    db.rows.set(T1, { enabled: false });
    expect((await h.handler(opReq(base, user))).status).toBe(403);
    db.rows.set(T1, { enabled: true });
    expect((await h.handler(opReq(base, user))).status).toBe(200);
    db.failRead = true;
    expect((await h.handler(opReq(base, user))).status).toBe(503);
    expect(db.reads).toEqual([T1, T1, T1, T1]);
    expect(h.providerCalls()).toBe(2);
  });
});

describe('ai-gateway index.ts verdrahtet den Not-Aus', () => {
  const gwIndex = readFileSync(resolve(ROOT, 'supabase/functions/ai-gateway/index.ts'), 'utf8');

  it('übergibt checkKillSwitch an den Handler und liest über readAgentKillSwitch', () => {
    expect(gwIndex).toMatch(/checkKillSwitch:\s*checkGatewayKillSwitch/);
    expect(gwIndex).toContain(`from '../_shared/agentKillSwitch.ts'`);
    expect(gwIndex).toMatch(/readAgentKillSwitch\(await getPdpAdmin\(\), tenantId\)/);
  });
});

// ── enterprise-ai-os-agents-run ─────────────────────────────────────────────

const cors = { 'Access-Control-Allow-Origin': '*' };

describe('enterprise-ai-os-agents-run — Not-Aus (guardAgentRun)', () => {
  it('kein Eintrag → null (Lauf erlaubt), kein Audit', async () => {
    const db = fakeDb();
    expect(await guardAgentRun({ admin: db.client, tenantId: T1, actor: 'u1', agentId: 'audit-agent', corsHeaders: cors, log: () => {} })).toBeNull();
    expect(db.audits).toHaveLength(0);
  });

  it('enabled=false → 403 AGENT_DISABLED, Audit ai:call_blocked mit Grund kill_switch', async () => {
    const db = fakeDb();
    db.rows.set(T1, { enabled: false });
    const res = await guardAgentRun({ admin: db.client, tenantId: T1, actor: 'u1', agentId: 'audit-agent', corsHeaders: cors, log: () => {} });
    expect(res?.status).toBe(403);
    expect(await codeOf(res!)).toBe(AGENT_DISABLED_CODE);
    expect(db.audits).toHaveLength(1);
    expect(db.audits[0]).toMatchObject({
      tenant_id: T1, actor: 'u1', action: 'ai:call_blocked', system_name: 'audit-agent',
      metadata: { reason: KILL_SWITCH_REASON, error_code: AGENT_DISABLED_CODE },
    });
  });

  it('Lesefehler → 503 KILL_SWITCH_UNAVAILABLE (fail-closed)', async () => {
    const db = fakeDb();
    db.failRead = true;
    const res = await guardAgentRun({ admin: db.client, tenantId: T1, actor: 'u1', agentId: 'audit-agent', corsHeaders: cors, log: () => {} });
    expect(res?.status).toBe(503);
    expect(await codeOf(res!)).toBe(KILL_SWITCH_UNAVAILABLE_CODE);
  });

  it('fehlender Client → 503', async () => {
    const res = await guardAgentRun({ admin: null, tenantId: T1, actor: 'u1', agentId: 'x', corsHeaders: cors, log: () => {} });
    expect(res?.status).toBe(503);
  });

  it('Audit-Fehler hebt die Sperre nicht auf (403 bleibt, Alarm geloggt)', async () => {
    const db = fakeDb();
    db.rows.set(T1, { enabled: false });
    db.failAudit = true;
    const logs: Record<string, unknown>[] = [];
    const res = await guardAgentRun({ admin: db.client, tenantId: T1, actor: 'u1', agentId: 'x', corsHeaders: cors, log: (l) => logs.push(l) });
    expect(res?.status).toBe(403);
    expect(logs.some((l) => l.event === 'audit_failed' && l.alert === true)).toBe(true);
  });

  it('index.ts: Not-Aus nach requireAuthAndTenant und VOR executeAgent, mit geprüftem Mandanten', () => {
    const raw = readFileSync(resolve(ROOT, 'supabase/functions/enterprise-ai-os-agents-run/index.ts'), 'utf8');
    const code = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const authIdx = code.indexOf('requireAuthAndTenant(');
    const guardIdx = code.indexOf('await guardAgentRun(');
    const runIdx = code.indexOf('await executeAgent(');
    expect(authIdx).toBeGreaterThan(-1);
    expect(guardIdx).toBeGreaterThan(authIdx);
    expect(runIdx).toBeGreaterThan(guardIdx);
    expect(code).toMatch(/guardAgentRun\(\{\s*admin:\s*auth\.admin,\s*tenantId,\s*actor,/);
    expect(code).toMatch(/if \(killed\) return killed;/);
  });
});

describe('onboarding-orchestrator hebt einen gesetzten Not-Aus nicht auf', () => {
  it('schreibt `enabled` nicht in agent_configuration', () => {
    const src = readFileSync(resolve(ROOT, 'supabase/functions/onboarding-orchestrator/index.ts'), 'utf8');
    const m = src.match(/one\(admin,'agent_configuration',\{tenant_id:tenantId\},\{([^}]*)\}/);
    expect(m, 'agent_configuration-Upsert muss existieren').toBeTruthy();
    expect(m![1]).not.toMatch(/\benabled\s*:/);
  });
});
