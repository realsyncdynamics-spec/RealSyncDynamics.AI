-- S-3 Local Growth Engine: Provider-Läufe (Budget-/Kostennachweis) und
-- Ergebnisse (Keyword-Messwerte, SERP-Snapshots) für DataForSEO.
-- ADDITIV / NON-BREAKING. Drei neue Tabellen + zwei Funktionen, keine Änderung
-- an bestehenden Objekten, kein DELETE auf Bestand.
--
-- STATUS: Freigabe E-LG-6 (Dominik, 14.12.2026) gilt für den Bau der Datei.
-- Angewendet wird sie erst nach Merge als eigener, freigegebener Schritt.
-- Rollback: supabase/rollback/20261214130000_local_growth_provider_runs.sql.
--
-- Leitplanken
--   * Schreiben ausschließlich service_role (Edge Function local-growth-provider)
--     über die beiden RPCs; authenticated liest nur Zeilen des eigenen Mandanten
--     (is_tenant_member), anon hat keinen Zugriff.
--   * Mandant kommt nie aus einem Request-Body: die Function ermittelt ihn aus
--     dem verifizierten JWT + memberships; Ergebniszeilen übernehmen tenant_id
--     und run_id aus dem Lauf, nicht aus dem Payload.
--   * Budget je DataForSEO-Konto (eine Abrechnung für alle Mandanten): Monats-
--     summe über ALLE Läufe des Providers, serialisiert per Advisory-Lock je
--     Provider. Offene Reservierungen zählen mit reserved_usd, abgerechnete mit
--     cost_usd. Grenzen kommen als Parameter aus der Function-Konfiguration
--     (LG_BUDGET_RUN_USD / LG_BUDGET_MONTH_USD) — hier steht kein Betrag.
--   * Idempotenz: request_hash je Mandant eindeutig, solange der Lauf offen oder
--     erfolgreich ist (fehlgeschlagene Läufe dürfen wiederholt werden).
--   * Unbekannte Messwerte bleiben NULL — nie Default 0.

-- ─────────────────────────────────────────────────────────────────────
-- 1. Provider-Läufe
-- ─────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.lg_provider_runs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    provider        TEXT NOT NULL CHECK (provider IN ('dataforseo')),
    operation       TEXT NOT NULL CHECK (operation IN ('keywords', 'serp')),
    endpoint        TEXT NOT NULL CHECK (endpoint ~ '^/v3/[a-z0-9_/]+$'),
    status          TEXT NOT NULL DEFAULT 'reserved'
                        CHECK (status IN ('reserved', 'succeeded', 'failed', 'abandoned')),
    reserved_usd    NUMERIC(12,6) NOT NULL CHECK (reserved_usd >= 0),
    -- NULL solange offen; danach abgerechneter Betrag (Antwort-`cost` oder
    -- konservativ die Reservierung, siehe cost_basis).
    cost_usd        NUMERIC(12,6) CHECK (cost_usd IS NULL OR cost_usd >= 0),
    cost_basis      TEXT CHECK (cost_basis IS NULL OR cost_basis IN ('response', 'reservation_fallback', 'not_sent')),
    request_hash    TEXT NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
    requested_by    UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    started_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at     TIMESTAMPTZ,
    error_code      TEXT CHECK (error_code IS NULL OR error_code ~ '^[a-z0-9_]{1,64}$'),
    CONSTRAINT lg_provider_runs_id_tenant UNIQUE (id, tenant_id),
    CONSTRAINT lg_provider_runs_settled CHECK (
        (status = 'reserved' AND cost_usd IS NULL AND finished_at IS NULL)
        OR (status <> 'reserved' AND cost_usd IS NOT NULL AND cost_basis IS NOT NULL AND finished_at IS NOT NULL)
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_lg_provider_runs_tenant_hash_active
    ON public.lg_provider_runs(tenant_id, request_hash)
    WHERE status IN ('reserved', 'succeeded');
CREATE INDEX IF NOT EXISTS idx_lg_provider_runs_provider_started
    ON public.lg_provider_runs(provider, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_lg_provider_runs_tenant_started
    ON public.lg_provider_runs(tenant_id, started_at DESC);

COMMENT ON TABLE public.lg_provider_runs IS
    'S-3 Local Growth: ein Provider-Request je Zeile (Reservierung vor dem Aufruf, Abrechnung danach). Schreiben nur service_role über lg_reserve_provider_run / lg_finish_provider_run.';

ALTER TABLE public.lg_provider_runs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "lg_provider_runs tenant-read" ON public.lg_provider_runs;
CREATE POLICY "lg_provider_runs tenant-read"
    ON public.lg_provider_runs FOR SELECT TO authenticated
    USING (public.is_tenant_member(tenant_id));

REVOKE ALL ON public.lg_provider_runs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.lg_provider_runs TO authenticated;
GRANT ALL ON public.lg_provider_runs TO service_role;

-- ─────────────────────────────────────────────────────────────────────
-- 2. Keyword-Messwerte (Google Ads über DataForSEO)
-- ─────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.lg_keyword_metrics (
    id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                UUID NOT NULL,
    run_id                   UUID NOT NULL,
    keyword                  TEXT NOT NULL CHECK (char_length(keyword) BETWEEN 1 AND 80),
    location_code            INTEGER CHECK (location_code IS NULL OR location_code > 0),
    location_name            TEXT CHECK (location_name IS NULL OR char_length(location_name) BETWEEN 1 AND 200),
    language                 TEXT NOT NULL CHECK (language IN ('de')),
    -- NULL = unbekannt (Provider lieferte keinen gültigen Wert). Nie 0 als Ersatz.
    search_volume            BIGINT CHECK (search_volume IS NULL OR search_volume >= 0),
    cpc_usd                  NUMERIC(12,4) CHECK (cpc_usd IS NULL OR cpc_usd >= 0),
    low_top_of_page_bid_usd  NUMERIC(12,4) CHECK (low_top_of_page_bid_usd IS NULL OR low_top_of_page_bid_usd >= 0),
    high_top_of_page_bid_usd NUMERIC(12,4) CHECK (high_top_of_page_bid_usd IS NULL OR high_top_of_page_bid_usd >= 0),
    -- Anzeigenwettbewerb (Google Ads), NICHT organische Schwierigkeit.
    competition              TEXT CHECK (competition IS NULL OR competition IN ('HIGH', 'MEDIUM', 'LOW')),
    competition_index        SMALLINT CHECK (competition_index IS NULL OR competition_index BETWEEN 0 AND 100),
    monthly_searches         JSONB CHECK (monthly_searches IS NULL OR jsonb_typeof(monthly_searches) = 'array'),
    source                   TEXT NOT NULL CHECK (char_length(source) BETWEEN 1 AND 100),
    collected_at             TIMESTAMPTZ NOT NULL,
    created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT lg_keyword_metrics_location_one CHECK ((location_code IS NULL) <> (location_name IS NULL)),
    CONSTRAINT lg_keyword_metrics_run_fk FOREIGN KEY (run_id, tenant_id)
        REFERENCES public.lg_provider_runs(id, tenant_id) ON DELETE CASCADE,
    CONSTRAINT lg_keyword_metrics_run_keyword UNIQUE (run_id, keyword)
);

CREATE INDEX IF NOT EXISTS idx_lg_keyword_metrics_tenant_keyword
    ON public.lg_keyword_metrics(tenant_id, keyword, collected_at DESC);

COMMENT ON TABLE public.lg_keyword_metrics IS
    'S-3 Local Growth: Keyword-Messwerte je Lauf. NULL = unbekannt (nie 0). Schreiben nur service_role (lg_finish_provider_run).';

ALTER TABLE public.lg_keyword_metrics ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "lg_keyword_metrics tenant-read" ON public.lg_keyword_metrics;
CREATE POLICY "lg_keyword_metrics tenant-read"
    ON public.lg_keyword_metrics FOR SELECT TO authenticated
    USING (public.is_tenant_member(tenant_id));

REVOKE ALL ON public.lg_keyword_metrics FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.lg_keyword_metrics TO authenticated;
GRANT ALL ON public.lg_keyword_metrics TO service_role;

-- ─────────────────────────────────────────────────────────────────────
-- 3. SERP-Snapshots (je Gerät)
-- ─────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.lg_serp_snapshots (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL,
    run_id          UUID NOT NULL,
    keyword         TEXT NOT NULL CHECK (char_length(keyword) BETWEEN 1 AND 700),
    location_code   INTEGER CHECK (location_code IS NULL OR location_code > 0),
    location_name   TEXT CHECK (location_name IS NULL OR char_length(location_name) BETWEEN 1 AND 200),
    language        TEXT NOT NULL CHECK (language IN ('de')),
    device          TEXT NOT NULL CHECK (device IN ('desktop', 'mobile')),
    depth           INTEGER NOT NULL CHECK (depth BETWEEN 1 AND 700),
    items           JSONB NOT NULL CHECK (jsonb_typeof(items) = 'array'),
    check_url       TEXT CHECK (check_url IS NULL OR char_length(check_url) <= 2000),
    source          TEXT NOT NULL CHECK (char_length(source) BETWEEN 1 AND 100),
    collected_at    TIMESTAMPTZ NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT lg_serp_snapshots_location_one CHECK ((location_code IS NULL) <> (location_name IS NULL)),
    CONSTRAINT lg_serp_snapshots_run_fk FOREIGN KEY (run_id, tenant_id)
        REFERENCES public.lg_provider_runs(id, tenant_id) ON DELETE CASCADE,
    CONSTRAINT lg_serp_snapshots_run_device UNIQUE (run_id, device)
);

CREATE INDEX IF NOT EXISTS idx_lg_serp_snapshots_tenant_keyword
    ON public.lg_serp_snapshots(tenant_id, keyword, device, collected_at DESC);

COMMENT ON TABLE public.lg_serp_snapshots IS
    'S-3 Local Growth: organische SERP je Keyword/Ort/Gerät. Schreiben nur service_role (lg_finish_provider_run).';

ALTER TABLE public.lg_serp_snapshots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "lg_serp_snapshots tenant-read" ON public.lg_serp_snapshots;
CREATE POLICY "lg_serp_snapshots tenant-read"
    ON public.lg_serp_snapshots FOR SELECT TO authenticated
    USING (public.is_tenant_member(tenant_id));

REVOKE ALL ON public.lg_serp_snapshots FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.lg_serp_snapshots TO authenticated;
GRANT ALL ON public.lg_serp_snapshots TO service_role;

-- ─────────────────────────────────────────────────────────────────────
-- 4. Reservierung VOR dem Provider-Aufruf (nur service_role)
-- ─────────────────────────────────────────────────────────────────────

-- Prüfen und Reservieren in EINER Transaktion, serialisiert je Provider
-- (ein DataForSEO-Konto = ein Budget). Ergebnis `outcome`:
--   reserved               neue Zeile, run_id gesetzt → Aufruf erlaubt
--   duplicate              gleicher request_hash offen/erfolgreich → kein Aufruf
--   budget_exceeded_run    Schätzung > Laufbudget → kein Aufruf
--   budget_exceeded_month  Monatssumme + Schätzung > Monatsbudget → kein Aufruf
--   rate_limited           letzter Lauf des Providers jünger als p_min_interval_ms
-- Offene Reservierungen älter als p_stale_after_seconds werden 'abandoned' und
-- bleiben mit reserved_usd im Monatsverbrauch (Aufruf evtl. erfolgt).
CREATE OR REPLACE FUNCTION public.lg_reserve_provider_run(
    p_tenant_id            UUID,
    p_provider             TEXT,
    p_operation            TEXT,
    p_endpoint             TEXT,
    p_request_hash         TEXT,
    p_reserved_usd         NUMERIC,
    p_run_limit_usd        NUMERIC,
    p_month_limit_usd      NUMERIC,
    p_requested_by         UUID,
    p_min_interval_ms      INTEGER,
    p_stale_after_seconds  INTEGER
)
RETURNS TABLE (
    outcome          TEXT,
    run_id           UUID,
    existing_status  TEXT,
    month_spent_usd  NUMERIC,
    month_limit_usd  NUMERIC,
    run_limit_usd    NUMERIC
)
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_existing_id     UUID;
    v_existing_status TEXT;
    v_spent           NUMERIC;
    v_last_start      TIMESTAMPTZ;
    v_id              UUID;
    v_month_start     TIMESTAMPTZ := date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
BEGIN
    IF p_tenant_id IS NULL
       OR p_reserved_usd IS NULL OR p_reserved_usd < 0
       OR p_run_limit_usd IS NULL OR p_run_limit_usd <= 0
       OR p_month_limit_usd IS NULL OR p_month_limit_usd <= 0
       OR p_min_interval_ms IS NULL OR p_min_interval_ms < 0
       OR p_stale_after_seconds IS NULL OR p_stale_after_seconds < 60
       OR p_request_hash IS NULL OR p_request_hash !~ '^[0-9a-f]{64}$' THEN
        RAISE EXCEPTION 'lg_reserve_provider_run: invalid argument' USING ERRCODE = '22023';
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended('lg_provider:' || p_provider, 0));

    UPDATE public.lg_provider_runs r
       SET status = 'abandoned',
           cost_usd = r.reserved_usd,
           cost_basis = 'reservation_fallback',
           error_code = 'stale_reservation',
           finished_at = now()
     WHERE r.provider = p_provider
       AND r.status = 'reserved'
       AND r.started_at < now() - make_interval(secs => p_stale_after_seconds);

    SELECT r.id, r.status INTO v_existing_id, v_existing_status
      FROM public.lg_provider_runs r
     WHERE r.tenant_id = p_tenant_id
       AND r.request_hash = p_request_hash
       AND r.status IN ('reserved', 'succeeded');

    SELECT COALESCE(SUM(CASE WHEN r.status = 'reserved' THEN r.reserved_usd
                             ELSE COALESCE(r.cost_usd, r.reserved_usd) END), 0)
      INTO v_spent
      FROM public.lg_provider_runs r
     WHERE r.provider = p_provider
       AND r.started_at >= v_month_start;

    IF v_existing_id IS NOT NULL THEN
        RETURN QUERY SELECT 'duplicate'::TEXT, v_existing_id, v_existing_status, v_spent, p_month_limit_usd, p_run_limit_usd;
        RETURN;
    END IF;

    IF p_reserved_usd > p_run_limit_usd THEN
        RETURN QUERY SELECT 'budget_exceeded_run'::TEXT, NULL::UUID, NULL::TEXT, v_spent, p_month_limit_usd, p_run_limit_usd;
        RETURN;
    END IF;

    IF v_spent + p_reserved_usd > p_month_limit_usd THEN
        RETURN QUERY SELECT 'budget_exceeded_month'::TEXT, NULL::UUID, NULL::TEXT, v_spent, p_month_limit_usd, p_run_limit_usd;
        RETURN;
    END IF;

    SELECT max(r.started_at) INTO v_last_start
      FROM public.lg_provider_runs r
     WHERE r.provider = p_provider;
    IF v_last_start IS NOT NULL
       AND v_last_start > now() - make_interval(secs => p_min_interval_ms / 1000.0) THEN
        RETURN QUERY SELECT 'rate_limited'::TEXT, NULL::UUID, NULL::TEXT, v_spent, p_month_limit_usd, p_run_limit_usd;
        RETURN;
    END IF;

    INSERT INTO public.lg_provider_runs (
        tenant_id, provider, operation, endpoint, status, reserved_usd, request_hash, requested_by
    ) VALUES (
        p_tenant_id, p_provider, p_operation, p_endpoint, 'reserved', p_reserved_usd, p_request_hash, p_requested_by
    )
    RETURNING id INTO v_id;

    RETURN QUERY SELECT 'reserved'::TEXT, v_id, NULL::TEXT, v_spent, p_month_limit_usd, p_run_limit_usd;
END;
$$;

REVOKE ALL ON FUNCTION public.lg_reserve_provider_run(
    UUID, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, UUID, INTEGER, INTEGER
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lg_reserve_provider_run(
    UUID, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, UUID, INTEGER, INTEGER
) TO service_role;

-- ─────────────────────────────────────────────────────────────────────
-- 5. Abrechnung + Ergebnisse atomar (nur service_role)
-- ─────────────────────────────────────────────────────────────────────

-- Schließt genau einen offenen Lauf ab und schreibt seine Ergebnisse in
-- derselben Transaktion. tenant_id/run_id der Ergebniszeilen stammen aus dem
-- Lauf. Rückgabe false = Lauf nicht offen (bereits abgeschlossen/unbekannt) —
-- dann wird nichts geschrieben.
CREATE OR REPLACE FUNCTION public.lg_finish_provider_run(
    p_run_id      UUID,
    p_tenant_id   UUID,
    p_status      TEXT,
    p_cost_usd    NUMERIC,
    p_cost_basis  TEXT,
    p_error_code  TEXT,
    p_keywords    JSONB,
    p_serp        JSONB
)
RETURNS BOOLEAN
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_run public.lg_provider_runs%ROWTYPE;
BEGIN
    IF p_status NOT IN ('succeeded', 'failed') OR p_cost_usd IS NULL OR p_cost_usd < 0 THEN
        RAISE EXCEPTION 'lg_finish_provider_run: invalid argument' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_run
      FROM public.lg_provider_runs r
     WHERE r.id = p_run_id AND r.tenant_id = p_tenant_id AND r.status = 'reserved'
     FOR UPDATE;
    IF NOT FOUND THEN
        RETURN false;
    END IF;

    IF p_status = 'succeeded' AND v_run.operation = 'keywords' AND jsonb_typeof(COALESCE(p_keywords, '[]'::jsonb)) = 'array' THEN
        INSERT INTO public.lg_keyword_metrics (
            tenant_id, run_id, keyword, location_code, location_name, language,
            search_volume, cpc_usd, low_top_of_page_bid_usd, high_top_of_page_bid_usd,
            competition, competition_index, monthly_searches, source, collected_at
        )
        SELECT v_run.tenant_id, v_run.id, k.keyword, k.location_code, k.location_name, k.language,
               k.search_volume, k.cpc_usd, k.low_top_of_page_bid_usd, k.high_top_of_page_bid_usd,
               k.competition, k.competition_index, k.monthly_searches, k.source, k.collected_at
          FROM jsonb_to_recordset(COALESCE(p_keywords, '[]'::jsonb)) AS k(
              keyword TEXT, location_code INTEGER, location_name TEXT, language TEXT,
              search_volume BIGINT, cpc_usd NUMERIC, low_top_of_page_bid_usd NUMERIC,
              high_top_of_page_bid_usd NUMERIC, competition TEXT, competition_index SMALLINT,
              monthly_searches JSONB, source TEXT, collected_at TIMESTAMPTZ
          );
    END IF;

    IF p_status = 'succeeded' AND v_run.operation = 'serp' AND jsonb_typeof(COALESCE(p_serp, '[]'::jsonb)) = 'array' THEN
        INSERT INTO public.lg_serp_snapshots (
            tenant_id, run_id, keyword, location_code, location_name, language,
            device, depth, items, check_url, source, collected_at
        )
        SELECT v_run.tenant_id, v_run.id, s.keyword, s.location_code, s.location_name, s.language,
               s.device, s.depth, s.items, s.check_url, s.source, s.collected_at
          FROM jsonb_to_recordset(COALESCE(p_serp, '[]'::jsonb)) AS s(
              keyword TEXT, location_code INTEGER, location_name TEXT, language TEXT,
              device TEXT, depth INTEGER, items JSONB, check_url TEXT, source TEXT, collected_at TIMESTAMPTZ
          );
    END IF;

    UPDATE public.lg_provider_runs r
       SET status = p_status,
           cost_usd = p_cost_usd,
           cost_basis = p_cost_basis,
           error_code = p_error_code,
           finished_at = now()
     WHERE r.id = v_run.id;

    RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.lg_finish_provider_run(
    UUID, UUID, TEXT, NUMERIC, TEXT, TEXT, JSONB, JSONB
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lg_finish_provider_run(
    UUID, UUID, TEXT, NUMERIC, TEXT, TEXT, JSONB, JSONB
) TO service_role;
