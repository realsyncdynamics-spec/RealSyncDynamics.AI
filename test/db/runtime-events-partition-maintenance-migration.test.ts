/**
 * OPS-01: Partitionspflege für den Prüfpfad `runtime_events`.
 * Rein dateibasiert, kein Live-DB-Zugriff. Das Verhalten prüft
 * test/runtime/db/runtime-events-partition-maintenance.db.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const NAME = '20261207204100_runtime_events_partition_maintenance.sql';
const migration = resolve(__dirname, '../../supabase/migrations', NAME);
const rollback = resolve(__dirname, '../../supabase/rollback', NAME);
const sql = readFileSync(migration, 'utf8');
const rb = readFileSync(rollback, 'utf8');

/** SQL ohne Zeilenkommentare — Prosa im Kopf soll Verbote nicht ausloesen. */
const code = (s: string) => s.replace(/--.*$/gm, '');

describe('OPS-01 Migration 20261207204100', () => {
  it('liegt zusammen mit einer Rollback-Datei vor', () => {
    expect(existsSync(migration)).toBe(true);
    expect(existsSync(rollback)).toBe(true);
  });

  it('laeuft in einer Transaktion', () => {
    expect(code(sql)).toMatch(/^\s*BEGIN;/m);
    expect(code(sql)).toMatch(/^\s*COMMIT;\s*$/m);
  });

  it('nutzt den vorhandenen Helfer und legt nur fehlende Monate an', () => {
    const c = code(sql);
    expect(c).toContain('public.runtime_events_ensure_partition(');
    expect(c).toContain('to_regclass(');
    expect(c).toContain('pg_inherits');
  });

  it('ist SECURITY DEFINER mit festem search_path, UTC und lock_timeout', () => {
    const c = code(sql);
    expect(c).toContain('SECURITY DEFINER');
    expect(c).toContain('SET search_path = public, pg_temp');
    expect(c).toContain("SET timezone TO 'UTC'");
    expect(c).toMatch(/SET lock_timeout TO '\d+s'/);
  });

  it('ist nur fuer service_role ausfuehrbar', () => {
    const c = code(sql);
    expect(c).toMatch(/REVOKE ALL ON FUNCTION public\.runtime_events_ensure_future_partitions\(INT\)\s+FROM PUBLIC/);
    expect(c).toMatch(/REVOKE ALL ON FUNCTION public\.runtime_events_ensure_future_partitions\(INT\)\s+FROM anon, authenticated/);
    expect(c).toMatch(/GRANT EXECUTE ON FUNCTION public\.runtime_events_ensure_future_partitions\(INT\)\s+TO service_role;/);
    expect(c).not.toMatch(/GRANT EXECUTE[^;]*TO[^;]*(anon|authenticated|PUBLIC)/);
  });

  it('registriert den Cron-Job nur bei vorhandenem cron-Schema, freie Minute', () => {
    const c = code(sql);
    expect(c).toContain("to_regclass('cron.job') IS NULL");
    expect(c).toContain("'runtime-events-partition-maintenance-daily'");
    const m = c.match(/'(\d+) (\d+) \* \* \*'/);
    expect(m).not.toBeNull();
    expect(['0', '30']).not.toContain(m![1]);
  });

  it('meldet Luecken an Monatsgrenzen nur als WARNING, baut nichts um', () => {
    const c = code(sql);
    expect(c).toContain('lag(hi) OVER (ORDER BY lo)');
    expect(c).toMatch(/RAISE WARNING 'runtime_events: Lücke vor Partition/);
  });

  it('deckt sofort 12 Monate ab', () => {
    expect(code(sql)).toMatch(/^SELECT public\.runtime_events_ensure_future_partitions\(12\);/m);
  });

  it('ist rein additiv: keine DEFAULT-Partition, kein DROP/DETACH/DELETE/TRUNCATE', () => {
    const c = code(sql);
    expect(c).not.toMatch(/\bDEFAULT\s+PARTITION\b|PARTITION OF[^;]*\bDEFAULT\b/i);
    expect(c).not.toMatch(/\bDROP\s+(TABLE|FUNCTION|TRIGGER|POLICY)\b/i);
    expect(c).not.toMatch(/\bDETACH\s+PARTITION\b/i);
    expect(c).not.toMatch(/\bDELETE\s+FROM\b|\bTRUNCATE\b/i);
  });
});

describe('OPS-01 Rollback', () => {
  it('entfernt Job und Funktion, laesst Partitionen stehen', () => {
    const c = code(rb);
    expect(c).toContain("cron.unschedule('runtime-events-partition-maintenance-daily')");
    expect(c).toContain('DROP FUNCTION IF EXISTS public.runtime_events_ensure_future_partitions(INT)');
    expect(c).not.toMatch(/\bDROP\s+TABLE\b|\bDETACH\s+PARTITION\b/i);
    expect(c).toContain("to_regclass('cron.job') IS NULL");
  });
});
