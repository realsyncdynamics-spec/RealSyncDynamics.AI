// S2 — Quelltext-Vertrag für die Migration 20261206130000.
//
// Grenze: Ohne TEST_DB_URL laufen die DB-Tests nicht. Dieser Test prüft
// deshalb nur den Migrationstext auf die tragenden Zusagen; das Verhalten
// prüft test/runtime/db/runtime-approval-gates-s2.db.test.ts.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(__dirname, '../../../..');
const NAME = '20261206130000_runtime_approval_gates_no_self_approval.sql';
const migration = readFileSync(resolve(ROOT, 'supabase/migrations', NAME), 'utf8');
const rollback = readFileSync(resolve(ROOT, 'supabase/rollback', NAME), 'utf8');

/** Kommentare entfernen, damit nur ausführbares SQL geprüft wird. */
const sql = migration
  .split('\n')
  .map((l) => l.replace(/--.*$/, ''))
  .join('\n');

function fnBody(name: string): string {
  const start = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  expect(start, `Funktion ${name} fehlt`).toBeGreaterThanOrEqual(0);
  const end = sql.indexOf('$$;', start);
  return sql.slice(start, end);
}

describe('S2 Migration · Entscheidungsweg', () => {
  const decide = fnBody('decide_approval_gate');

  it('ist SECURITY DEFINER mit festem search_path', () => {
    expect(decide).toMatch(/SECURITY DEFINER/);
    expect(decide).toMatch(/SET search_path = public, pg_temp/);
  });

  it('nimmt den Entscheider aus auth.uid() und lehnt Anonyme ab', () => {
    expect(decide).toMatch(/v_uid\s+uuid := auth\.uid\(\)/);
    expect(decide).toMatch(/IF v_uid IS NULL THEN\s+RAISE EXCEPTION 'approval_gate_unauthenticated'/);
    expect(decide).toMatch(/decided_by = v_uid/);
  });

  it('prüft Mitgliedschaft im Mandanten der Execution und die Freigaberollen aus ADR 0005', () => {
    expect(decide).toMatch(/FROM public\.runtime_executions e\s+WHERE e\.id = v_gate\.execution_id/);
    expect(decide).toMatch(/FROM public\.memberships m\s+WHERE m\.tenant_id = v_tenant\s+AND m\.user_id\s+= v_uid/);
    expect(decide).toMatch(/v_role NOT IN \('owner', 'admin', 'dpo'\)/);
  });

  it('verbietet die Selbstfreigabe', () => {
    expect(decide).toMatch(/v_gate\.requested_by = v_uid/);
    expect(decide).toMatch(/approval_gate_self_approval/);
  });

  it('wechselt atomar nur aus pending', () => {
    expect(decide).toMatch(/WHERE id = p_gate_id\s+AND status = 'pending'\s+RETURNING \* INTO v_out/);
    expect(decide).toMatch(/approval_gate_not_pending/);
  });

  it('schreibt einen Prüfpfad', () => {
    expect(decide).toMatch(/INSERT INTO public\.runtime_approval_gate_decisions/);
  });

  it('ist nur für authenticated ausführbar', () => {
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.decide_approval_gate\(uuid, text, text\) FROM PUBLIC, anon;/);
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.decide_approval_gate\(uuid, text, text\) TO authenticated;/);
  });
});

describe('S2 Migration · Rechte und Anlage', () => {
  it('entfernt die UPDATE-Policy und legt keine neue an', () => {
    expect(sql).toMatch(/DROP POLICY IF EXISTS runtime_approval_gates_tenant_update ON public\.runtime_approval_gates;/);
    expect(sql).not.toMatch(/CREATE POLICY\s+\w+\s+ON public\.runtime_approval_gates\s+FOR UPDATE/);
    expect(sql).toMatch(/REVOKE UPDATE ON public\.runtime_approval_gates FROM PUBLIC, anon, authenticated;/);
  });

  it('stempelt requested_by serverseitig und erzwingt pending beim Anlegen', () => {
    const trg = fnBody('runtime_approval_gates_before_insert');
    expect(trg).toMatch(/NEW\.requested_by := auth\.uid\(\)/);
    expect(trg).toMatch(/approval_gate_must_start_pending/);
    expect(sql).toMatch(/BEFORE INSERT ON public\.runtime_approval_gates/);
  });

  it('Prüftabelle ist für Clients nicht beschreibbar', () => {
    expect(sql).toMatch(
      /REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public\.runtime_approval_gate_decisions FROM PUBLIC, anon, authenticated;/,
    );
  });

  it('ist additiv: kein DROP TABLE, kein DROP COLUMN, kein DELETE', () => {
    expect(sql).not.toMatch(/DROP TABLE/i);
    expect(sql).not.toMatch(/DROP COLUMN/i);
    expect(sql).not.toMatch(/\bDELETE FROM\b/i);
  });

  it('hat einen Rückfall, der keine Nachweise löscht', () => {
    expect(rollback).toMatch(/CREATE POLICY runtime_approval_gates_tenant_update/);
    expect(rollback).not.toMatch(/DROP TABLE/i);
    expect(rollback).not.toMatch(/DROP COLUMN/i);
  });
});
