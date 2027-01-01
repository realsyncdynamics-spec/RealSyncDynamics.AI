/**
 * Digital Employee Engine & Avatar Studio — Phase P0 DB- & RLS-Tests (TEST_DB_URL).
 *
 * Prüft gegen echtes Postgres:
 *   1. Mandantentrennung (RLS ENABLE + FORCE): Fremde Mitglieder sehen und ändern nichts.
 *   2. Rollen-Abstufung: viewer_auditor liest nur; editor schreibt, löscht nicht; admin/owner löscht.
 *   3. Einwilligungs-Unveränderlichkeit: Ein Widerruf (status = 'revoked') ist endgültig.
 *   4. Cross-Tenant-FK-Schutz: Selbst service_role darf keine fremden bot_id/avatar_id/consent_id verknüpfen.
 *   5. Storage-Pfad-Invariante: avatar_studio_media erzwingt <tenant_uuid>/... Präfix.
 *   6. Webhook-Idempotenz: claim_webhook_event ist für Client-Rollen gesperrt und liefert genau einmal true.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeDb, openDb, requireDbOrFail, type DbCtx } from './db-helpers';

const d = requireDbOrFail('digital-employee-avatar-persistence') ? describe : describe.skip;
const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);

interface PgErr extends Error {
  code?: string;
}

d('Phase P0 · Digital Employee & Avatar Studio Persistenz (RLS, Trigger, Idempotenz)', () => {
  let ctx: DbCtx | null = null;
  const ids = {} as {
    tA: string;
    tB: string;
    uOwnerA: string;
    uEditorA: string;
    uViewerA: string;
    uOwnerB: string;
    botA: string;
    botB: string;
  };

  const q = <T extends Record<string, unknown> = Record<string, unknown>>(sql: string, p: unknown[] = []) =>
    ctx!.client.query<T>(sql, p);

  async function errCode(fn: () => Promise<unknown>): Promise<string> {
    try {
      await fn();
      return 'OK';
    } catch (e) {
      return (e as PgErr).code ?? (e as Error).message;
    }
  }

  beforeEach(async () => {
    ctx = await openDb();
    const mkTenant = async (name: string) =>
      (await q<{ id: string }>(`INSERT INTO public.tenants(name) VALUES ($1) RETURNING id`, [name])).rows[0]!.id;
    const mkUser = async (tag: string) =>
      (
        await q<{ id: string }>(`INSERT INTO auth.users(email) VALUES ($1) RETURNING id`, [
          `p0_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}@example.com`,
        ])
      ).rows[0]!.id;

    ids.tA = await mkTenant(`p0-A-${Date.now()}`);
    ids.tB = await mkTenant(`p0-B-${Date.now()}`);
    ids.uOwnerA = await mkUser('ownerA');
    ids.uEditorA = await mkUser('editorA');
    ids.uViewerA = await mkUser('viewerA');
    ids.uOwnerB = await mkUser('ownerB');

    await q(
      `INSERT INTO public.memberships(tenant_id, user_id, role)
       VALUES ($1,$2,'owner'), ($1,$3,'editor'), ($1,$4,'viewer_auditor'), ($5,$6,'owner')`,
      [ids.tA, ids.uOwnerA, ids.uEditorA, ids.uViewerA, ids.tB, ids.uOwnerB],
    );

    await q(`ALTER TABLE public.bots DISABLE TRIGGER bots_enforce_quota`);
    ids.botA = (
      await q<{ id: string }>(`INSERT INTO public.bots(tenant_id, name, channel) VALUES ($1,'Empfang A','voice') RETURNING id`, [
        ids.tA,
      ])
    ).rows[0]!.id;
    ids.botB = (
      await q<{ id: string }>(`INSERT INTO public.bots(tenant_id, name, channel) VALUES ($1,'Empfang B','voice') RETURNING id`, [
        ids.tB,
      ])
    ).rows[0]!.id;
    await q(`ALTER TABLE public.bots ENABLE TRIGGER bots_enforce_quota`);
  });

  afterEach(async () => {
    await closeDb(ctx);
    ctx = null;
  });

  it('Mandantentrennung & Rollenabstufung auf avatar_studio_projects und digital_employee_profiles', async () => {
    // viewer_auditor darf nicht anlegen
    expect(
      await errCode(() =>
        ctx!.withClaims({ sub: ids.uViewerA }, () =>
          q(`INSERT INTO public.avatar_studio_projects(tenant_id, external_key, name) VALUES ($1,'prj_1','Test A')`, [ids.tA]),
        ),
      ),
    ).toBe('42501');

    // editor darf im eigenen Mandanten anlegen
    const prjId = await ctx!.withClaims({ sub: ids.uEditorA }, async () => {
      const r = await q<{ id: string }>(
        `INSERT INTO public.avatar_studio_projects(tenant_id, external_key, name) VALUES ($1,'prj_1','Projekt A') RETURNING id`,
        [ids.tA],
      );
      return r.rows[0]!.id;
    });

    // viewer_auditor im selben Mandanten darf lesen, aber nicht ändern
    const seenByViewer = await ctx!.withClaims({ sub: ids.uViewerA }, async () => {
      const r = await q<{ id: string }>(`SELECT id FROM public.avatar_studio_projects WHERE tenant_id = $1`, [ids.tA]);
      return r.rows.length;
    });
    expect(seenByViewer).toBe(1);

    // Owner von Mandant B sieht 0 Zeilen von Mandant A und darf nicht in Mandant A schreiben
    const seenByTenantB = await ctx!.withClaims({ sub: ids.uOwnerB }, async () => {
      const r = await q<{ id: string }>(`SELECT id FROM public.avatar_studio_projects`);
      return r.rows.length;
    });
    expect(seenByTenantB).toBe(0);

    expect(
      await errCode(() =>
        ctx!.withClaims({ sub: ids.uOwnerB }, () =>
          q(`INSERT INTO public.avatar_studio_projects(tenant_id, external_key, name) VALUES ($1,'prj_hijack','Fremd')`, [
            ids.tA,
          ]),
        ),
      ),
    ).toBe('42501');

    // editor darf NICHT löschen (RLS delete policy verlangt owner/admin -> 0 gelöschte Zeilen)
    const delByEditor = await ctx!.withClaims({ sub: ids.uEditorA }, async () => {
      const r = await q(`DELETE FROM public.avatar_studio_projects WHERE id = $1 RETURNING id`, [prjId]);
      return r.rowCount;
    });
    expect(delByEditor).toBe(0);

    // owner darf löschen
    const delByOwner = await ctx!.withClaims({ sub: ids.uOwnerA }, async () => {
      const r = await q(`DELETE FROM public.avatar_studio_projects WHERE id = $1 RETURNING id`, [prjId]);
      return r.rowCount;
    });
    expect(delByOwner).toBe(1);
  });

  it('Einwilligungs-Widerruf ist endgültig und Cross-Tenant-Verknüpfung scheitert fail-closed', async () => {
    const consentId = await ctx!.withClaims({ sub: ids.uEditorA }, async () => {
      const r = await q<{ id: string }>(
        `INSERT INTO public.media_voice_consents
           (tenant_id, subject_name, consent_kind, purpose, allowed_channels, evidence_sha256)
         VALUES ($1, 'Dominik Steiner', 'voice_clone', 'Kundenempfang', ARRAY['phone','live_avatar'], $2)
         RETURNING id`,
        [ids.tA, HASH_A],
      );
      return r.rows[0]!.id;
    });

    // Cross-Tenant Bot-Verknüpfung wird selbst für service_role blockiert
    expect(
      await errCode(() =>
        ctx!.withClaims({ role: 'service_role' }, () =>
          q(`INSERT INTO public.digital_employee_profiles(tenant_id, bot_id) VALUES ($1, $2)`, [ids.tA, ids.botB]),
        ),
      ),
    ).toBe('42501');

    // Widerruf der Einwilligung
    await ctx!.withClaims({ sub: ids.uEditorA }, () =>
      q(`UPDATE public.media_voice_consents SET status = 'revoked', revoked_at = now() WHERE id = $1`, [consentId]),
    );

    // Erneutes Aktivieren einer widerrufenen Einwilligung ist verboten (selbst mit service_role)
    expect(
      await errCode(() =>
        ctx!.withClaims({ role: 'service_role' }, () =>
          q(`UPDATE public.media_voice_consents SET status = 'granted', revoked_at = NULL WHERE id = $1`, [consentId]),
        ),
      ),
    ).toBe('42501');

    // Widerrufene Einwilligung darf keinem digitalen Mitarbeiter neu zugewiesen werden
    expect(
      await errCode(() =>
        ctx!.withClaims({ sub: ids.uEditorA }, () =>
          q(`INSERT INTO public.digital_employee_profiles(tenant_id, bot_id, voice_consent_id) VALUES ($1, $2, $3)`, [
            ids.tA,
            ids.botA,
            consentId,
          ]),
        ),
      ),
    ).toBe('42501');
  });

  it('Storage-Pfad-Invariante & atomare Webhook-Idempotenz (claim_webhook_event)', async () => {
    // avatar_storage_path_tenant_id extrahiert gültige Mandanten-UUIDs sicher und liefert NULL bei ungültigen Pfaden
    const extracted = await ctx!.withClaims({ sub: ids.uViewerA }, async () => {
      const r = await q<{ ok_uuid: string | null; bad_uuid: string | null }>(
        `SELECT public.avatar_storage_path_tenant_id($1) AS ok_uuid,
                public.avatar_storage_path_tenant_id('not-a-uuid/file.jpg') AS bad_uuid`,
        [`${ids.tA}/med_01_portrait.jpg`],
      );
      return r.rows[0]!;
    });
    expect(extracted.ok_uuid).toBe(ids.tA);
    expect(extracted.bad_uuid).toBeNull();

    // Pfad mit fremder Mandanten-UUID auf avatar_studio_media scheitert am CHECK-Constraint (23514)
    expect(
      await errCode(() =>
        ctx!.withClaims({ sub: ids.uEditorA }, () =>
          q(
            `INSERT INTO public.avatar_studio_media(tenant_id, name, mime_type, category, size_bytes, storage_path)
             VALUES ($1, 'portrait.jpg', 'image/jpeg', 'image', 4096, $2)`,
            [ids.tA, `${ids.tB}/med_wrong_portrait.jpg`],
          ),
        ),
      ),
    ).toBe('23514');

    // Client-Rolle darf claim_webhook_event nicht aufrufen (42501)
    expect(
      await errCode(() =>
        ctx!.withClaims({ sub: ids.uOwnerA }, () =>
          q(`SELECT public.claim_webhook_event('telnyx', 'evt_001', $1, $2, $3)`, [HASH_A, ids.tA, ids.botA]),
        ),
      ),
    ).toBe('42501');

    // service_role: erste Zustellung = true, identischer Replay = false, anderer Provider = true
    const first = await ctx!.withClaims({ role: 'service_role' }, async () => {
      const r = await q<{ ok: boolean }>(`SELECT public.claim_webhook_event('telnyx', 'evt_001', $1, $2, $3) AS ok`, [
        HASH_A,
        ids.tA,
        ids.botA,
      ]);
      return r.rows[0]!.ok;
    });
    const duplicate = await ctx!.withClaims({ role: 'service_role' }, async () => {
      const r = await q<{ ok: boolean }>(`SELECT public.claim_webhook_event('telnyx', 'evt_001', $1, $2, $3) AS ok`, [
        HASH_B,
        ids.tA,
        ids.botA,
      ]);
      return r.rows[0]!.ok;
    });
    const otherProvider = await ctx!.withClaims({ role: 'service_role' }, async () => {
      const r = await q<{ ok: boolean }>(`SELECT public.claim_webhook_event('twilio', 'evt_001', $1, $2, $3) AS ok`, [
        HASH_A,
        ids.tA,
        ids.botA,
      ]);
      return r.rows[0]!.ok;
    });

    expect(first).toBe(true);
    expect(duplicate).toBe(false);
    expect(otherProvider).toBe(true);
  });

  it('entzieht anon und authenticated auf Katalogebene EXECUTE auf internen Trigger- und Webhook-Funktionen', async () => {
    const res = await q<{
      proname: string;
      anon_exec: boolean;
      auth_exec: boolean;
      service_exec: boolean;
    }>(
      `SELECT p.proname,
              has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
              has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
              has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_exec
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public'
         AND p.proname IN (
           'media_voice_consents_guard',
           'digital_employee_enforce_tenant_consistency',
           'claim_webhook_event'
         )
       ORDER BY p.proname`,
    );

    expect(res.rows.map((r) => r.proname)).toEqual([
      'claim_webhook_event',
      'digital_employee_enforce_tenant_consistency',
      'media_voice_consents_guard',
    ]);
    for (const row of res.rows) {
      expect(row.anon_exec).toBe(false);
      expect(row.auth_exec).toBe(false);
    }
    const claimRow = res.rows.find((r) => r.proname === 'claim_webhook_event')!;
    expect(claimRow.service_exec).toBe(true);
  });
});
