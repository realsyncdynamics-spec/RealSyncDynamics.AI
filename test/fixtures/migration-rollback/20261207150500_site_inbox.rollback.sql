-- Rollback P1-01 (Anfragen-Inbox für SYNC Pages).
-- NICHT OHNE FREIGABE ausführen (AGENTS.md → Freigaben).
--
-- Reihenfolge: Falls die Folgemigrationen angewendet wurden, zuerst deren
-- Rollbacks ausführen:
--   1. supabase/rollback/20261207191600_site_inquiry_retention_cron.sql (#2607)
--   2. supabase/rollback/20261207191500_site_inquiry_retention.sql      (#2607)
--
-- Wirkung: Entfernt alle Objekte aus 20261207150500_site_inbox.sql.
--   * ACHTUNG DATENVERLUST: Die Tabellen `site_inquiries` und
--     `site_inbox_bindings` werden mit Inhalt gelöscht. Vorher die Anfragen
--     der Mandanten exportieren bzw. die Aufbewahrungspflichten prüfen.
--   * Veröffentlichte Seiten behalten das gerenderte Formular, bis sie neu
--     veröffentlicht werden; die Edge Function `site-inbox` antwortet ohne
--     Tabellen fail-closed (keine Speicherung). Function vorher deaktivieren.
--   * Bestehende Objekte sind nicht betroffen (die Migration ist additiv).
-- Idempotent.

BEGIN;

-- Funktionen (öffentliche Auflösung, Schreiben, Löschlauf)
DROP FUNCTION IF EXISTS public.purge_expired_site_inquiries();
DROP FUNCTION IF EXISTS public.submit_site_inquiry(
    UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TIMESTAMPTZ, TEXT, TEXT, BOOLEAN
);
DROP FUNCTION IF EXISTS public.resolve_site_inbox(TEXT);

-- Anfragen (Policies, Indizes und Grants fallen mit der Tabelle)
DROP TABLE IF EXISTS public.site_inquiries;

-- Bindings: Trigger vor der Trigger-Funktion, dann Tabelle
DROP TRIGGER IF EXISTS trg_site_inbox_bindings_guard ON public.site_inbox_bindings;
DROP TABLE IF EXISTS public.site_inbox_bindings;
DROP FUNCTION IF EXISTS public.site_inbox_bindings_guard();
DROP FUNCTION IF EXISTS public.site_inbox_new_ref();

COMMIT;
