-- D2 (PR #2523, AP-PR-02): atomare, idempotente Reservierung/Abrechnung der
-- KI-Kontingente des ai-gateway (limit.ai_calls_monthly, limit.ai_tokens_monthly).
--
-- ADDITIV. Eine neue Tabelle, vier neue Funktionen. Keine bestehende Tabelle,
-- Policy, Funktion, Preis-, Plan- oder Entitlement-Zeile wird verändert,
-- kein DROP, keine Datenlöschung, kein pg_cron-Job.
--
-- Ablauf im ai-gateway (supabase/functions/ai-gateway):
--   ai_quota_reserve  VOR dem Provider-Aufruf: Aufrufe +1, Tokens = geschätzte
--                     Eingabe + geklemmtes max_tokens. Ablehnung → 402, kein Provider.
--   ai_quota_settle   nach Erfolg: tatsächlicher Verbrauch → usage_events
--                     (Trigger pflegt usage_totals), Reservierung geschlossen.
--   ai_quota_release  bei Fehler/Abbruch: Reservierung freigegeben, keine Buchung.
--   ai_quota_sweep_expired  Bereinigung verwaister Reservierungen (Status
--                     'expired', keine Buchung). NICHT eingeplant — Einplanung
--                     ist eine eigene Betriebsfreigabe. Abgelaufene
--                     Reservierungen zählen ohnehin nicht mehr (expires_at).
--
-- Regel (identisch zu _shared/quotaRule.ts, Entscheidung D1 = A):
--   Plan-Limit = Wert aus tenant_entitlements(p_tenant_id)
--     Schlüssel fehlt → KEINE Planprüfung (nur globale hard_limit greift)
--     -1 → unbegrenzt · 0 → kein Kontingent · n > 0 → Obergrenze
--     anderer Wert / doppelter Schlüssel → Exception (fail-closed, Gateway 503)
--   Globale hard_limit aus usage_limits_config: NULL/keine Zeile → keine Grenze,
--     n >= 0 → Obergrenze, negativ → Exception (fail-closed)
--   Geprüft wird: gebuchter Monatsstand (usage_totals)
--               + offene, nicht abgelaufene Reservierungen des Monats
--               + angefragte Menge  <=  Limit
--
-- Atomarität: pg_advisory_xact_lock je (Mandant, Metrik), in fester
-- Reihenfolge (calls vor tokens → kein Deadlock), VOR dem Lesen und bis zum
-- Commit gehalten. Settle/Release nehmen dieselben Sperren. Kein
-- SELECT … FOR UPDATE auf usage_totals: ohne gebuchten Verbrauch gibt es dort
-- keine Zeile, die man sperren könnte (gleiches Argument wie 20261030001500).
--
-- Idempotenz: request_id je Mandant und Metrik eindeutig. Ein zweiter
-- reserve-Aufruf mit derselben request_id legt nichts an und liefert
-- 'existing' (der Gateway lehnt ihn ohne Provider-Aufruf ab, 409).
-- settle/release sind wiederholbar ohne Doppelbuchung.
--
-- Grenzen (ehrlich, siehe PR-Text):
--   * Die Token-Reservierung ist eine SCHÄTZUNG. settle bucht den echten
--     Verbrauch, auch wenn er die Reservierung übersteigt; die Überschreitung
--     ist auf den Schätzfehler laufender Aufrufe begrenzt.
--   * Andere Schreiber derselben Schlüssel (recordUsage außerhalb des
--     Gateways) nehmen die Sperre nicht; sie buchen ohnehin nachträglich.
--   * Läuft eine Reservierung ab, bevor settle kommt, zählt sie nicht mehr;
--     ein spätes settle bucht trotzdem den echten Verbrauch.

BEGIN;

-- ============================================================
-- 1. Reservierungen
-- ============================================================
CREATE TABLE IF NOT EXISTS public.ai_quota_reservations (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid        NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  request_id    text        NOT NULL CHECK (length(request_id) BETWEEN 1 AND 200),
  metric        text        NOT NULL CHECK (metric IN ('limit.ai_calls_monthly', 'limit.ai_tokens_monthly')),
  reserved      bigint      NOT NULL CHECK (reserved > 0),
  settled       bigint      CHECK (settled IS NULL OR settled >= 0),
  status        text        NOT NULL DEFAULT 'reserved'
                            CHECK (status IN ('reserved', 'settled', 'released', 'expired')),
  -- Monat der Reservierung (gleiche Berechnung wie sync_usage_total_on_event).
  period_month  date        NOT NULL,
  expires_at    timestamptz NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  closed_at     timestamptz,
  close_reason  text        CHECK (close_reason IS NULL OR length(close_reason) <= 200),
  metadata      jsonb       NOT NULL DEFAULT '{}'::jsonb,
  -- Idempotenz: eine Reservierung je Mandant, Anfrage und Metrik.
  CONSTRAINT ai_quota_reservations_request_unique UNIQUE (tenant_id, request_id, metric),
  CONSTRAINT ai_quota_reservations_settled_state CHECK ((status = 'settled') = (settled IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS ai_quota_reservations_open_idx
  ON public.ai_quota_reservations (tenant_id, metric, period_month)
  WHERE status = 'reserved';
CREATE INDEX IF NOT EXISTS ai_quota_reservations_expiry_idx
  ON public.ai_quota_reservations (expires_at)
  WHERE status = 'reserved';

-- RLS: Mitglieder lesen die Zeilen IHRES Mandanten; geschrieben wird nur
-- über die SECURITY-DEFINER-Funktionen unten (service_role).
ALTER TABLE public.ai_quota_reservations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "ai_quota_reservations tenant-read" ON public.ai_quota_reservations;
CREATE POLICY "ai_quota_reservations tenant-read" ON public.ai_quota_reservations
  FOR SELECT USING (public.is_tenant_member(tenant_id));

REVOKE ALL ON TABLE public.ai_quota_reservations FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON TABLE public.ai_quota_reservations FROM authenticated;
GRANT SELECT ON TABLE public.ai_quota_reservations TO authenticated;
GRANT ALL ON TABLE public.ai_quota_reservations TO service_role;

COMMENT ON TABLE public.ai_quota_reservations IS
  'D2: Reservierungen der KI-Kontingente des ai-gateway (reserved → settled | released | expired). Schreiben nur über ai_quota_reserve/settle/release/sweep_expired (service_role). Keine Preise, keine Limits — Limits kommen aus tenant_entitlements() und usage_limits_config.';

-- ============================================================
-- 2. Reservieren (atomar je Mandant + Metrik, idempotent je request_id)
-- ============================================================
-- decision: 'allow' | 'existing' | 'deny'
--   existing: reason = Status der vorhandenen Reservierung
--   deny:     reason = 'plan' | 'global', dazu metric/current/open/limit
CREATE OR REPLACE FUNCTION public.ai_quota_reserve(
  p_tenant_id    uuid,
  p_request_id   text,
  p_calls        integer,
  p_tokens       integer,
  p_ttl_seconds  integer DEFAULT 900,
  p_metadata     jsonb   DEFAULT '{}'::jsonb
) RETURNS TABLE (
  decision       text,
  reason         text,
  metric         text,
  current_total  bigint,
  open_reserved  bigint,
  requested      bigint,
  limit_value    bigint,
  limit_source   text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_period   date     := date_trunc('month', now())::date;
  v_metrics  text[]   := ARRAY['limit.ai_calls_monthly', 'limit.ai_tokens_monthly'];
  v_amounts  bigint[];
  v_status   text;
  v_metric   text;
  v_amount   bigint;
  v_plan_n   integer;
  v_plan     integer;
  v_hard     integer;
  v_current  bigint;
  v_open     bigint;
  i          integer;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_tenant_id IS NULL OR p_request_id IS NULL
     OR length(p_request_id) NOT BETWEEN 1 AND 200
     OR p_calls IS NULL OR p_tokens IS NULL OR p_calls < 0 OR p_tokens < 0
     OR (p_calls = 0 AND p_tokens = 0)
     OR p_ttl_seconds IS NULL OR p_ttl_seconds NOT BETWEEN 1 AND 3600 THEN
    RAISE EXCEPTION 'ai_quota_reserve: invalid arguments' USING ERRCODE = '22023';
  END IF;
  v_amounts := ARRAY[p_calls::bigint, p_tokens::bigint];

  -- Sperren VOR jedem Lesen, feste Reihenfolge, bis zum Commit gehalten.
  FOREACH v_metric IN ARRAY v_metrics LOOP
    PERFORM pg_advisory_xact_lock(
      hashtextextended('ai_quota:' || p_tenant_id::text || ':' || v_metric, 0));
  END LOOP;

  -- Idempotenz: dieselbe Anfrage reserviert nie zweimal.
  SELECT r.status INTO v_status
    FROM public.ai_quota_reservations r
   WHERE r.tenant_id = p_tenant_id AND r.request_id = p_request_id
   ORDER BY r.created_at
   LIMIT 1;
  IF FOUND THEN
    RETURN QUERY SELECT 'existing'::text, v_status, NULL::text, NULL::bigint,
                        NULL::bigint, NULL::bigint, NULL::bigint, NULL::text;
    RETURN;
  END IF;

  FOR i IN 1 .. array_length(v_metrics, 1) LOOP
    v_metric := v_metrics[i];
    v_amount := v_amounts[i];
    CONTINUE WHEN v_amount = 0;

    -- Plan-Limit (D1 = A: fehlender Schlüssel → keine Planprüfung).
    SELECT count(*)::integer, min(e.value)
      INTO v_plan_n, v_plan
      FROM public.tenant_entitlements(p_tenant_id) e
     WHERE e.key = v_metric;
    IF v_plan_n > 1 THEN
      RAISE EXCEPTION 'ai_quota_reserve: duplicate plan limit for %', v_metric USING ERRCODE = '22023';
    END IF;
    IF v_plan_n = 1 AND (v_plan IS NULL OR v_plan < -1) THEN
      RAISE EXCEPTION 'ai_quota_reserve: invalid plan limit for %', v_metric USING ERRCODE = '22023';
    END IF;
    IF v_plan_n = 0 THEN
      v_plan := NULL;
    END IF;

    -- Globale hard_limit (orthogonal zum Plan).
    v_hard := NULL;
    SELECT c.hard_limit INTO v_hard
      FROM public.usage_limits_config c
     WHERE c.entitlement_key = v_metric;
    IF v_hard IS NOT NULL AND v_hard < 0 THEN
      RAISE EXCEPTION 'ai_quota_reserve: invalid global hard limit for %', v_metric USING ERRCODE = '22023';
    END IF;

    -- Gebuchter Stand + offene Reservierungen in EINEM Statement (ein Snapshot).
    SELECT
      coalesce((SELECT t.total::bigint FROM public.usage_totals t
                 WHERE t.tenant_id = p_tenant_id AND t.entitlement_key = v_metric
                   AND t.period_month = v_period), 0),
      coalesce((SELECT sum(r.reserved)::bigint FROM public.ai_quota_reservations r
                 WHERE r.tenant_id = p_tenant_id AND r.metric = v_metric
                   AND r.status = 'reserved' AND r.period_month = v_period
                   AND r.expires_at > now()), 0)
      INTO v_current, v_open;

    IF v_plan IS NOT NULL AND v_plan <> -1 AND v_current + v_open + v_amount > v_plan THEN
      RETURN QUERY SELECT 'deny'::text, 'plan'::text, v_metric, v_current, v_open,
                          v_amount, v_plan::bigint, 'plan'::text;
      RETURN;
    END IF;
    IF v_hard IS NOT NULL AND v_current + v_open + v_amount > v_hard THEN
      RETURN QUERY SELECT 'deny'::text, 'global'::text, v_metric, v_current, v_open,
                          v_amount, v_hard::bigint, 'global'::text;
      RETURN;
    END IF;
  END LOOP;

  -- Alles passt: beide Metriken gemeinsam reservieren (alles oder nichts).
  FOR i IN 1 .. array_length(v_metrics, 1) LOOP
    CONTINUE WHEN v_amounts[i] = 0;
    INSERT INTO public.ai_quota_reservations
      (tenant_id, request_id, metric, reserved, period_month, expires_at, metadata)
    VALUES
      (p_tenant_id, p_request_id, v_metrics[i], v_amounts[i], v_period,
       now() + make_interval(secs => p_ttl_seconds), coalesce(p_metadata, '{}'::jsonb));
  END LOOP;

  RETURN QUERY SELECT 'allow'::text, NULL::text, NULL::text, NULL::bigint,
                      NULL::bigint, NULL::bigint, NULL::bigint, NULL::text;
END;
$$;

-- ============================================================
-- 3. Abrechnen (tatsächlicher Verbrauch → usage_events)
-- ============================================================
-- decision: 'settled' | 'already_settled' | 'released' | 'not_found'
-- Nur 'settled' bucht. Wiederholung bucht nie doppelt.
CREATE OR REPLACE FUNCTION public.ai_quota_settle(
  p_tenant_id   uuid,
  p_request_id  text,
  p_calls       integer,
  p_tokens      integer,
  p_metadata    jsonb DEFAULT '{}'::jsonb
) RETURNS TABLE (
  decision       text,
  booked_calls   integer,
  booked_tokens  integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_total     integer;
  v_open      integer;
  v_settled   integer;
  v_meta      jsonb;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_tenant_id IS NULL OR p_request_id IS NULL
     OR length(p_request_id) NOT BETWEEN 1 AND 200
     OR p_calls IS NULL OR p_tokens IS NULL OR p_calls < 0 OR p_tokens < 0 THEN
    RAISE EXCEPTION 'ai_quota_settle: invalid arguments' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended('ai_quota:' || p_tenant_id::text || ':limit.ai_calls_monthly', 0));
  PERFORM pg_advisory_xact_lock(
    hashtextextended('ai_quota:' || p_tenant_id::text || ':limit.ai_tokens_monthly', 0));

  PERFORM 1 FROM public.ai_quota_reservations r
   WHERE r.tenant_id = p_tenant_id AND r.request_id = p_request_id
   FOR UPDATE;

  SELECT count(*)::integer,
         count(*) FILTER (WHERE r.status IN ('reserved', 'expired'))::integer,
         count(*) FILTER (WHERE r.status = 'settled')::integer
    INTO v_total, v_open, v_settled
    FROM public.ai_quota_reservations r
   WHERE r.tenant_id = p_tenant_id AND r.request_id = p_request_id;

  IF v_total = 0 THEN
    RETURN QUERY SELECT 'not_found'::text, 0, 0;
    RETURN;
  END IF;
  IF v_open = 0 THEN
    RETURN QUERY SELECT (CASE WHEN v_settled > 0 THEN 'already_settled' ELSE 'released' END)::text, 0, 0;
    RETURN;
  END IF;

  UPDATE public.ai_quota_reservations r
     SET status       = 'settled',
         settled      = CASE r.metric WHEN 'limit.ai_calls_monthly' THEN p_calls ELSE p_tokens END,
         closed_at    = now(),
         close_reason = 'settled'
   WHERE r.tenant_id = p_tenant_id AND r.request_id = p_request_id
     AND r.status IN ('reserved', 'expired');

  v_meta := coalesce(p_metadata, '{}'::jsonb)
            || jsonb_build_object('request_id', p_request_id, 'booking', 'ai_quota_settle');
  IF p_calls > 0 THEN
    INSERT INTO public.usage_events (tenant_id, entitlement_key, delta, metadata)
    VALUES (p_tenant_id, 'limit.ai_calls_monthly', p_calls, v_meta);
  END IF;
  IF p_tokens > 0 THEN
    INSERT INTO public.usage_events (tenant_id, entitlement_key, delta, metadata)
    VALUES (p_tenant_id, 'limit.ai_tokens_monthly', p_tokens, v_meta);
  END IF;

  RETURN QUERY SELECT 'settled'::text, p_calls, p_tokens;
END;
$$;

-- ============================================================
-- 4. Freigeben (Fehler/Abbruch, keine Buchung)
-- ============================================================
-- decision: 'released' | 'already_released' | 'already_settled' | 'not_found'
CREATE OR REPLACE FUNCTION public.ai_quota_release(
  p_tenant_id   uuid,
  p_request_id  text,
  p_reason      text DEFAULT NULL
) RETURNS TABLE (decision text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_n        integer;
  v_settled  integer;
  v_released integer;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_tenant_id IS NULL OR p_request_id IS NULL
     OR length(p_request_id) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'ai_quota_release: invalid arguments' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended('ai_quota:' || p_tenant_id::text || ':limit.ai_calls_monthly', 0));
  PERFORM pg_advisory_xact_lock(
    hashtextextended('ai_quota:' || p_tenant_id::text || ':limit.ai_tokens_monthly', 0));

  UPDATE public.ai_quota_reservations r
     SET status       = 'released',
         closed_at    = now(),
         close_reason = left(coalesce(nullif(p_reason, ''), 'released'), 200)
   WHERE r.tenant_id = p_tenant_id AND r.request_id = p_request_id
     AND r.status IN ('reserved', 'expired');
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n > 0 THEN
    RETURN QUERY SELECT 'released'::text;
    RETURN;
  END IF;

  SELECT count(*) FILTER (WHERE r.status = 'settled')::integer,
         count(*) FILTER (WHERE r.status = 'released')::integer
    INTO v_settled, v_released
    FROM public.ai_quota_reservations r
   WHERE r.tenant_id = p_tenant_id AND r.request_id = p_request_id;
  RETURN QUERY SELECT (CASE
    WHEN v_settled > 0 THEN 'already_settled'
    WHEN v_released > 0 THEN 'already_released'
    ELSE 'not_found' END)::text;
END;
$$;

-- ============================================================
-- 5. Bereinigung verwaister Reservierungen (keine Buchung)
-- ============================================================
-- Abgelaufene Reservierungen zählen in ai_quota_reserve bereits nicht mehr;
-- diese Funktion setzt nur den Status. Erlaubt: service_role und der
-- Datenbank-Owner (z. B. ein später freigegebener pg_cron-Job).
CREATE OR REPLACE FUNCTION public.ai_quota_sweep_expired(p_limit integer DEFAULT 1000)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_n integer;
BEGIN
  IF NOT (coalesce(auth.role(), '') = 'service_role' OR session_user = 'postgres') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100000 THEN
    RAISE EXCEPTION 'ai_quota_sweep_expired: invalid limit' USING ERRCODE = '22023';
  END IF;

  UPDATE public.ai_quota_reservations r
     SET status = 'expired', closed_at = now(), close_reason = 'expired'
   WHERE r.id IN (
     SELECT x.id FROM public.ai_quota_reservations x
      WHERE x.status = 'reserved' AND x.expires_at <= now()
      ORDER BY x.expires_at
      LIMIT p_limit
      FOR UPDATE SKIP LOCKED);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$$;

-- ============================================================
-- 6. Rechte: nur service_role (Edge Functions)
-- ============================================================
REVOKE ALL ON FUNCTION public.ai_quota_reserve(uuid, text, integer, integer, integer, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ai_quota_settle(uuid, text, integer, integer, jsonb)           FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ai_quota_release(uuid, text, text)                             FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ai_quota_sweep_expired(integer)                                FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_quota_reserve(uuid, text, integer, integer, integer, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.ai_quota_settle(uuid, text, integer, integer, jsonb)           TO service_role;
GRANT EXECUTE ON FUNCTION public.ai_quota_release(uuid, text, text)                             TO service_role;
GRANT EXECUTE ON FUNCTION public.ai_quota_sweep_expired(integer)                                TO service_role;

COMMENT ON FUNCTION public.ai_quota_reserve(uuid, text, integer, integer, integer, jsonb) IS
  'D2: atomare Reservierung der KI-Kontingente (Aufrufe, Tokens) je Mandant, idempotent je request_id. Regel wie _shared/quotaRule.ts (fehlender Plan-Schlüssel = keine Planprüfung, -1 unbegrenzt, 0 kein Kontingent). Nur service_role.';
COMMENT ON FUNCTION public.ai_quota_settle(uuid, text, integer, integer, jsonb) IS
  'D2: bucht den tatsächlichen Verbrauch einer Reservierung genau einmal in usage_events. Nur service_role.';
COMMENT ON FUNCTION public.ai_quota_release(uuid, text, text) IS
  'D2: gibt eine offene Reservierung ohne Buchung frei (Fehler/Abbruch). Nur service_role.';
COMMENT ON FUNCTION public.ai_quota_sweep_expired(integer) IS
  'D2: setzt abgelaufene offene Reservierungen auf expired (keine Buchung). Nicht eingeplant.';

COMMIT;
