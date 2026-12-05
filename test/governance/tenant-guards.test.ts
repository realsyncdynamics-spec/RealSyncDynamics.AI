import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

/**
 * Sicherheitsbefunde K1, H1, M1, N1, N2, N3 (29.11.2026).
 *
 * Gemeinsames Muster: Die Function lief mit Service-Role und übernahm
 * tenant_id ungeprüft aus dem Request-Body. Damit konnte jeder mit einem
 * gültigen JWT – auch dem öffentlichen Anon-Key – in fremden Mandanten lesen
 * oder schreiben. Der Fix nutzt ausschließlich die vorhandenen Helfer aus
 * supabase/functions/_shared/auth.ts.
 */

function source(slug: string): string {
  return readFileSync(`supabase/functions/${slug}/index.ts`, 'utf8');
}

describe('K1 webhook-deliver: entfernt (E-06)', () => {
  it('der Function-Ordner existiert nicht mehr', () => {
    expect(existsSync('supabase/functions/webhook-deliver')).toBe(false);
  });

  it('steht nicht mehr in der Produktionsliste', () => {
    const list = readFileSync('src/config/production-edge-functions.ts', 'utf8');
    expect(list).not.toMatch(/^\s*'webhook-deliver',$/m);
  });
});

describe('H1 train-forecast-models: Login und Mitgliedschaft', () => {
  const src = source('train-forecast-models');

  it('liest das JWT nicht mehr ungeprüft mit jwtDecode', () => {
    expect(src).not.toMatch(/jwt-decode/);
    expect(src).not.toMatch(/jwtDecode\(/);
  });

  it('prüft Mitgliedschaft mit den Rollen owner, admin, editor (E-07)', () => {
    expect(src).toMatch(/requireAuthAndTenant\(req, body\.tenant_id, TRAINING_ROLES\)/);
    expect(src).toMatch(/TRAINING_ROLES = \['owner', 'admin', 'editor'\]/);
  });

  it('verwendet danach nur noch die geprüfte tenantId', () => {
    const afterGate = src.slice(src.indexOf('if (ctx instanceof Response) return ctx'));
    expect(afterGate).not.toMatch(/body\.tenant_id/);
  });
});

describe('M1 nis2-deadline-calculator: Service-Role oder Mitglied', () => {
  const src = source('nis2-deadline-calculator');

  it('lässt Service-Role durch und prüft sonst die Mitgliedschaft', () => {
    expect(src).toMatch(/requireServiceRole\(req\) === null/);
    expect(src).toMatch(/requireAuthAndTenant\(req, body\.tenant_id, NIS2_ROLES\)/);
  });

  it('prüft vor dem ersten Service-Role-Zugriff', () => {
    expect(src.indexOf('requireAuthAndTenant(')).toBeLessThan(src.indexOf(".from('incidents')"));
  });
});

describe('N1 cookie-scan-deep: Speichern nur für Mitglieder', () => {
  const src = source('cookie-scan-deep');

  it('prüft die Mitgliedschaft, sobald tenant_id gesetzt ist', () => {
    expect(src).toMatch(/if \(body\.tenant_id\) \{\s*persistClient = await requireAuthAndTenant\(req, body\.tenant_id, PERSIST_ROLES\)/);
  });

  it('prüft vor dem Scan, nicht erst beim Speichern', () => {
    expect(src.indexOf('requireAuthAndTenant(req')).toBeLessThan(src.indexOf('const targetUrl'));
  });

  it('schreibt gdpr_audits nur mit der geprüften tenantId', () => {
    expect(src).toMatch(/tenant_id: persistClient\.tenantId/);
    expect(src).not.toMatch(/tenant_id: body\.tenant_id/);
  });
});

describe('N2 dashboard-digest-generate: Service-Role oder Mitglied (Einzelmandant)', () => {
  const src = source('dashboard-digest-generate');

  it('Lauf über alle Mandanten nur mit Service-Role', () => {
    expect(src).toMatch(/const isServiceCaller = requireServiceRole\(req\) === null;/);
    expect(src).toMatch(/if \(!body\.tenant_id\) \{\s*return jsonError\(401/);
  });

  it('Einzelmandant: Mitglied mit owner/admin (Admin-Ansicht bleibt nutzbar)', () => {
    expect(src).toMatch(/requireAuthAndTenant\(req, body\.tenant_id, DIGEST_ROLES\)/);
    expect(src).toMatch(/DIGEST_ROLES = \['owner', 'admin'\]/);
  });

  it('prüft, bevor der Service-Role-Client entsteht', () => {
    const create = src.indexOf('createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY');
    expect(src.indexOf('requireServiceRole(req)')).toBeLessThan(create);
    expect(src.indexOf('requireAuthAndTenant(req')).toBeLessThan(create);
  });
});

/**
 * Regressionsschutz: Eine neue Function, die mit Service-Role arbeitet und
 * tenant_id aus dem Body liest, braucht ein erkennbares Gate. Die Liste
 * unten enthält die am 29.11.2026 einzeln geprüften Ausnahmen (eigene
 * Prüfung über Vault-Token, Provider-Secret oder bewusst öffentliche
 * Zuordnung über bot_id). Eine neue Ausnahme braucht eine Begründung.
 */
const REVIEWED_EXCEPTIONS = new Set([
  'agent-os-runner', // Bearer-Token aus Vault (agent_os_runner_token)
  'appointment-book', // öffentlich, Zuordnung über Bot und Capability
  'bot-chat', // öffentlich, Zuordnung über (tenant_id, bot_id), Rate-Limit
  'order-intake', // öffentlich, Zuordnung über resolveBot
  'telegram-webhook', // Provider-Secret X-Telegram-Bot-Api-Secret-Token
  'tenant-branding-get', // liest nur öffentliches Branding
  'compliance-alert-trigger', // exakter Service-Role-Vergleich
  'governance-risk-escalate', // exakter Service-Role-Vergleich
  'memory-confidence-trigger', // exakter Service-Role-Vergleich
]);

const GATE = /requireUser|requireAuthAndTenant|requireTenantMembership|requireServiceRole|auth\.getUser|getUser\(|timingSafeEqual|is_tenant_member|CRON_SECRET|constructEvent/;
const BODY_TENANT = /body\.tenant_id/;

describe('N3 invoice-email: nur Service-Role (Aufrufer stripe-webhook)', () => {
  it('weist alle anderen Aufrufer ab', () => {
    expect(source('invoice-email')).toMatch(/const denied = requireServiceRole\(req\);\s*if \(denied\) return denied;/);
  });

  it('stripe-webhook ruft weiterhin mit Service-Role-Bearer auf', () => {
    expect(source('stripe-webhook')).toMatch(/invoice-email[\s\S]{0,400}Authorization: `Bearer \$\{Deno\.env\.get\('SUPABASE_SERVICE_ROLE_KEY'\)\}`/);
  });
});

describe('Regressionsschutz: Service-Role mit tenant_id aus dem Body braucht ein Gate', () => {
  it('jede solche Function hat ein Gate oder steht als geprüfte Ausnahme fest', () => {
    const offen: string[] = [];
    for (const slug of readdirSync('supabase/functions')) {
      if (slug.startsWith('_')) continue;
      const file = `supabase/functions/${slug}/index.ts`;
      if (!existsSync(file)) continue;
      const src = readFileSync(file, 'utf8');
      if (!src.includes('SERVICE_ROLE')) continue;
      if (!BODY_TENANT.test(src)) continue;
      if (GATE.test(src) || REVIEWED_EXCEPTIONS.has(slug)) continue;
      offen.push(slug);
    }
    expect(offen, `Functions ohne erkennbares Gate: ${offen.join(', ')}`).toEqual([]);
  });
});
