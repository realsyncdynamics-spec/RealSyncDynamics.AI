-- gdpr_audits.score_assessable — fehlgeschlagene Scans in Aggregaten nicht als Ergebnis zählen.
--
-- Hintergrund (Scan-Bug 07.12.2026, PR #2589/#2592): Eine nicht erreichbare
-- Domain erhält genau einen Befund `fetch_failed` (high, −12) und damit
-- score = 88. Oberfläche, Mail, PDF und Recheck zeigen dafür inzwischen keine
-- Punktzahl mehr. `score` ist aber INTEGER NOT NULL und wird von rund 30
-- Lesern genutzt; ihn auf NULL umzustellen wäre ein breiter, riskanter Umbau.
--
-- Diese Migration ist rein additiv:
--   1. Neue berechnete Spalte `score_assessable` (GENERATED … STORED). Sie
--      spiegelt `isUnassessableAudit()` aus
--      supabase/functions/_shared/scan-coverage.ts und gilt automatisch für
--      Bestandszeilen und neue Scans — kein Backfill, keine Insert-Änderung.
--   2. `platform_stats()` zählt `evidence_pct` und `open_risks` nur noch über
--      bewertbare Scans. Bisher wurde jeder unerreichbare Scan als „offenes
--      Risiko“ (severity high) und als „auditfähige Evidenz“ (88 ≥ 50) gezählt.
--
-- `score` selbst bleibt unverändert (keine Datenänderung, keine Löschung).
-- Hinweis Betrieb: ADD COLUMN … STORED schreibt die Tabelle einmal neu
-- (ACCESS EXCLUSIVE für die Dauer des Rewrites).
-- Rechte von platform_stats() bleiben unverändert (CREATE OR REPLACE erhält
-- bestehende GRANTs/REVOKEs).

ALTER TABLE public.gdpr_audits
  ADD COLUMN IF NOT EXISTS score_assessable BOOLEAN
  GENERATED ALWAYS AS (
    fetched_status IS NOT NULL
    AND fetched_status < 400
    AND fetch_error IS NULL
    AND NOT (issues @> '[{"id": "fetch_failed"}]'::jsonb)
    AND NOT (issues @> '[{"id": "scan_coverage_limited"}]'::jsonb)
  ) STORED;

COMMENT ON COLUMN public.gdpr_audits.score_assessable IS
  'false = Scan fehlgeschlagen oder nur eingeschränkt (fetch_failed, scan_coverage_limited, HTTP >= 400, kein Status). '
  '`score` ist dann kein Ergebnis und darf weder angezeigt noch aggregiert werden. Spiegelt isUnassessableAudit().';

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
    count(*) FILTER (
      WHERE g.score_assessable AND g.severity IN ('high', 'critical')
    )::int                                                              AS open_risks,
    COALESCE(
      round(
        100.0 * count(*) FILTER (WHERE g.score_assessable AND g.score >= 50)
        / NULLIF(count(*) FILTER (WHERE g.score_assessable), 0)
      )::int,
      0
    )                                                                   AS evidence_pct,
    max(g.created_at)                                                   AS last_scan_at
  FROM public.gdpr_audits g;
$$;
