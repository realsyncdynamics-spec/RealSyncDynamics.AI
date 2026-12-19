/**
 * tenant_knowledge_* (AP-GS-04a) — echtes Postgres (TEST_DB_URL).
 * Kunden-Wissensspeicher: Lesen nur im eigenen Mandanten, Schreiben nur
 * Schreibrollen und nur über Funktionen, Volltextsuche (deutsch), Löschen
 * kaskadiert, keine direkten Schreibzugriffe, anon ohne Rechte.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeDb, openDb, requireDbOrFail, type DbCtx } from './db-helpers';

const d = requireDbOrFail('tenant-knowledge-base') ? describe : describe.skip;

const SHA = (c: string) => c.repeat(64);
const CHUNKS = JSON.stringify([
  { heading: 'Stundensätze', content: 'Der Meisterstundensatz beträgt laut Liste 68 Euro netto.' },
  { heading: null, content: 'Anfahrt wird pauschal berechnet.' },
]);

d('tenant_knowledge_* · Mandantentrennung, Rollen, Suche, Löschen', () => {
  let ctx: DbCtx | null = null;
  const ids = {} as { tA: string; tB: string; uEditor: string; uViewer: string; uB: string };
  const q = <T extends Record<string, unknown> = Record<string, unknown>>(sql: string, p: unknown[] = []) =>
    ctx!.client.query<T>(sql, p);

  async function as<T>(sub: string, fn: () => Promise<T>): Promise<T> {
    await q(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub, role: 'authenticated' })]);
    await q(`SET LOCAL ROLE authenticated`);
    try {
      return await fn();
    } finally {
      await q(`RESET ROLE`);
    }
  }
  async function rejects(sub: string, run: () => Promise<unknown>, pattern: RegExp) {
    await q(`SAVEPOINT sp_rej`);
    await q(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub, role: 'authenticated' })]);
    await q(`SET LOCAL ROLE authenticated`);
    let error: unknown = null;
    try {
      await run();
    } catch (e) {
      error = e;
    }
    await q(`ROLLBACK TO SAVEPOINT sp_rej`);
    await q(`RESET ROLE`);
    expect(error, `erwartet: ${pattern}`).not.toBeNull();
    expect(String((error as Error).message)).toMatch(pattern);
  }

  const importDoc = (tenant: string, sha: string, chunks = CHUNKS) =>
    q<{ id: string }>(
      `SELECT public.import_tenant_knowledge_document($1, 'Preisliste Handwerk', 'preise.md', $2, 1200, $3::jsonb) AS id`,
      [tenant, sha, chunks],
    );

  beforeEach(async () => {
    ctx = await openDb();
    const tenant = async (n: string) =>
      (await q<{ id: string }>(`INSERT INTO public.tenants(name) VALUES ($1) RETURNING id`, [n])).rows[0]!.id;
    const user = async () =>
      (await q<{ id: string }>(`INSERT INTO auth.users(email) VALUES ($1) RETURNING id`, [
        `tkb_${Date.now()}_${Math.random().toString(36).slice(2, 10)}@example.com`,
      ])).rows[0]!.id;
    ids.tA = await tenant(`tkb-A-${Date.now()}`);
    ids.tB = await tenant(`tkb-B-${Date.now()}`);
    ids.uEditor = await user();
    ids.uViewer = await user();
    ids.uB = await user();
    await q(
      `INSERT INTO public.memberships(tenant_id, user_id, role)
       VALUES ($1,$2,'editor'),($1,$3,'viewer_auditor'),($4,$5,'owner')`,
      [ids.tA, ids.uEditor, ids.uViewer, ids.tB, ids.uB],
    );
  });

  afterEach(async () => {
    await closeDb(ctx);
    ctx = null;
  });

  it('importiert als Schreiber und findet deutsche Wortformen', async () => {
    const doc = (await as(ids.uEditor, () => importDoc(ids.tA, SHA('a')))).rows[0]!.id;
    const hits = await as(ids.uEditor, () =>
      q<{ document_id: string; snippet: string }>(`SELECT * FROM public.search_tenant_knowledge($1, 'Stundensatz', 5)`, [ids.tA]),
    );
    expect(hits.rows).toHaveLength(1);
    expect(hits.rows[0]!.document_id).toBe(doc);
    const meta = (await q<{ chunk_count: number }>(`SELECT chunk_count FROM public.tenant_knowledge_documents WHERE id=$1`, [doc])).rows[0]!;
    expect(meta.chunk_count).toBe(2);
  });

  it('weist Dubletten, leere Abschnitte und fremde Mandanten ab', async () => {
    await as(ids.uEditor, () => importDoc(ids.tA, SHA('a')));
    await rejects(ids.uEditor, () => importDoc(ids.tA, SHA('a')), /duplicate key|tenant_knowledge_documents_dedupe/);
    await rejects(ids.uEditor, () => importDoc(ids.tA, SHA('b'), '[]'), /chunk count out of range/);
    await rejects(ids.uEditor, () => importDoc(ids.tB, SHA('c')), /forbidden/);
  });

  it('lässt keine direkten Schreibzugriffe zu', async () => {
    await rejects(
      ids.uEditor,
      () => q(`INSERT INTO public.tenant_knowledge_documents(tenant_id,title,content_sha256,byte_size,chunk_count)
               VALUES ($1,'x',$2,1,1)`, [ids.tA, SHA('d')]),
      /permission denied/,
    );
  });

  it('zeigt fremden Mandanten nichts, auch nicht mit fremder Mandanten-ID', async () => {
    await as(ids.uEditor, () => importDoc(ids.tA, SHA('a')));
    const docs = await as(ids.uB, () => q(`SELECT id FROM public.tenant_knowledge_documents`));
    expect(docs.rows).toHaveLength(0);
    const hits = await as(ids.uB, () => q(`SELECT * FROM public.search_tenant_knowledge($1, 'Stundensatz', 5)`, [ids.tA]));
    expect(hits.rows).toHaveLength(0);
  });

  it('Leserolle liest, darf aber weder importieren noch löschen', async () => {
    const doc = (await as(ids.uEditor, () => importDoc(ids.tA, SHA('a')))).rows[0]!.id;
    const docs = await as(ids.uViewer, () => q(`SELECT id FROM public.tenant_knowledge_documents`));
    expect(docs.rows).toHaveLength(1);
    await rejects(ids.uViewer, () => importDoc(ids.tA, SHA('e')), /forbidden/);
    await rejects(ids.uViewer, () => q(`SELECT public.delete_tenant_knowledge_document($1)`, [doc]), /forbidden/);
  });

  it('löscht samt Abschnitten; Fremde und Unbekanntes sehen gleich aus', async () => {
    const doc = (await as(ids.uEditor, () => importDoc(ids.tA, SHA('a')))).rows[0]!.id;
    await rejects(ids.uB, () => q(`SELECT public.delete_tenant_knowledge_document($1)`, [doc]), /forbidden/);
    await rejects(ids.uB, () => q(`SELECT public.delete_tenant_knowledge_document(gen_random_uuid())`), /forbidden/);
    await as(ids.uEditor, () => q(`SELECT public.delete_tenant_knowledge_document($1)`, [doc]));
    const left = await q<{ n: string }>(`SELECT count(*)::text AS n FROM public.tenant_knowledge_chunks WHERE document_id=$1`, [doc]);
    expect(left.rows[0]!.n).toBe('0');
  });

  it('anon hat keine Rechte, RLS ist erzwungen', async () => {
    const r = (await q<{ exec: boolean; sel: boolean; forced: boolean }>(
      `SELECT has_function_privilege('anon','public.import_tenant_knowledge_document(uuid,text,text,text,integer,jsonb)','execute') AS exec,
              has_table_privilege('anon','public.tenant_knowledge_chunks','select') AS sel,
              (SELECT bool_and(relforcerowsecurity) FROM pg_class
                WHERE oid IN ('public.tenant_knowledge_documents'::regclass,'public.tenant_knowledge_chunks'::regclass)) AS forced`,
    )).rows[0]!;
    expect(r.exec).toBe(false);
    expect(r.sel).toBe(false);
    expect(r.forced).toBe(true);
  });
});
