-- P1-09: Löschkonzept für Anfragen (SYNC Pages).
-- ADDITIV. Baut auf 20261207143000_site_inbox.sql (P1-01) auf.
--
-- STATUS: NICHT OHNE FREIGABE anwenden (AGENTS.md → Freigaben). Rollback:
-- supabase/rollback/20261207191500_site_inquiry_retention.sql.
-- Der tägliche Löschlauf steht getrennt in 20261207191600_site_inquiry_retention_cron.sql,
-- damit Frist-Logik und Zeitplan einzeln freigegeben werden können.
--
-- Was hier dazukommt
--   1. Aufbewahrungsfrist je Eingang (`site_inbox_bindings.retention_days`):
--      nur 30, 60, 90, 180 (Standard) oder 365 Tage (CHECK). Ändern dürfen nur
--      Owner/Admin (Spaltenrecht + bestehende RLS-Policy + bestehender
--      Guard-Trigger, der die Berechtigung zuerst prüft).
--   2. `delete_after` neuer Anfragen wird im BEFORE-INSERT-Trigger aus der
--      Frist des Eingangs berechnet (created_at + Frist). Ein vom Aufrufer
--      gelieferter Wert wird überschrieben — nie aus dem Request.
--   3. Fristwechsel: Die neue Frist gilt ab Eingang jeder bestehenden Anfrage
--      dieses Eingangs (delete_after = created_at + neue Frist). Verkürzen
--      macht ältere Anfragen sofort fällig; sie fallen im nächsten Löschlauf.
--      Verlängern verlängert auch Bestand. Begründung: Eine Frist je Eingang
--      soll für alle Anfragen dieses Eingangs dieselbe sein (Art. 5 Abs. 1
--      lit. e DSGVO, nachvollziehbar für Betroffene) statt einer Mischung aus
--      Altfristen.
--   4. Löschprotokoll ohne Inhalte im bestehenden Prüfpfad
--      `public.runtime_events` (SPEC-001, append-only, Hash-Kette je Mandant):
--      `site_inbox.inquiries_deleted` bei jeder Löschung (manuell,
--      Löschlauf, Kaskade) und `site_inbox.retention_changed` bei Fristwechsel.
--      Nur Metadaten: Anzahl, Auslöser, Mandant, Eingang, Projekt, ggf.
--      handelnde Nutzer-ID. Keine Namen, Kontaktdaten, Nachrichten.
--      Fail-closed: Scheitert der Protokolleintrag, scheitert die Löschung.
--   5. `site_inquiry_retention_status()`: Liefert, ob der Löschlauf als
--      pg_cron-Job registriert ist (und dessen letzten Lauf, falls messbar).
--      Die Oberfläche zeigt „automatisch“ nur, wenn das zutrifft.

-- ─────────────────────────────────────────────────────────────────────
-- 1. Frist je Eingang
-- ─────────────────────────────────────────────────────────────────────

ALTER TABLE public.site_inbox_bindings
    ADD COLUMN IF NOT EXISTS retention_days INTEGER NOT NULL DEFAULT 180;

DO $do$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'public.site_inbox_bindings'::regclass
           AND conname  = 'site_inbox_bindings_retention_days_allowed'
    ) THEN
        ALTER TABLE public.site_inbox_bindings
            ADD CONSTRAINT site_inbox_bindings_retention_days_allowed
            CHECK (retention_days IN (30, 60, 90, 180, 365));
    END IF;
END
$do$;

COMMENT ON COLUMN public.site_inbox_bindings.retention_days IS
    'P1-09: Aufbewahrungsfrist der Anfragen dieses Eingangs in Tagen (30/60/90/180/365, Standard 180). Nur Owner/Admin. Wirkt ab Eingang jeder Anfrage, auch rückwirkend für Bestand.';

-- Spaltenrechte additiv: Owner/Admin setzen die Frist beim Anlegen oder später.
-- RLS (admin-insert/admin-update) und der Guard-Trigger bleiben die Schranke.
GRANT INSERT (tenant_id, website_project_id, enabled, retention_days)
    ON public.site_inbox_bindings TO authenticated;
GRANT UPDATE (enabled, retention_days) ON public.site_inbox_bindings TO authenticated;

-- ─────────────────────────────────────────────────────────────────────
-- 2. Prüfpfad-Helfer (nur intern)
-- ─────────────────────────────────────────────────────────────────────

-- Schreibt genau einen Eintrag in den Prüfpfad. Legt die Monatspartition an,
-- falls sie fehlt — sonst würde eine fehlende Partition jede Löschung
-- blockieren (Partitionen werden im Repo nicht automatisch nachgezogen).
CREATE OR REPLACE FUNCTION public.site_inbox_audit(
    p_tenant_id UUID,
    p_type      TEXT,
    p_payload   JSONB
)
RETURNS VOID
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF to_regclass(format('public.runtime_events_%s', to_char(now(), 'YYYYMM'))) IS NULL THEN
        PERFORM public.runtime_events_ensure_partition(now());
    END IF;

    INSERT INTO public.runtime_events
        (tenant_id, type, severity, source, review_status, payload)
    VALUES
        (p_tenant_id, p_type, 'info', 'site_inbox', 'auto', p_payload);
END;
$$;

REVOKE ALL ON FUNCTION public.site_inbox_audit(UUID, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.site_inbox_audit(UUID, TEXT, JSONB) TO service_role;

-- ─────────────────────────────────────────────────────────────────────
-- 3. delete_after serverseitig aus der Frist des Eingangs
-- ─────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.site_inquiries_set_delete_after()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_days INTEGER;
BEGIN
    SELECT b.retention_days INTO v_days
      FROM public.site_inbox_bindings b
     WHERE b.id = NEW.binding_id
       AND b.tenant_id = NEW.tenant_id;
    IF v_days IS NULL THEN
        -- Kein passender Eingang: nichts speichern (fail-closed).
        RAISE EXCEPTION 'site_inquiries: binding not found for tenant'
            USING ERRCODE = '23503';
    END IF;
    NEW.created_at   := COALESCE(NEW.created_at, now());
    NEW.delete_after := NEW.created_at + make_interval(days => v_days);
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.site_inquiries_set_delete_after() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_site_inquiries_set_delete_after ON public.site_inquiries;
CREATE TRIGGER trg_site_inquiries_set_delete_after
    BEFORE INSERT ON public.site_inquiries
    FOR EACH ROW EXECUTE FUNCTION public.site_inquiries_set_delete_after();

-- ─────────────────────────────────────────────────────────────────────
-- 4. Fristwechsel: Bestand neu berechnen + protokollieren
-- ─────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.site_inbox_bindings_retention_changed()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_affected INTEGER;
    v_due      INTEGER;
BEGIN
    UPDATE public.site_inquiries i
       SET delete_after = i.created_at + make_interval(days => NEW.retention_days)
     WHERE i.binding_id = NEW.id
       AND i.tenant_id  = NEW.tenant_id;
    GET DIAGNOSTICS v_affected = ROW_COUNT;

    SELECT count(*) INTO v_due
      FROM public.site_inquiries i
     WHERE i.binding_id = NEW.id
       AND i.tenant_id  = NEW.tenant_id
       AND i.delete_after <= now();

    PERFORM public.site_inbox_audit(
        NEW.tenant_id,
        'site_inbox.retention_changed',
        jsonb_strip_nulls(jsonb_build_object(
            'binding_id',          NEW.id,
            'website_project_id',  NEW.website_project_id,
            'old_retention_days',  OLD.retention_days,
            'new_retention_days',  NEW.retention_days,
            'inquiries_recomputed', v_affected,
            'inquiries_now_due',   v_due,
            'actor_user_id',       auth.uid()
        ))
    );
    RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.site_inbox_bindings_retention_changed() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_site_inbox_bindings_retention_changed ON public.site_inbox_bindings;
CREATE TRIGGER trg_site_inbox_bindings_retention_changed
    AFTER UPDATE OF retention_days ON public.site_inbox_bindings
    FOR EACH ROW
    WHEN (OLD.retention_days IS DISTINCT FROM NEW.retention_days)
    EXECUTE FUNCTION public.site_inbox_bindings_retention_changed();

-- ─────────────────────────────────────────────────────────────────────
-- 5. Löschprotokoll (je Anweisung, gruppiert je Eingang)
-- ─────────────────────────────────────────────────────────────────────

-- Auslöser:
--   retention_schedule  aus purge_expired_site_inquiries() UND alle gelöschten
--                       Zeilen waren tatsächlich abgelaufen
--   manual              angemeldete Person (auth.uid()), z. B. Owner/Admin im Dashboard
--   cascade             FK-Kaskade (Projekt/Eingang/Mandant entfernt) oder Eingang fehlt
--   system              sonstiger Server-Weg (service_role, Wartung)
-- Mandanten, die selbst gerade gelöscht werden, erhalten keinen Eintrag —
-- ihr Prüfpfad hängt am Mandanten und entfällt mit ihm.
CREATE OR REPLACE FUNCTION public.site_inquiries_log_deletion()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    r           RECORD;
    v_purge     BOOLEAN := current_setting('app.site_inquiry_purge', true) = 'on';
    v_actor     UUID    := auth.uid();
    v_trigger   TEXT;
    -- > 1: Löschung kommt aus einer FK-Kaskade (RI-Trigger), nicht direkt.
    v_cascade   BOOLEAN := pg_trigger_depth() > 1;
BEGIN
    FOR r IN
        SELECT o.tenant_id,
               o.binding_id,
               o.website_project_id,
               count(*)::INTEGER                    AS n,
               bool_and(o.delete_after <= now())    AS all_expired,
               EXISTS (SELECT 1 FROM public.site_inbox_bindings b
                        WHERE b.id = o.binding_id)  AS binding_exists
          FROM removed o
          JOIN public.tenants t ON t.id = o.tenant_id
         GROUP BY o.tenant_id, o.binding_id, o.website_project_id
    LOOP
        v_trigger := CASE
            WHEN v_cascade OR NOT r.binding_exists THEN 'cascade'
            WHEN v_purge AND r.all_expired    THEN 'retention_schedule'
            WHEN v_actor IS NOT NULL          THEN 'manual'
            ELSE 'system'
        END;

        PERFORM public.site_inbox_audit(
            r.tenant_id,
            'site_inbox.inquiries_deleted',
            jsonb_strip_nulls(jsonb_build_object(
                'trigger',            v_trigger,
                'count',              r.n,
                'binding_id',         r.binding_id,
                'website_project_id', r.website_project_id,
                'actor_user_id',      CASE WHEN v_trigger = 'manual' THEN v_actor END
            ))
        );
    END LOOP;
    RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.site_inquiries_log_deletion() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_site_inquiries_log_deletion ON public.site_inquiries;
CREATE TRIGGER trg_site_inquiries_log_deletion
    AFTER DELETE ON public.site_inquiries
    REFERENCING OLD TABLE AS removed
    FOR EACH STATEMENT EXECUTE FUNCTION public.site_inquiries_log_deletion();

-- ─────────────────────────────────────────────────────────────────────
-- 6. Löschlauf: markiert sich für das Protokoll (Signatur unverändert)
-- ─────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.purge_expired_site_inquiries()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_count INTEGER;
BEGIN
    PERFORM set_config('app.site_inquiry_purge', 'on', true);
    DELETE FROM public.site_inquiries WHERE delete_after <= now();
    GET DIAGNOSTICS v_count = ROW_COUNT;
    PERFORM set_config('app.site_inquiry_purge', '', true);
    RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.purge_expired_site_inquiries() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_expired_site_inquiries() TO service_role;

COMMENT ON FUNCTION public.purge_expired_site_inquiries() IS
    'P1-01/P1-09: Löscht Anfragen mit delete_after <= now(); Protokoll ohne Inhalte in runtime_events (site_inbox.inquiries_deleted, trigger=retention_schedule). Eingeplant durch 20261207191600 (pg_cron).';

-- ─────────────────────────────────────────────────────────────────────
-- 7. Status für die Oberfläche: Ist der Löschlauf eingeplant?
-- ─────────────────────────────────────────────────────────────────────

-- Gibt nur Betriebsmetadaten des einen Jobs zurück, keine Inhalte und
-- nichts mandantenbezogenes. Ohne pg_cron: nicht eingeplant.
CREATE OR REPLACE FUNCTION public.site_inquiry_retention_status()
RETURNS TABLE (
    auto_purge_scheduled BOOLEAN,
    schedule             TEXT,
    last_run_status      TEXT,
    last_run_at          TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_jobid    BIGINT;
    v_schedule TEXT;
    v_status   TEXT;
    v_at       TIMESTAMPTZ;
BEGIN
    IF to_regclass('cron.job') IS NOT NULL THEN
        EXECUTE $q$
            SELECT jobid, schedule FROM cron.job
             WHERE jobname = 'site-inquiry-retention-daily'
               AND active
               AND command LIKE '%purge_expired_site_inquiries()%'
             LIMIT 1
        $q$ INTO v_jobid, v_schedule;
    END IF;

    IF v_jobid IS NOT NULL AND to_regclass('cron.job_run_details') IS NOT NULL THEN
        EXECUTE $q$
            SELECT status, start_time FROM cron.job_run_details
             WHERE jobid = $1
             ORDER BY start_time DESC
             LIMIT 1
        $q$ INTO v_status, v_at USING v_jobid;
    END IF;

    RETURN QUERY SELECT v_jobid IS NOT NULL, v_schedule, v_status, v_at;
END;
$$;

REVOKE ALL ON FUNCTION public.site_inquiry_retention_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.site_inquiry_retention_status() TO authenticated, service_role;
