/**
 * website_projects: Veroeffentlichungsspalten nur serverseitig schreibbar.
 * Rein dateibasiert, kein Live-DB-Zugriff. Das Verhalten unter echten Rollen
 * prueft test/runtime/db/website-projects-publish-guard.db.test.ts in CI.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(__dirname, '../..');
const file = '20261207153000_website_projects_guard_publish_columns.sql';
const migration = resolve(root, 'supabase/migrations', file);
const rollback = resolve(root, 'supabase/rollback', file);
const sql = readFileSync(migration, 'utf8');
const rb = readFileSync(rollback, 'utf8');
const code = sql
  .split('\n')
  .filter((l) => !l.trim().startsWith('--'))
  .join('\n');

const PROTECTED = [
  'status',
  'deployment_url',
  'preview_url',
  'cloudflare_project_id',
  'cloudflare_r2_bucket',
  'last_deployed_at',
  'last_successful_deployment',
  'compliance_score',
  'compliance_last_checked_at',
  'compliance_findings',
];

describe('Migration 20261207153000 website_projects publish guard', () => {
  it('liegt mit Rollback vor und traegt den Freigabe-Hinweis', () => {
    expect(existsSync(migration)).toBe(true);
    expect(existsSync(rollback)).toBe(true);
    expect(sql).toMatch(/NICHT OHNE FREIGABE/);
    expect(rb).toMatch(/NICHT OHNE FREIGABE/);
  });

  it('legt einen BEFORE INSERT OR UPDATE-Trigger auf public.website_projects an', () => {
    expect(code).toMatch(
      /CREATE TRIGGER website_projects_guard_publish_columns\s+BEFORE INSERT OR UPDATE ON public\.website_projects\s+FOR EACH ROW EXECUTE FUNCTION public\.tg_website_projects_guard_publish_columns\(\)/,
    );
  });

  it('Triggerfunktion: SECURITY INVOKER, search_path gesetzt, Fehlercode 42501', () => {
    expect(code).toMatch(/SECURITY INVOKER/);
    expect(code).not.toMatch(/SECURITY DEFINER/);
    expect(code).toMatch(/SET search_path = pg_catalog, public/);
    expect(code).toMatch(/ERRCODE = '42501'/);
  });

  it('nur eine feste Liste von Server-Rollen ist ausgenommen (fail-closed)', () => {
    expect(code).toMatch(/IF current_user IN \('service_role', 'postgres', 'supabase_admin'\) THEN\s+RETURN NEW;/);
    expect(code).not.toMatch(/current_user IN \([^)]*authenticated/);
  });

  it('schuetzt alle Veroeffentlichungs- und Compliance-Spalten', () => {
    for (const col of PROTECTED) {
      expect(code).toContain(`'${col}'`);
    }
  });

  it('INSERT nur als draft; tenant_id und configuration.siteos_* geschuetzt', () => {
    expect(code).toMatch(/NEW\.status IS DISTINCT FROM 'draft'/);
    expect(code).toMatch(/NEW\.tenant_id IS DISTINCT FROM OLD\.tenant_id/);
    expect(code).toMatch(/LIKE 'siteos\\_%'/);
  });

  it('ist additiv: keine Policy-, Spalten- oder Datenaenderung', () => {
    expect(code).not.toMatch(/\bDROP\s+(TABLE|COLUMN|POLICY|FUNCTION)\b/i);
    expect(code).not.toMatch(/\bALTER\s+TABLE\b/i);
    expect(code).not.toMatch(/\bCREATE\s+POLICY\b/i);
    expect(code).not.toMatch(/\b(DELETE\s+FROM|TRUNCATE)\b/i);
    expect(code).not.toMatch(/\bUPDATE\s+public\./i);
  });

  it('Rollback entfernt nur Trigger und Funktion', () => {
    expect(rb).toMatch(/DROP TRIGGER IF EXISTS website_projects_guard_publish_columns ON public\.website_projects/);
    expect(rb).toMatch(/DROP FUNCTION IF EXISTS public\.tg_website_projects_guard_publish_columns\(\)/);
    expect(rb).not.toMatch(/DROP (TABLE|POLICY|COLUMN)/i);
  });
});
