-- S3 (docs/architecture/runtime-security-plan-2026-12.md) — KI-Kill-Switch,
-- global und mandantenweit, serverseitig durchgesetzt (fail-closed).
--
-- STATUS: VORBEREITET, NICHT AUSGEFÜHRT. Benötigt Owner-Einzel-Freigabe.
-- Reihenfolge beim Ausrollen: ZUERST diese Migration, DANACH der Edge-Code.
-- Edge-Code ohne Migration blockiert jeden KI-Aufruf (Funktion fehlt → deny).
--
-- Additiv und nicht destruktiv. Rollback:
--   DROP FUNCTION IF EXISTS public.ai_execution_allowed(UUID);
--   DROP TABLE IF EXISTS public.platform_ai_controls;
--   ALTER TABLE public.tenant_security_settings
--     DROP COLUMN IF EXISTS ai_execution_paused,
--     DROP COLUMN IF EXISTS ai_paused_reason,
--     DROP COLUMN IF EXISTS ai_paused_at;

-- 1) Mandantenweiter Schalter: vorhandene Tabelle erweitern, keine neue
--    Struktur. Schreiben über die bestehende Policy "tss admin-write".
ALTER TABLE public.tenant_security_settings
    ADD COLUMN IF NOT EXISTS ai_execution_paused BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS ai_paused_reason    TEXT,
    ADD COLUMN IF NOT EXISTS ai_paused_at        TIMESTAMPTZ;

COMMENT ON COLUMN public.tenant_security_settings.ai_execution_paused IS
    'S3 Kill-Switch: true stoppt alle KI-Ausführungen des Mandanten vor Budgetreservierung und Anbieteraufruf.';

-- 2) Globaler Schalter: genau eine Zeile, nur für service_role.
CREATE TABLE IF NOT EXISTS public.platform_ai_controls (
    id                  SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    ai_execution_paused BOOLEAN NOT NULL DEFAULT false,
    reason              TEXT,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_by          TEXT
);
INSERT INTO public.platform_ai_controls (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.platform_ai_controls ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.platform_ai_controls FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS "pac service-all" ON public.platform_ai_controls;
CREATE POLICY "pac service-all" ON public.platform_ai_controls
    FOR ALL TO service_role USING (true) WITH CHECK (true);

-- 3) Eine Prüffunktion für alle KI-Pfade. Fehlende Zeile = nicht pausiert;
--    fehlende globale Zeile = pausiert (fail-closed).
CREATE OR REPLACE FUNCTION public.ai_execution_allowed(p_tenant_id UUID)
RETURNS TABLE (allowed BOOLEAN, scope TEXT, reason TEXT)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_global public.platform_ai_controls%ROWTYPE;
    v_tenant public.tenant_security_settings%ROWTYPE;
BEGIN
    IF auth.role() <> 'service_role' THEN
        RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_global FROM public.platform_ai_controls WHERE id = 1;
    IF v_global.id IS NULL THEN
        RETURN QUERY SELECT false, 'global'::TEXT, 'platform_ai_controls missing'::TEXT;
        RETURN;
    END IF;
    IF v_global.ai_execution_paused THEN
        RETURN QUERY SELECT false, 'global'::TEXT, v_global.reason;
        RETURN;
    END IF;

    IF p_tenant_id IS NOT NULL THEN
        SELECT * INTO v_tenant FROM public.tenant_security_settings WHERE tenant_id = p_tenant_id;
        IF v_tenant.tenant_id IS NOT NULL AND v_tenant.ai_execution_paused THEN
            RETURN QUERY SELECT false, 'tenant'::TEXT, v_tenant.ai_paused_reason;
            RETURN;
        END IF;
    END IF;

    RETURN QUERY SELECT true, NULL::TEXT, NULL::TEXT;
END;
$$;
REVOKE ALL ON FUNCTION public.ai_execution_allowed(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_execution_allowed(UUID) TO service_role;
