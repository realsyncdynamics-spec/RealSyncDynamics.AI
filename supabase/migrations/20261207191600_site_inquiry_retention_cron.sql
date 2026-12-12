-- P1-09: Täglicher Löschlauf für Anfragen (SYNC Pages) einplanen (pg_cron).
--
-- STATUS: NICHT OHNE FREIGABE anwenden (AGENTS.md → Freigaben). Erst nach
-- 20261207150500_site_inbox.sql und 20261207191500_site_inquiry_retention.sql.
-- Rollback: supabase/rollback/20261207191600_site_inquiry_retention_cron.sql.
--
-- Eigene Migration (Muster: 20261015130000_funnel_lead_retention_cron.sql),
-- damit der Zeitplan getrennt von der Frist-Logik freigegeben wird. Ohne
-- diese Datei existiert `purge_expired_site_inquiries()`, läuft aber nie —
-- die Oberfläche zeigt dann über `site_inquiry_retention_status()` weiter
-- „automatische Löschung wird mit Inbetriebnahme aktiviert“.
--
-- Zeitplan 03:41 UTC täglich: freie Minute neben den übrigen 3-Uhr-Jobs
-- (dsr-erasure-sweep 3:01, marketing-events-cleanup 3:15,
-- funnel-lead-retention 3:17, website-rescan 3:30).
--
-- Reines SQL, kein HTTP-Aufruf, kein Vault-Secret nötig. Der Lauf schreibt je
-- Mandant und Eingang einen Prüfpfad-Eintrag ohne Inhalte
-- (runtime_events: site_inbox.inquiries_deleted, trigger=retention_schedule).
-- Fehlläufe sieht der generische Cron-Health-Guard (scripts/check-cron-health.mjs).
-- IDEMPOTENT: ein vorhandener Job gleichen Namens wird ersetzt.

BEGIN;

DO $do$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'site-inquiry-retention-daily') THEN
    PERFORM cron.unschedule('site-inquiry-retention-daily');
  END IF;
END
$do$;

SELECT cron.schedule(
  'site-inquiry-retention-daily',
  '41 3 * * *',
  $cron$ SELECT public.purge_expired_site_inquiries() $cron$
);

COMMIT;
