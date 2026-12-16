-- Rollback 20261212110000_gdpr_audits_score_assessable.sql (#2660).
-- NICHT OHNE FREIGABE ausführen (AGENTS.md → Freigaben).
--
-- Wirkung:
--   * platform_stats() zählt open_risks und evidence_pct wieder über alle
--     Scans (Definition aus 20260623000000_public_platform_stats_rpc.sql),
--     also auch fehlgeschlagene. Grants bleiben (CREATE OR REPLACE).
--   * Die berechnete Spalte gdpr_audits.score_assessable wird entfernt. Kein
--     Datenverlust: der Wert wird nur aus issues/fetched_status/fetch_error
--     abgeleitet; score und alle übrigen Spalten bleiben unverändert.
--   * Vorher prüfen, dass kein Code score_assessable liest.
-- Reihenfolge: zuerst die Funktion (sie referenziert die Spalte), dann die Spalte.
-- Idempotent.

BEGIN;

CREATE OR REPLACE FUNCTION public.platform_stats()
RETURNS TABLE (
  domains_scanned  INTEGER,
  audits_total     INTEGER,
  open_risks       INTEGER,
  evidence_pct     INTEGER,
  last_scan_at     TIMESTAMPTZ
)
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT
    count(DISTINCT g.domain)::int                                       AS domains_scanned,
    count(*)::int                                                       AS audits_total,
    count(*) FILTER (WHERE g.severity IN ('high', 'critical'))::int     AS open_risks,
    COALESCE(
      round(
        100.0 * count(*) FILTER (WHERE g.score >= 50)
        / NULLIF(count(*), 0)
      )::int,
      0
    )                                                                   AS evidence_pct,
    max(g.created_at)                                                   AS last_scan_at
  FROM public.gdpr_audits g;
$$;

ALTER TABLE public.gdpr_audits DROP COLUMN IF EXISTS score_assessable;

COMMIT;
