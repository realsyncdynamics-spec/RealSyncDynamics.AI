-- Rollback 20261214130000_local_growth_provider_runs.sql (S-3 Local Growth).
-- NICHT OHNE FREIGABE ausführen (AGENTS.md → Freigaben).
--
-- Wirkung: Entfernt alle Objekte aus 20261214130000_local_growth_provider_runs.sql.
--   * ACHTUNG DATENVERLUST: lg_keyword_metrics, lg_serp_snapshots und
--     lg_provider_runs werden mit Inhalt gelöscht — damit auch der Kosten-
--     nachweis der DataForSEO-Läufe. Vorher exportieren (Abgleich mit der
--     Provider-Abrechnung).
--   * Edge Function `local-growth-provider` vorher stilllegen (Secrets
--     LG_BUDGET_* entfernen → blocked_missing_budget); ohne Tabellen antwortet
--     sie fail-closed mit 503 (Reservierung scheitert), ruft den Provider nicht auf.
--   * Bestehende Objekte sind nicht betroffen (die Migration ist additiv).
-- Idempotent.

BEGIN;

DROP FUNCTION IF EXISTS public.lg_finish_provider_run(UUID, UUID, TEXT, NUMERIC, TEXT, TEXT, JSONB, JSONB);
DROP FUNCTION IF EXISTS public.lg_reserve_provider_run(
    UUID, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, UUID, INTEGER, INTEGER
);

-- Ergebnis-Tabellen zuerst (Fremdschlüssel auf lg_provider_runs).
DROP TABLE IF EXISTS public.lg_serp_snapshots;
DROP TABLE IF EXISTS public.lg_keyword_metrics;
DROP TABLE IF EXISTS public.lg_provider_runs;

COMMIT;
