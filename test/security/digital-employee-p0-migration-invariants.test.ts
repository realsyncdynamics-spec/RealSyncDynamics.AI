import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const MIGRATION_PATH = join(
  ROOT,
  'supabase/migrations/20261220031500_digital_employee_avatar_persistence.sql',
);
const ROLLBACK_PATH = join(
  ROOT,
  'supabase/rollback/20261220031500_digital_employee_avatar_persistence.sql',
);
const ACL_GUARD_PATH = join(ROOT, 'scripts/check-function-acl-drift.mjs');

const REQUIRED_TABLES = [
  'media_voice_consents',
  'avatar_studio_avatars',
  'avatar_studio_projects',
  'avatar_studio_media',
  'digital_employee_profiles',
  'webhook_event_dedup',
] as const;

describe('Phase P0 · Migration 20261220031500 Sicherheits- & RLS-Invarianten', () => {
  const sql = readFileSync(MIGRATION_PATH, 'utf8');
  const rollbackSql = readFileSync(ROLLBACK_PATH, 'utf8');
  const aclGuard = readFileSync(ACL_GUARD_PATH, 'utf8');

  it('legt alle sechs P0-Tabellen additiv mit tenant_id-FK auf public.tenants an und enthält keine destruktiven Tabellen-Drops', () => {
    for (const tbl of REQUIRED_TABLES) {
      expect(sql).toMatch(new RegExp(`CREATE\\s+TABLE\\s+IF\\s+NOT\\s+EXISTS\\s+public\\.${tbl}\\b`, 'i'));
    }
    // Keine destruktiven DROP TABLE Befehle im unkommentierten SQL
    const cleanSql = sql.replace(/--[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(cleanSql).not.toMatch(/\bDROP\s+TABLE\b/i);
    // Gemeinsamer Mitarbeiter erweitert public.bots 1:1 (keine zweite Bot-Welt)
    expect(cleanSql).toMatch(/bot_id\s+UUID\s+NOT\s+NULL\s+REFERENCES\s+public\.bots\(id\)\s+ON\s+DELETE\s+CASCADE/i);
    expect(cleanSql).toMatch(/UNIQUE\s*\(\s*bot_id\s*\)/i);
  });

  it('erzwingt ENABLE + FORCE ROW LEVEL SECURITY sowie REVOKE ALL FROM anon, authenticated auf allen neuen Tabellen', () => {
    expect(sql).toContain('ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain('FORCE ROW LEVEL SECURITY');
    expect(sql).toContain('REVOKE ALL ON public.%1$I FROM anon, authenticated');
    for (const tbl of REQUIRED_TABLES) {
      expect(sql).toContain(`'${tbl}'`);
    }
    // webhook_event_dedup bekommt KEIN Client-INSERT/UPDATE/DELETE Grant
    expect(sql).not.toMatch(/GRANT\s+(INSERT|UPDATE|DELETE|ALL)[^;]*webhook_event_dedup\s+TO\s+(anon|authenticated)/i);
  });

  it('sperrt Trigger-Funktionen und claim_webhook_event für Client-Rollen und registriert sie im Function-ACL-Drift-Guard', () => {
    const internalFns = [
      'media_voice_consents_guard',
      'digital_employee_enforce_tenant_consistency',
      'claim_webhook_event',
    ];
    for (const fn of internalFns) {
      expect(sql).toMatch(new RegExp(`REVOKE\\s+ALL\\s+ON\\s+FUNCTION\\s+public\\.${fn}\\([^)]*\\)\\s+FROM\\s+PUBLIC,\\s*anon,\\s*authenticated`, 'i'));
      expect(aclGuard).toContain(`'${fn}'`);
    }
    expect(sql).toMatch(/GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.claim_webhook_event\([^)]*\)\s+TO\s+service_role/i);
  });

  it('legt den Storage-Bucket avatar-studio-media privat (public = false) an und vergibt keine public-Rollen-Policies auf storage.objects', () => {
    expect(sql).toMatch(/INSERT\s+INTO\s+storage\.buckets\s*\(\s*id\s*,\s*name\s*,\s*public\s*\)\s*VALUES\s*\(\s*'avatar-studio-media'\s*,\s*'avatar-studio-media'\s*,\s*false\s*\)/i);
    const storagePolicies = sql.match(/CREATE\s+POLICY\s+avatar_studio_media_objects_[a-z]+\s+ON\s+storage\.objects[^;]+;/gi) ?? [];
    expect(storagePolicies.length).toBe(4);
    for (const pol of storagePolicies) {
      expect(pol).toMatch(/\bTO\s+authenticated\b/i);
      expect(pol).not.toMatch(/\bTO\s+(public|anon)\b/i);
    }
  });

  it('besitzt ein vollständiges, symmetrisches Rollback-Skript unter supabase/rollback/', () => {
    for (const tbl of REQUIRED_TABLES) {
      expect(rollbackSql).toMatch(new RegExp(`DROP\\s+TABLE\\s+IF\\s+EXISTS\\s+public\\.${tbl}\\b`, 'i'));
    }
    expect(rollbackSql).toContain('DROP FUNCTION IF EXISTS public.claim_webhook_event');
    expect(rollbackSql).toContain('DROP FUNCTION IF EXISTS public.digital_employee_enforce_tenant_consistency');
    expect(rollbackSql).toContain('DROP FUNCTION IF EXISTS public.media_voice_consents_guard');
  });
});
