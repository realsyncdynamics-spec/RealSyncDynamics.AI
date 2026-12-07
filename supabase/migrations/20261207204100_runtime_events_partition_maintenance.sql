-- OPS-01: Partitionspflege für den Prüfpfad `public.runtime_events`.
--
-- Befund (Produktion, nur lesend geprüft am 2026-12-07):
--   Vorhanden sind die Monatspartitionen runtime_events_202604 bis
--   runtime_events_202702. `runtime_events` ist RANGE-partitioniert auf `ts`
--   und hat KEINE DEFAULT-Partition. Ab 2027-03-01 00:00 UTC scheitert damit
--   jeder INSERT ("no partition of relation ... found for row").
--
-- Ursache: 20260602100000_runtime_events_backbone.sql legt nur einmalig die
-- Monate -1..+6 an. Der Kommentar an `runtime_events_ensure_partition`
-- verlangt einen Cron-Job, der ~12 Monate vorhält — den gab es nie.
--
-- Diese Migration (rein additiv, idempotent):
--   1. `public.runtime_events_ensure_future_partitions(p_months_ahead)` stellt
--      den laufenden Monat und die nächsten p_months_ahead Monate (Standard 12)
--      sicher. Sie ruft `runtime_events_ensure_partition` NUR für fehlende
--      Monate auf — vorhandene Partitionen werden nicht angefasst (das
--      `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` im Helfer nähme sonst
--      täglich eine ACCESS-EXCLUSIVE-Sperre auf die heiße Monatspartition).
--      Zeitzone fest UTC, damit Monatsgrenzen unabhängig von der Sitzung sind.
--      lock_timeout 5s: kommt die Sperre auf den Parent nicht zustande, wird
--      der Monat übersprungen (WARNING) und am nächsten Tag erneut versucht,
--      statt INSERTs hinter einer Warteschlange zu blockieren.
--      Ausführbar nur für postgres (Eigentümer) und service_role.
--   2. Täglicher pg_cron-Job `runtime-events-partition-maintenance-daily`
--      um 02:41 UTC (kollidiert mit keinem Plan im Repo). Fehlt das
--      cron-Schema, wird die Registrierung still übersprungen (Muster RSD-013).
--   3. Einmaliger Aufruf, damit sofort 12 Monate im Voraus abgedeckt sind.
--
-- Bewusst NICHT enthalten:
--   - keine DEFAULT-Partition (Zeilen darin müssten beim Anlegen des passenden
--     Monats verschoben werden — das widerspricht Append-only/Hash-Kette),
--   - kein DROP/DETACH alter Partitionen (Aufbewahrung bleibt unverändert).
--
-- Rollback: supabase/rollback/20261207204100_runtime_events_partition_maintenance.sql

BEGIN;

CREATE OR REPLACE FUNCTION public.runtime_events_ensure_future_partitions(
    p_months_ahead INT DEFAULT 12
)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET timezone TO 'UTC'
SET lock_timeout TO '5s'
AS $$
DECLARE
    v_base    DATE := date_trunc('month', now())::date;
    v_month   DATE;
    v_name    TEXT;
    v_rel     REGCLASS;
    v_created INT := 0;
    m         INT;
BEGIN
    IF p_months_ahead IS NULL OR p_months_ahead < 0 OR p_months_ahead > 36 THEN
        RAISE EXCEPTION 'runtime_events_ensure_future_partitions: p_months_ahead muss zwischen 0 und 36 liegen (war %)',
            p_months_ahead
            USING ERRCODE = '22023';
    END IF;

    IF to_regclass('public.runtime_events') IS NULL THEN
        RAISE EXCEPTION 'runtime_events_ensure_future_partitions: public.runtime_events fehlt'
            USING ERRCODE = '42P01';
    END IF;

    FOR m IN 0..p_months_ahead LOOP
        v_month := (v_base + make_interval(months => m))::date;
        v_name  := format('runtime_events_%s', to_char(v_month, 'YYYYMM'));
        v_rel   := to_regclass(format('public.%I', v_name));

        IF v_rel IS NOT NULL THEN
            -- Name belegt: muss eine Partition von runtime_events sein, sonst
            -- wäre der Monat nur scheinbar abgedeckt. Laut scheitern.
            IF NOT EXISTS (
                SELECT 1
                  FROM pg_inherits i
                 WHERE i.inhrelid  = v_rel
                   AND i.inhparent = 'public.runtime_events'::regclass
            ) THEN
                RAISE EXCEPTION 'runtime_events_ensure_future_partitions: % existiert, ist aber keine Partition von public.runtime_events',
                    v_name
                    USING ERRCODE = '42P07';
            END IF;
            CONTINUE;
        END IF;

        BEGIN
            PERFORM public.runtime_events_ensure_partition(v_month::timestamptz);
            v_created := v_created + 1;
            RAISE NOTICE 'runtime_events: Partition % angelegt', v_name;
        EXCEPTION WHEN lock_not_available THEN
            RAISE WARNING 'runtime_events: Sperre für Partition % nicht erhalten — nächster Lauf versucht es erneut',
                v_name;
        END;
    END LOOP;

    -- Lückenprüfung: Monatsgrenzen hängen an der Sitzungszeitzone beim
    -- Anlegen. Wurde eine ältere Partition in einer anderen Zeitzone als UTC
    -- angelegt, entsteht an der Nahtstelle eine Lücke von einigen Stunden.
    -- Nur melden (WARNING), nichts umbauen — Partitionen sind Prüfpfad.
    FOR v_name IN
        WITH b AS (
            SELECT c.relname,
                   bnd[1]::timestamptz AS lo,
                   bnd[2]::timestamptz AS hi
              FROM pg_inherits i
              JOIN pg_class c ON c.oid = i.inhrelid
              CROSS JOIN LATERAL regexp_match(
                  pg_get_expr(c.relpartbound, c.oid),
                  $re$FROM \('([^']+)'\) TO \('([^']+)'\)$re$
              ) AS bnd
             WHERE i.inhparent = 'public.runtime_events'::regclass
        ), o AS (
            SELECT relname, lo, lag(hi) OVER (ORDER BY lo) AS prev_hi
              FROM b
        )
        SELECT relname
          FROM o
         WHERE prev_hi IS NOT NULL AND prev_hi < lo
    LOOP
        RAISE WARNING 'runtime_events: Lücke vor Partition % (Zeitzone beim Anlegen prüfen)',
            v_name;
    END LOOP;

    RETURN v_created;
END;
$$;

COMMENT ON FUNCTION public.runtime_events_ensure_future_partitions(INT) IS
    'OPS-01. Stellt die Monatspartitionen von public.runtime_events für den '
    'laufenden und die nächsten p_months_ahead Monate (UTC) sicher; legt nur '
    'fehlende an, löscht oder trennt nie. Rückgabe: Anzahl neu angelegter '
    'Partitionen. Täglich per pg_cron (runtime-events-partition-maintenance-daily).';

REVOKE ALL ON FUNCTION public.runtime_events_ensure_future_partitions(INT)
    FROM PUBLIC;
REVOKE ALL ON FUNCTION public.runtime_events_ensure_future_partitions(INT)
    FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.runtime_events_ensure_future_partitions(INT)
    TO service_role;

-- Täglicher Job. cron.schedule mit vorhandenem Jobnamen ersetzt den Job
-- (pg_cron >= 1.3, ebenso der CI-Stub) — damit idempotent.
DO $cron$
BEGIN
    IF to_regnamespace('cron') IS NULL OR to_regclass('cron.job') IS NULL THEN
        RAISE NOTICE 'OPS-01: cron.job nicht vorhanden — Job-Registrierung übersprungen';
        RETURN;
    END IF;

    PERFORM cron.schedule(
        'runtime-events-partition-maintenance-daily',
        '41 2 * * *',
        $job$ SELECT public.runtime_events_ensure_future_partitions(12) $job$
    );
END
$cron$;

-- Sofort 12 Monate abdecken.
SELECT public.runtime_events_ensure_future_partitions(12);

COMMIT;
