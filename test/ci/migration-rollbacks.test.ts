/**
 * Rollback-Generator und Rollback-Pflicht (DB-ROLLBACK-01).
 *
 * Geprueft wird die reine Logik aus
 *   scripts/generate-migration-rollback.mjs  (Skelett aus einer Migration)
 *   scripts/check-migration-rollbacks.mjs    (Pflicht ab REQUIRED_AFTER)
 * ohne Datenbank. Referenzfall ist die site_inbox-Migration aus #2599 mit
 * ihrem handgeschriebenen Rollback (Fixtures unter test/fixtures/migration-rollback/).
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  argTypes,
  buildRollback,
  maskSql,
  parseMigration,
} from '../../scripts/generate-migration-rollback.mjs';
import { REQUIRED_AFTER, evaluate, hasStatements, optOut } from '../../scripts/check-migration-rollbacks.mjs';

const FIX = join(__dirname, '..', 'fixtures', 'migration-rollback');
const SITE_INBOX = '20261207150500_site_inbox.sql';
const siteInboxSql = readFileSync(join(FIX, SITE_INBOX), 'utf8');
const siteInboxManual = readFileSync(join(FIX, '20261207150500_site_inbox.rollback.sql'), 'utf8');

/** DROP-Ziele eines Rollbacks, normalisiert (ohne Kommentare, Whitespace). */
const dropTargets = (sql: string) =>
  new Set(
    maskSql(sql)
      .split(';')
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter((s) => /^DROP /i.test(s))
      .map((s) => s.replace(/\s*\(\s*/g, '(').replace(/\s*,\s*/g, ', ').replace(/\s*\)/g, ')')),
  );

describe('generate-migration-rollback: site_inbox (#2599)', () => {
  const out = buildRollback({ file: SITE_INBOX, sql: siteInboxSql });

  it('entfernt genau die Objekte, die das handgeschriebene Rollback entfernt', () => {
    expect([...dropTargets(out)].sort()).toEqual([...dropTargets(siteInboxManual)].sort());
  });

  it('droppt den Trigger vor seiner Funktion und Kindtabelle vor Elterntabelle', () => {
    const pos = (s: string) => out.indexOf(s);
    expect(pos('DROP TRIGGER IF EXISTS trg_site_inbox_bindings_guard')).toBeLessThan(
      pos('DROP FUNCTION IF EXISTS public.site_inbox_bindings_guard()'),
    );
    expect(pos('DROP TABLE IF EXISTS public.site_inquiries')).toBeLessThan(
      pos('DROP TABLE IF EXISTS public.site_inbox_bindings'),
    );
  });

  it('nennt den Datenverlust und markiert das Skelett als ungeprueft', () => {
    expect(out).toContain('ACHTUNG DATENVERLUST');
    expect(out).toContain('public.site_inquiries');
    expect(out).toContain('review-status: UNGEPRÜFT');
    expect(out).toMatch(/BEGIN;[\s\S]*COMMIT;/);
  });

  it('kennt keine CASCADE-Drops und keine Hinweise auf Bestandsaenderungen', () => {
    expect(out).not.toMatch(/CASCADE/i);
    expect(out).not.toContain('MANUELL');
  });
});

describe('generate-migration-rollback: Parser', () => {
  it('ignoriert CREATE in Kommentaren und Funktionskoerpern', () => {
    const { ops } = parseMigration(`
      -- CREATE TABLE in_comment (x int);
      CREATE FUNCTION public.f() RETURNS void LANGUAGE sql AS $$ CREATE TABLE in_body (x int) $$;
    `);
    const named = ops as Array<{ kind: string; name: string }>;
    expect(named.map((o) => `${o.kind}:${o.name}`)).toEqual(['function:public.f']);
  });

  it('liest Argumenttypen ohne Namen, Defaults und OUT-Parameter', () => {
    expect(argTypes('p_a integer DEFAULT 1, OUT o text, p_t timestamp with time zone = now(), uuid, VARIADIC p_v text[]'))
      .toEqual(['integer', 'timestamp with time zone', 'uuid', 'VARIADIC text[]']);
  });

  it('kehrt Spalten, Constraints, Policies, Indizes, Typen und cron auf Bestandstabellen um', () => {
    const out = buildRollback({
      file: '20991231000000_demo.sql',
      sql: `
        ALTER TABLE public.tenants ADD COLUMN IF NOT EXISTS inbox_enabled boolean, ADD CONSTRAINT tenants_x_chk CHECK (true);
        CREATE INDEX IF NOT EXISTS idx_tenants_inbox ON public.tenants(inbox_enabled);
        CREATE POLICY "t read" ON public.tenants FOR SELECT USING (true);
        CREATE TYPE public.inbox_state AS ENUM ('a', 'b');
        SELECT cron.schedule('inbox-purge', '0 4 * * *', $$SELECT 1$$);
      `,
    });
    expect(out).toContain('ALTER TABLE public.tenants DROP COLUMN IF EXISTS inbox_enabled;');
    expect(out).toContain('ALTER TABLE public.tenants DROP CONSTRAINT IF EXISTS tenants_x_chk;');
    expect(out).toContain('DROP INDEX IF EXISTS public.idx_tenants_inbox;');
    expect(out).toContain('DROP POLICY IF EXISTS "t read" ON public.tenants;');
    expect(out).toContain('DROP TYPE IF EXISTS public.inbox_state;');
    expect(out).toContain("PERFORM cron.unschedule('inbox-purge');");
  });

  it('meldet Datenaenderungen und Rechte am Bestand als MANUELL statt sie zu raten', () => {
    const out = buildRollback({
      file: '20991231000000_demo.sql',
      sql: `UPDATE public.tenants SET name = 'x'; GRANT SELECT ON public.tenants TO anon;`,
    });
    expect(out).toContain('MANUELL PRUEFEN');
    expect(out).toContain('UPDATE public.tenants');
    expect(out).toContain('Rechte am Bestand');
  });

  it('droppt keine Funktion, die eine fruehere Migration angelegt hat (CREATE OR REPLACE)', () => {
    const out = buildRollback({
      file: '20991231000001_replace.sql',
      sql: 'CREATE OR REPLACE FUNCTION public.has_x(p uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;',
      prior: [{
        file: '20990101000000_base.sql',
        sql: 'CREATE FUNCTION public.has_x(p uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;',
      }],
    });
    expect(out).not.toMatch(/^DROP FUNCTION/m);
    expect(out).toContain('alte Definition aus 20990101000000_base.sql wiederherstellen');
  });

  it('laesst Hilfsfunktionen aus, die dieselbe Migration anlegt und wieder entfernt', () => {
    const out = buildRollback({
      file: '20991231000002_helper.sql',
      sql: `
        CREATE FUNCTION public.tmp_helper() RETURNS void LANGUAGE sql AS $$ SELECT 1 $$;
        DROP FUNCTION public.tmp_helper();
      `,
    });
    expect(out).not.toContain('tmp_helper');
  });
});

describe('check-migration-rollbacks', () => {
  const after = (n: number) => String(BigInt(REQUIRED_AFTER) + BigInt(n));
  const mig = (v: string, sql = 'CREATE TABLE public.t (id int);') => ({ file: `${v}_demo.sql`, sql });

  it('verlangt ein Rollback fuer Migrationen nach REQUIRED_AFTER', () => {
    const r = evaluate({ migrations: [mig(after(1))], rollbacks: [] });
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]).toContain('Rollback fehlt');
  });

  it('nimmt Altbestand bis einschliesslich REQUIRED_AFTER aus', () => {
    const r = evaluate({ migrations: [mig(REQUIRED_AFTER)], rollbacks: [] });
    expect(r.errors).toEqual([]);
    expect(r.legacyWithout).toBe(1);
  });

  it('akzeptiert ein vorhandenes Rollback und warnt bei ungeprueftem Skelett', () => {
    const m = mig(after(1));
    const skeleton = buildRollback({ file: m.file, sql: m.sql });
    const r = evaluate({ migrations: [m], rollbacks: [{ file: m.file, sql: skeleton }] });
    expect(r.errors).toEqual([]);
    expect(r.warnings.join('\n')).toContain('nicht von Hand geprueft');
  });

  it('lehnt ein Rollback ohne Anweisung ab', () => {
    const m = mig(after(1));
    expect(hasStatements('-- nur Kommentar\nBEGIN;\nCOMMIT;\n')).toBe(false);
    const r = evaluate({ migrations: [m], rollbacks: [{ file: m.file, sql: 'BEGIN; COMMIT;' }] });
    expect(r.errors[0]).toContain('keine ausfuehrbare Anweisung');
  });

  it('erlaubt den Vermerk "-- rollback: none" nur mit Begruendung', () => {
    expect(optOut('-- rollback: none\nUPDATE x SET y = 1;')).toEqual({ reason: '' });
    const bare = evaluate({ migrations: [mig(after(1), '-- rollback: none\nUPDATE x SET y = 1;')], rollbacks: [] });
    expect(bare.errors[0]).toContain('ohne Begruendung');
    const ok = evaluate({
      migrations: [mig(after(1), '-- rollback: none — reine Datenkorrektur, nicht umkehrbar\nUPDATE x SET y = 1;')],
      rollbacks: [],
    });
    expect(ok.errors).toEqual([]);
  });

  it('warnt bei verwaistem Rollback', () => {
    const r = evaluate({ migrations: [], rollbacks: [{ file: `${after(5)}_weg.sql`, sql: 'DROP TABLE x;' }] });
    expect(r.warnings[0]).toContain('keine gleichnamige Migration');
  });
});
