-- Rollback P1-09 (Zeitplan): täglichen Löschlauf für Anfragen austragen.
-- NICHT OHNE FREIGABE ausführen. Nur nötig, wenn
-- 20261207191600_site_inquiry_retention_cron.sql angewendet wurde.
-- Folge: Abgelaufene Anfragen bleiben liegen, bis der Job wieder eingeplant
-- oder purge_expired_site_inquiries() manuell aufgerufen wird. Die Oberfläche
-- zeigt dann wieder „automatische Löschung wird mit Inbetriebnahme aktiviert“.
-- Idempotent.

DO $do$
BEGIN
  IF to_regclass('cron.job') IS NULL THEN
    RAISE NOTICE 'site-inquiry-retention-daily: cron.job nicht vorhanden — nichts zu tun';
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'site-inquiry-retention-daily') THEN
    PERFORM cron.unschedule('site-inquiry-retention-daily');
  END IF;
END
$do$;
