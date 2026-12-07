-- Rollback OPS-01: Partitionspflege für public.runtime_events zurücknehmen.
--
-- Entfernt den Cron-Job und die Wartungsfunktion. Bereits angelegte
-- Monatspartitionen BLEIBEN bestehen — sie sind leer oder enthalten
-- Prüfpfad-Zeilen; ein DROP würde Nachweise vernichten. Nach dem Rollback
-- gilt wieder die Frist der letzten vorhandenen Partition.
--
-- Idempotent: mehrfach ausführbar, auch ohne vorherige Forward-Migration.

BEGIN;

DO $cron$
BEGIN
    IF to_regnamespace('cron') IS NULL OR to_regclass('cron.job') IS NULL THEN
        RAISE NOTICE 'OPS-01 Rollback: cron.job nicht vorhanden — nichts zu tun';
        RETURN;
    END IF;

    IF EXISTS (
        SELECT 1 FROM cron.job
         WHERE jobname = 'runtime-events-partition-maintenance-daily'
    ) THEN
        PERFORM cron.unschedule('runtime-events-partition-maintenance-daily');
    END IF;
END
$cron$;

DROP FUNCTION IF EXISTS public.runtime_events_ensure_future_partitions(INT);

COMMIT;
