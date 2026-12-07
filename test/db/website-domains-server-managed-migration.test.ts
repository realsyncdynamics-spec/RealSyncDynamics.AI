/**
 * P1-03: website_domains nur serverseitig schreibbar, verifizierte Domains
 * nur fuer service_role lesbar. Rein dateibasiert, kein DB-Zugriff. Das
 * Verhalten unter echten Rollen prueft
 * test/runtime/db/website-domains-server-managed.db.test.ts in CI.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(__dirname, '../..');
const VERSION = '20261207170000';
const file = `${VERSION}_website_domains_server_managed.sql`;
const migration = resolve(root, 'supabase/migrations', file);
const rollback = resolve(root, 'supabase/rollback', file);
const sql = readFileSync(migration, 'utf8');
const rb = readFileSync(rollback, 'utf8');
const code = sql
  .split('\n')
  .filter((l) => !l.trim().startsWith('--'))
  .join('\n');
const rbCode = rb
  .split('\n')
  .filter((l) => !l.trim().startsWith('--'))
  .join('\n');

describe(`Migration ${VERSION} website_domains server-managed`, () => {
  it('liegt mit Rollback vor und traegt den Freigabe-Hinweis', () => {
    expect(existsSync(migration)).toBe(true);
    expect(existsSync(rollback)).toBe(true);
    expect(sql).toMatch(/NICHT OHNE FREIGABE/);
    expect(rb).toMatch(/NICHT OHNE FREIGABE/);
  });

  it('Version ist eindeutig (auch gegen #2599 …143000, #2594 …150000, #2605 …153000)', () => {
    const same = readdirSync(resolve(root, 'supabase/migrations')).filter((f) => f.startsWith(`${VERSION}_`));
    expect(same).toEqual([file]);
    expect(['20261207143000', '20261207150000', '20261207153000']).not.toContain(VERSION);
  });

  it('Schreibsperre: BEFORE INSERT OR UPDATE OR DELETE, nur Server-Rollen ausgenommen', () => {
    expect(code).toMatch(
      /CREATE TRIGGER website_domains_server_only\s+BEFORE INSERT OR UPDATE OR DELETE ON public\.website_domains\s+FOR EACH ROW EXECUTE FUNCTION public\.tg_website_domains_server_only\(\)/,
    );
    expect(code).toMatch(/IF current_user IN \('service_role', 'postgres', 'supabase_admin'\) THEN/);
    expect(code).not.toMatch(/current_user IN \([^)]*authenticated/);
    expect(code).toMatch(/ERRCODE = '42501'/);
  });

  it('Mandanten-Abgleich Domain ↔ Projekt fuer alle Rollen', () => {
    expect(code).toMatch(/CREATE TRIGGER website_domains_tenant_matches_project\s+BEFORE INSERT OR UPDATE OF tenant_id, project_id ON public\.website_domains/);
    expect(code).toMatch(/v_tenant IS NULL OR v_tenant IS DISTINCT FROM NEW\.tenant_id/);
  });

  it('Triggerfunktionen mit festem search_path; Schreibsperre SECURITY INVOKER', () => {
    const guard = code.slice(code.indexOf('FUNCTION public.tg_website_domains_server_only()'), code.indexOf('$fn$;'));
    expect(guard).toMatch(/SECURITY INVOKER/);
    expect(code.match(/SET search_path = pg_catalog, public/g)?.length).toBe(3);
  });

  it('verifizierte Domains: nur active + dns_validated_at + aktuelles Pages-Projekt, nur service_role', () => {
    const fn = code.slice(code.indexOf('FUNCTION public.site_verified_custom_domains'));
    expect(fn).toMatch(/d\.cloudflare_status = 'active'/);
    expect(fn).toMatch(/d\.dns_validated_at IS NOT NULL/);
    expect(fn).toMatch(/d\.is_active IS TRUE/);
    expect(fn).toMatch(/d\.domain_type = 'custom'/);
    expect(fn).toMatch(/p\.tenant_id = d\.tenant_id/);
    expect(fn).toMatch(/d\.cloudflare_pages_project = \(p\.configuration ->> 'siteos_cloudflare_project_name'\)/);
    expect(code).toMatch(/REVOKE ALL ON FUNCTION public\.site_verified_custom_domains\(uuid\) FROM PUBLIC/);
    expect(code).toMatch(/REVOKE ALL ON FUNCTION public\.site_verified_custom_domains\(uuid\) FROM anon/);
    expect(code).toMatch(/REVOKE ALL ON FUNCTION public\.site_verified_custom_domains\(uuid\) FROM authenticated/);
    expect(code).toMatch(/GRANT EXECUTE ON FUNCTION public\.site_verified_custom_domains\(uuid\) TO service_role/);
    expect(code).not.toMatch(/GRANT [^;]* TO (anon|authenticated)/);
  });

  it('ist additiv: nur ADD COLUMN, keine Policy-, Daten- oder Loeschaenderung', () => {
    expect(code).not.toMatch(/\bDROP\s+(TABLE|COLUMN|POLICY|FUNCTION|INDEX)\b/i);
    expect(code).not.toMatch(/\bCREATE\s+POLICY\b/i);
    expect(code).not.toMatch(/\b(DELETE\s+FROM|TRUNCATE)\b/i);
    expect(code).not.toMatch(/\bUPDATE\s+public\./i);
    const alters = code.match(/ALTER TABLE[\s\S]*?;/g) ?? [];
    expect(alters).toHaveLength(1);
    expect(alters[0]).not.toMatch(/\b(DROP|ALTER COLUMN|RENAME|TYPE)\b/i);
    expect(alters[0]!.match(/ADD COLUMN IF NOT EXISTS/g)?.length).toBe(3);
  });

  it('Rollback entfernt nur Trigger und Funktionen, Spalten bleiben', () => {
    expect(rbCode).toMatch(/DROP FUNCTION IF EXISTS public\.site_verified_custom_domains\(uuid\)/);
    expect(rbCode).toMatch(/DROP TRIGGER IF EXISTS website_domains_server_only ON public\.website_domains/);
    expect(rbCode).toMatch(/DROP TRIGGER IF EXISTS website_domains_tenant_matches_project ON public\.website_domains/);
    expect(rbCode).not.toMatch(/DROP COLUMN|DROP TABLE|DELETE FROM|TRUNCATE/i);
  });
});
