/**
 * P1-09 Löschkonzept für Anfragen: Migrationen 20261207191500 (Frist,
 * Prüfpfad, Status-RPC) und 20261207191600 (pg_cron-Zeitplan).
 * Rein dateibasiert, kein Live-DB-Zugriff. Verhalten unter echten Rollen:
 * test/runtime/db/site-inquiry-retention.db.test.ts (CI-Job mit Postgres).
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { RETENTION_OPTIONS, DEFAULT_RETENTION_DAYS } from '../../src/features/site-inbox/export';

const root = resolve(__dirname, '../..');
const MAIN = '20261207191500_site_inquiry_retention.sql';
const CRON = '20261207191600_site_inquiry_retention_cron.sql';
const read = (dir: string, f: string) => readFileSync(resolve(root, 'supabase', dir, f), 'utf8');
const strip = (s: string) => s.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');

const sql = strip(read('migrations', MAIN));
const cron = strip(read('migrations', CRON));

function fnBody(src: string, name: string): string {
  const start = src.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  expect(start, name).toBeGreaterThanOrEqual(0);
  const rest = src.slice(start);
  return rest.slice(0, rest.indexOf('$$;') + 3);
}

describe('Migration 20261207191500 site_inquiry_retention', () => {
  it('liegt mit Rollback vor, beide tragen den Freigabe-Hinweis', () => {
    for (const f of [MAIN, CRON]) {
      expect(existsSync(resolve(root, 'supabase/migrations', f)), f).toBe(true);
      expect(existsSync(resolve(root, 'supabase/rollback', f)), f).toBe(true);
      expect(read('migrations', f)).toMatch(/NICHT OHNE FREIGABE/);
      expect(read('rollback', f)).toMatch(/NICHT OHNE FREIGABE/);
    }
  });

  it('Fristen: nur 30/60/90/180/365, Standard 180 — identisch mit der Oberfläche', () => {
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS retention_days INTEGER NOT NULL DEFAULT 180/);
    const check = sql.match(/CHECK \(retention_days IN \(([^)]*)\)\)/);
    expect(check).not.toBeNull();
    expect(check![1]!.split(',').map((x) => Number(x.trim()))).toEqual([...RETENTION_OPTIONS]);
    expect(DEFAULT_RETENTION_DAYS).toBe(180);
  });

  it('nur additive Rechte; kein UPDATE/INSERT auf site_inquiries für Clients, nichts Destruktives', () => {
    expect(sql).toMatch(/GRANT UPDATE \(enabled, retention_days\) ON public\.site_inbox_bindings TO authenticated;/);
    expect(sql).not.toMatch(/GRANT [^;]*ON public\.site_inquiries TO [^;]*(anon|authenticated)/);
    expect(sql).not.toMatch(/GRANT [^;]*TO [^;]*anon/);
    expect(sql).not.toMatch(/DROP TABLE|DROP COLUMN|TRUNCATE|DISABLE ROW LEVEL SECURITY/i);
    expect(sql).not.toMatch(/cron\.schedule/);
  });

  it('delete_after wird im BEFORE-INSERT-Trigger aus der Frist des Eingangs gesetzt', () => {
    const body = fnBody(sql, 'site_inquiries_set_delete_after');
    expect(body).toContain('SECURITY DEFINER');
    expect(body).toContain('SET search_path = public, pg_temp');
    expect(body).toMatch(/NEW\.delete_after := NEW\.created_at \+ make_interval\(days => v_days\)/);
    expect(body).toMatch(/b\.tenant_id = NEW\.tenant_id/);
    expect(sql).toMatch(/BEFORE INSERT ON public\.site_inquiries\s+FOR EACH ROW EXECUTE FUNCTION public\.site_inquiries_set_delete_after\(\)/);
  });

  it('Fristwechsel berechnet Bestand ab Eingang neu und protokolliert', () => {
    const body = fnBody(sql, 'site_inbox_bindings_retention_changed');
    expect(body).toMatch(/SET delete_after = i\.created_at \+ make_interval\(days => NEW\.retention_days\)/);
    expect(body).toContain("'site_inbox.retention_changed'");
    expect(sql).toMatch(/AFTER UPDATE OF retention_days ON public\.site_inbox_bindings/);
  });

  it('Löschprotokoll: je Anweisung, nur Metadaten, im bestehenden Prüfpfad runtime_events', () => {
    const audit = fnBody(sql, 'site_inbox_audit');
    expect(audit).toMatch(/INSERT INTO public\.runtime_events/);
    const log = fnBody(sql, 'site_inquiries_log_deletion');
    expect(log).toContain("'site_inbox.inquiries_deleted'");
    for (const k of ['trigger', 'count', 'binding_id', 'website_project_id', 'actor_user_id']) {
      expect(log).toContain(`'${k}'`);
    }
    // Keine Inhalte der Anfrage im Protokoll.
    for (const col of ['contact_name', 'contact_email', 'contact_phone', 'message', 'preferred_slot', 'extra_fields', 'consent_text', 'ip_hash']) {
      expect(log, col).not.toContain(col);
    }
    expect(sql).toMatch(/AFTER DELETE ON public\.site_inquiries\s+REFERENCING OLD TABLE AS removed\s+FOR EACH STATEMENT/);
    // Kein eigener Prüfpfad neben runtime_events.
    expect(sql).not.toMatch(/CREATE TABLE/i);
  });

  it('Löschlauf bleibt service_role-only; interne Funktionen für Clients gesperrt', () => {
    for (const fn of [
      'site_inbox_audit\\(UUID, TEXT, JSONB\\)',
      'site_inquiries_set_delete_after\\(\\)',
      'site_inbox_bindings_retention_changed\\(\\)',
      'site_inquiries_log_deletion\\(\\)',
      'purge_expired_site_inquiries\\(\\)',
    ]) {
      expect(sql, fn).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${fn} FROM PUBLIC, anon, authenticated;`));
    }
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.purge_expired_site_inquiries\(\) TO service_role;/);
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.site_inquiry_retention_status\(\) TO authenticated, service_role;/);
  });

  it('Status-RPC erkennt nur den aktiven Job mit dem Löschlauf', () => {
    const body = fnBody(sql, 'site_inquiry_retention_status');
    expect(body).toContain("to_regclass('cron.job')");
    expect(body).toContain("jobname = 'site-inquiry-retention-daily'");
    expect(body).toMatch(/AND active/);
    expect(body).toContain('purge_expired_site_inquiries()');
  });
});

describe('Migration 20261207191600 site_inquiry_retention_cron', () => {
  it('plant genau einen täglichen Job idempotent ein, ohne HTTP und Secrets', () => {
    expect(cron).toContain("cron.unschedule('site-inquiry-retention-daily')");
    expect(cron).toMatch(/cron\.schedule\(\s*'site-inquiry-retention-daily',\s*'41 3 \* \* \*',\s*\$cron\$ SELECT public\.purge_expired_site_inquiries\(\) \$cron\$/);
    expect(cron.match(/cron\.schedule\(/g)).toHaveLength(1);
    expect(cron).not.toMatch(/net\.http_post|vault\.|Bearer /);
  });

  it('Rollback trägt nur diesen Job aus', () => {
    const rb = strip(read('rollback', CRON));
    expect(rb).toContain("cron.unschedule('site-inquiry-retention-daily')");
    expect(rb).not.toMatch(/cron\.schedule\(/);
  });
});
