-- Rollback P1-09 (Frist je Eingang, Löschprotokoll, Status-RPC).
-- NICHT OHNE FREIGABE ausführen. Vorher den Zeitplan zurücknehmen:
-- supabase/rollback/20261207191600_site_inquiry_retention_cron.sql.
--
-- Wirkung: Stellt den Stand nach 20261207143000_site_inbox.sql wieder her.
--   * `delete_after` bestehender Anfragen bleibt, wie es ist (keine Löschung,
--     keine Neuberechnung). Neue Anfragen erhalten wieder den Spalten-Default
--     (180 Tage).
--   * Die gewählten Fristen je Eingang (`retention_days`) gehen verloren.
--   * Bereits geschriebene Prüfpfad-Einträge in runtime_events bleiben
--     (append-only, gewollt).
-- Idempotent.

BEGIN;

DROP TRIGGER IF EXISTS trg_site_inquiries_log_deletion ON public.site_inquiries;
DROP TRIGGER IF EXISTS trg_site_inquiries_set_delete_after ON public.site_inquiries;
DROP TRIGGER IF EXISTS trg_site_inbox_bindings_retention_changed ON public.site_inbox_bindings;

DROP FUNCTION IF EXISTS public.site_inquiries_log_deletion();
DROP FUNCTION IF EXISTS public.site_inquiries_set_delete_after();
DROP FUNCTION IF EXISTS public.site_inbox_bindings_retention_changed();
DROP FUNCTION IF EXISTS public.site_inquiry_retention_status();
DROP FUNCTION IF EXISTS public.site_inbox_audit(UUID, TEXT, JSONB);

-- Löschlauf in der Fassung aus 20261207143000 (ohne Protokoll-Markierung).
CREATE OR REPLACE FUNCTION public.purge_expired_site_inquiries()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_count INTEGER;
BEGIN
    DELETE FROM public.site_inquiries WHERE delete_after <= now();
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.purge_expired_site_inquiries() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_expired_site_inquiries() TO service_role;

DO $do$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'site_inbox_bindings'
                  AND column_name = 'retention_days') THEN
        REVOKE INSERT (retention_days), UPDATE (retention_days) ON public.site_inbox_bindings FROM authenticated;
    END IF;
END
$do$;
ALTER TABLE public.site_inbox_bindings DROP CONSTRAINT IF EXISTS site_inbox_bindings_retention_days_allowed;
ALTER TABLE public.site_inbox_bindings DROP COLUMN IF EXISTS retention_days;

COMMIT;
