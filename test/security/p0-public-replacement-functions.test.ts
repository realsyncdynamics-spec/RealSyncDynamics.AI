import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';

/**
 * P0-Ersatzwege für die anonymen RPCs platform_stats und audit_share_get.
 *
 * Seit 12.12.2026 laufen beide als Unterpfade der öffentlichen Function
 * `gdpr-audit` (/gdpr-audit/share, /gdpr-audit/platform-stats), weil das
 * Projekt keine neuen Function-Slots anlegen kann (Plan-Limit, Lauf #601 →
 * HTTP 402). Die Tests sichern: Host ist öffentlich deklariert und im
 * Lint-Set, die Routen werden vor dem Scan-Handler abgezweigt, Token wird
 * validiert, Rate-Limit greift vor dem RPC, keine Rohfehler nach außen.
 */

const HOST = 'gdpr-audit';
const shared = () => readFileSync('supabase/functions/_shared/public-replacements.ts', 'utf8');
const host = () => readFileSync(`supabase/functions/${HOST}/index.ts`, 'utf8');

function stanza(slug: string): string {
  const toml = readFileSync('supabase/config.toml', 'utf8');
  const kopf = `[functions.${slug}]`;
  const start = toml.indexOf(kopf);
  expect(start).toBeGreaterThan(-1);
  const rest = toml.slice(start + kopf.length);
  const next = rest.search(/\n\[/);
  return rest.slice(0, next === -1 ? rest.length : next);
}

describe('P0 öffentliche Ersatzwege in gdpr-audit', () => {
  it('Host gdpr-audit steht auf verify_jwt = false und im Lint-Set', () => {
    expect(stanza(HOST)).toMatch(/verify_jwt\s*=\s*false/);
    expect(readFileSync('scripts/pre-deploy-lint.mjs', 'utf8')).toContain(`'${HOST}'`);
  });

  it('keine eigenen Slots mehr für audit-share-get / public-platform-stats', () => {
    expect(existsSync('supabase/functions/audit-share-get/index.ts')).toBe(false);
    expect(existsSync('supabase/functions/public-platform-stats/index.ts')).toBe(false);
  });

  it('gdpr-audit zweigt die Unterpfade vor dem Scan-Handler ab', () => {
    const src = host();
    const route = src.indexOf('matchPublicReplacementRoute(new URL(req.url).pathname)');
    const audit = src.indexOf('await handleAudit(req, state)');
    expect(route).toBeGreaterThan(-1);
    expect(audit).toBeGreaterThan(route);
  });

  it('share validiert das Token als UUID und begrenzt vor dem RPC', () => {
    const src = shared();
    expect(src).toContain("if (!UUID_RE.test(token)) return err(400");
    const limit = src.indexOf("'public:audit-share:ip'");
    const rpc = src.indexOf("admin.rpc('audit_share_get'");
    expect(limit).toBeGreaterThan(-1);
    expect(rpc).toBeGreaterThan(limit);
  });

  it('platform-stats begrenzt vor dem RPC und gibt keine Rohfehler aus', () => {
    const src = shared();
    expect(src.indexOf("admin.rpc('platform_stats')")).toBeGreaterThan(src.indexOf("'public:platform-stats:ip'"));
    expect(src).not.toMatch(/err\(500, 'INTERNAL', error\.message\)/);
    expect(src).not.toMatch(/error\?\.message \?\? 'platform_stats empty'\)/);
  });
});
