/**
 * Arbeitsbereich: Programmregister und Aufgaben-Tabs (Client-Seite).
 * Die Sicherheitsgrenze ist RLS (workspace-context-handoffs.db.test.ts);
 * hier: neun Programme, Status nur aus implementation-status.ts,
 * Task fortsetzen statt doppelt anlegen, kein created_by aus dem Client,
 * fehlende Migration → „unavailable“ statt Fehler.
 */
import { describe, expect, it, vi } from 'vitest';
import { getImplementation } from '../../../src/product/implementation-status';
import {
  WORKSPACE_PROGRAMS,
  activeProgramFor,
  isTaskProduct,
  programById,
  programIsAvailable,
  programRoute,
  programStatus,
} from '../../../src/core/workspace/programs';
import { WORKSPACE_PRODUCTS } from '../../../src/core/workspace/handoff';
import { closeTask, isMissingTable, listOpenTasks, openOrContinueTask } from '../../../src/core/workspace/tasks';

describe('Programmregister', () => {
  it('alle Programme in einer Liste: neun Zielprodukte + Governance OS, Claude Code Optimizer, Lager, Finanzen, Kodee, Digitaler Klon', () => {
    expect(WORKSPACE_PROGRAMS.map((p) => p.label)).toEqual([
      'Landingpage-Builder', 'App Builder', 'Voice & KI-Bots', 'Governance OS', 'Claude Code Optimizer',
      'Compliance', 'CreatorSeal', 'Workflow', 'Agent OS API', 'Lager', 'Finanzen', 'Kodee',
      'Digitaler Klon', 'Ads', 'Insights',
    ]);
    const ids = WORKSPACE_PROGRAMS.map((p) => p.id);
    for (const product of WORKSPACE_PRODUCTS) expect(ids).toContain(product);
  });

  it('Lager, Finanzen und Kodee sind eigene Programme mit vorhandener Oberfläche, ohne Aufgaben-Tabelle', () => {
    for (const id of ['operations', 'finance', 'kodee'] as const) {
      const p = programById(id)!;
      expect(programIsAvailable(p)).toBe(true);
      expect(isTaskProduct(id)).toBe(false);
    }
    expect(programById('operations')!.appRoute).toBe('/operations');
    expect(programById('finance')!.appRoute).toBe('/finance');
    expect(programById('kodee')!.appRoute).toBe('/kodee');
  });

  it('Aufgaben nur für die neun Zielprodukte (Tabelle workspace_tasks)', () => {
    expect(isTaskProduct('voice')).toBe(true);
    expect(isTaskProduct('governance_os')).toBe(false);
    expect(isTaskProduct('digital_clone')).toBe(false);
  });

  it('Status kommt aus implementation-status.ts, ohne Eintrag „coming-soon“', () => {
    for (const p of WORKSPACE_PROGRAMS) {
      const expected = p.appRoute && p.statusId ? getImplementation(p.statusId)?.status ?? 'coming-soon' : 'coming-soon';
      expect(programStatus(p)).toBe(expected);
      if (p.statusId) expect(getImplementation(p.statusId), `Status-ID ${p.statusId} fehlt`).toBeDefined();
    }
    expect(programStatus(programById('ads')!)).toBe('coming-soon');
    expect(programStatus(programById('insights')!)).toBe('coming-soon');
  });

  it('ohne Oberfläche nicht verfügbar', () => {
    expect(programIsAvailable(programById('ads')!)).toBe(false);
    expect(programIsAvailable(programById('digital_clone')!)).toBe(false);
    expect(programIsAvailable(programById('pages')!)).toBe(true);
    expect(programIsAvailable(programById('governance_os')!)).toBe(true);
  });

  it('Routen', () => {
    expect(programRoute('voice')).toBe('/app/programme/voice');
    expect(activeProgramFor('/app/programme/voice')).toBe('voice');
    expect(activeProgramFor('/app/programme/unbekannt')).toBeNull();
    expect(activeProgramFor('/app/voice')).toBe('voice');
    expect(activeProgramFor('/app/siteos')).toBe('pages');
    expect(activeProgramFor('/preise')).toBeNull();
  });
});

type Call = { table: string; op: string; args: unknown[] };

function fakeDb(responses: Array<{ data?: unknown; error?: { code?: string; message?: string } | null }>) {
  const calls: Call[] = [];
  let i = 0;
  const next = () => responses[i++] ?? { data: null, error: null };
  const from = (table: string) => {
    const chain: Record<string, unknown> = {};
    const record = (op: string) => (...args: unknown[]) => { calls.push({ table, op, args }); return chain; };
    for (const op of ['select', 'eq', 'order', 'limit', 'update', 'insert']) chain[op] = record(op);
    chain.single = async () => next();
    chain.then = (resolve: (v: unknown) => unknown) => resolve(next());
    return chain;
  };
  return { calls, db: { from } as never };
}

describe('Aufgaben-Tabs', () => {
  it('fehlende Tabelle → unavailable, kein Fehler', async () => {
    const { db } = fakeDb([{ data: null, error: { code: 'PGRST205', message: 'Could not find the table public.workspace_tasks in the schema cache' } }]);
    await expect(listOpenTasks(db, 't1')).resolves.toMatchObject({ ok: false, reason: 'unavailable' });
    expect(isMissingTable({ code: '42P01' })).toBe(true);
    expect(isMissingTable({ code: '42501', message: 'permission denied' })).toBe(false);
  });

  it('anderer Fehler → error', async () => {
    const { db } = fakeDb([{ data: null, error: { code: '42501', message: 'permission denied' } }]);
    await expect(listOpenTasks(db, 't1')).resolves.toMatchObject({ ok: false, reason: 'error' });
  });

  it('offener Task desselben Programms wird fortgesetzt, nicht doppelt angelegt', async () => {
    const task = { id: 'k1', product: 'voice', status: 'open' };
    const { db, calls } = fakeDb([{ data: [task], error: null }, { data: { ...task, last_opened_at: 'now' }, error: null }]);
    const r = await openOrContinueTask(db, 't1', 'voice', 'Voice');
    expect(r).toMatchObject({ ok: true, data: { id: 'k1' } });
    expect(calls.some((c) => c.op === 'insert')).toBe(false);
    expect(calls.find((c) => c.op === 'update')?.args[0]).toHaveProperty('last_opened_at');
  });

  it('kein offener Task → neuer Task; created_by kommt NICHT vom Client', async () => {
    const { db, calls } = fakeDb([{ data: [], error: null }, { data: { id: 'k2' }, error: null }]);
    const r = await openOrContinueTask(db, 't1', 'pages', 'x'.repeat(200));
    expect(r).toMatchObject({ ok: true, data: { id: 'k2' } });
    const row = calls.find((c) => c.op === 'insert')?.args[0] as Record<string, unknown>;
    expect(row).toEqual({ tenant_id: 't1', product: 'pages', title: 'x'.repeat(120) });
    expect(row).not.toHaveProperty('created_by');
  });

  it('Schließen setzt status = closed (kein DELETE)', async () => {
    const { db, calls } = fakeDb([{ data: null, error: null }]);
    await expect(closeTask(db, 'k1')).resolves.toEqual({ ok: true, data: null });
    expect(calls.find((c) => c.op === 'update')?.args[0]).toEqual({ status: 'closed' });
    expect(calls.some((c) => c.op === 'delete')).toBe(false);
  });
});

vi.restoreAllMocks();
