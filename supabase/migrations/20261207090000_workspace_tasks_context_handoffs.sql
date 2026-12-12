-- Arbeitsbereich: Aufgaben-Tabs (workspace_tasks) und Kontextübergabe
-- zwischen Programmen (context_handoffs) für den SYNC Agent v1.
--
-- STATUS: vorbereitet, NICHT ausgeführt. Migration braucht Owner-Einzel-
-- Freigabe (AGENTS.md). Merge auf main = automatisches `db push` (deploy.yml).
--
-- Zielbild: docs „Sync & AI – Kundenversprechen, Arbeitsbereich und SYNC
-- Agent“ (06.12.2026), Abschnitte Arbeitsbereich und Kontextübergabe.
--
-- Regeln, die hier in der Datenbank durchgesetzt werden:
--   1. Ein Task gehört einem Nutzer in einem Mandanten. Lesen nur der eigene
--      Task im eigenen Mandanten; Anlegen/Ändern nur mit Schreibrolle
--      (is_tenant_writer). Mandant und Ersteller sind nach dem Anlegen fest.
--   2. Eine Übergabe entsteht NUR über create_context_handoff():
--        - angemeldeter Aufrufer, Eigentümer des Quell-Tasks,
--        - ausdrückliche Bestätigung (p_confirmed = true),
--        - nur freigegebene Felder für das Paar Quelle → Ziel,
--        - Zielprogramm für den Mandanten freigeschaltet (Entitlement),
--        - Werte nur Text (≤ 2000 Zeichen) oder Textlisten (≤ 50 × 2000).
--      Fehlt etwas oder ist es unklar → Abbruch (fail-closed).
--   3. context_handoffs ist append-only und speichert nur Feldnamen und
--      einen SHA-256 der Werte (Herkunftsnachweis), keine Rohwerte.
--   4. Übergebene Werte sind Daten, keine Anweisungen: der Ziel-Task markiert
--      sie unter `_handoff` als `untrusted`.
--
-- Abhängigkeiten: public.tenants, public.memberships, public.is_tenant_member,
-- public.is_tenant_writer, public.tenant_entitlements_resolve,
-- extensions.digest (pgcrypto).
--
-- Rollback (nur ohne Daten, mit Freigabe):
--   DROP FUNCTION IF EXISTS public.create_context_handoff(uuid, text, text[], boolean);
--   DROP FUNCTION IF EXISTS public.workspace_handoff_allowed_fields(text, text);
--   DROP FUNCTION IF EXISTS public.workspace_product_entitlement_key(text);
--   DROP TABLE IF EXISTS public.context_handoffs;
--   DROP TABLE IF EXISTS public.workspace_tasks;

BEGIN;

-- ─── 1. Programme und ihre Freischaltung ────────────────────────────────

-- Programm → Entitlement-Schlüssel, der das Programm freischaltet.
-- NULL = noch nicht buchbar → Übergabe dorthin wird abgelehnt.
CREATE OR REPLACE FUNCTION public.workspace_product_entitlement_key(p_product text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE p_product
    WHEN 'pages'        THEN 'siteos.builder'
    WHEN 'app_builder'  THEN 'siteos.builder'
    WHEN 'voice'        THEN 'bots.voice'
    WHEN 'creatorseal'  THEN 'provenance.basic'
    WHEN 'compliance'   THEN 'compliance.export'
    WHEN 'agent_os_api' THEN 'api.access'
    ELSE NULL  -- ads, insights, workflow: noch ohne Entitlement-Schlüssel
  END;
$$;

-- Freigegebene Felder je Paar Quelle → Ziel (v1). Alles andere: leer.
CREATE OR REPLACE FUNCTION public.workspace_handoff_allowed_fields(p_source text, p_target text)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE p_source || '>' || p_target
    WHEN 'pages>voice'       THEN ARRAY['company_name','services','opening_hours','contact_phone','address','tone']
    WHEN 'pages>app_builder' THEN ARRAY['company_name','services','tone','brand_colors']
    WHEN 'voice>pages'       THEN ARRAY['company_name','services','opening_hours','contact_phone','address']
    WHEN 'app_builder>pages' THEN ARRAY['company_name','services','tone','brand_colors']
    ELSE ARRAY[]::text[]
  END;
$$;

-- ─── 2. Aufgaben-Tabs ───────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.workspace_tasks (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  product         text NOT NULL CHECK (product IN (
                    'pages','app_builder','voice','ads','insights',
                    'creatorseal','compliance','workflow','agent_os_api')),
  title           text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  context         jsonb NOT NULL DEFAULT '{}'::jsonb
                    CHECK (jsonb_typeof(context) = 'object' AND pg_column_size(context) <= 32768),
  created_by      uuid NOT NULL DEFAULT auth.uid(),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  last_opened_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS workspace_tasks_owner_open_idx
  ON public.workspace_tasks (tenant_id, created_by, status, last_opened_at DESC);

-- Mandant und Ersteller sind nach dem Anlegen unveränderlich.
CREATE OR REPLACE FUNCTION public.workspace_tasks_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'workspace_tasks: tenant_id, created_by und created_at sind unveränderlich'
      USING ERRCODE = '42501';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS workspace_tasks_guard ON public.workspace_tasks;
CREATE TRIGGER workspace_tasks_guard
  BEFORE UPDATE ON public.workspace_tasks
  FOR EACH ROW EXECUTE FUNCTION public.workspace_tasks_guard();

ALTER TABLE public.workspace_tasks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS workspace_tasks_owner_read ON public.workspace_tasks;
CREATE POLICY workspace_tasks_owner_read ON public.workspace_tasks
  FOR SELECT TO authenticated
  USING (created_by = auth.uid() AND public.is_tenant_member(tenant_id));

DROP POLICY IF EXISTS workspace_tasks_owner_insert ON public.workspace_tasks;
CREATE POLICY workspace_tasks_owner_insert ON public.workspace_tasks
  FOR INSERT TO authenticated
  WITH CHECK (created_by = auth.uid() AND public.is_tenant_writer(tenant_id));

DROP POLICY IF EXISTS workspace_tasks_owner_update ON public.workspace_tasks;
CREATE POLICY workspace_tasks_owner_update ON public.workspace_tasks
  FOR UPDATE TO authenticated
  USING (created_by = auth.uid() AND public.is_tenant_writer(tenant_id))
  WITH CHECK (created_by = auth.uid() AND public.is_tenant_writer(tenant_id));

-- Kein DELETE für Nutzer: Tabs werden geschlossen (status = 'closed').
REVOKE ALL ON public.workspace_tasks FROM anon;
REVOKE DELETE, TRUNCATE ON public.workspace_tasks FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.workspace_tasks TO authenticated;
GRANT ALL ON public.workspace_tasks TO service_role;

-- ─── 3. Übergaben (append-only, Herkunftsnachweis) ──────────────────────

CREATE TABLE IF NOT EXISTS public.context_handoffs (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  source_task_id  uuid NOT NULL REFERENCES public.workspace_tasks(id) ON DELETE CASCADE,
  target_task_id  uuid NOT NULL REFERENCES public.workspace_tasks(id) ON DELETE CASCADE,
  source_product  text NOT NULL,
  target_product  text NOT NULL,
  fields          text[] NOT NULL CHECK (cardinality(fields) BETWEEN 1 AND 20),
  values_sha256   text NOT NULL CHECK (values_sha256 ~ '^[0-9a-f]{64}$'),
  confirmed_by    uuid NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS context_handoffs_tenant_idx
  ON public.context_handoffs (tenant_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.context_handoffs_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'context_handoffs ist append-only' USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS context_handoffs_append_only ON public.context_handoffs;
CREATE TRIGGER context_handoffs_append_only
  BEFORE UPDATE OR DELETE ON public.context_handoffs
  FOR EACH ROW EXECUTE FUNCTION public.context_handoffs_append_only();

ALTER TABLE public.context_handoffs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS context_handoffs_tenant_read ON public.context_handoffs;
CREATE POLICY context_handoffs_tenant_read ON public.context_handoffs
  FOR SELECT TO authenticated
  USING (public.is_tenant_member(tenant_id));

-- Schreiben nur über create_context_handoff() (SECURITY DEFINER).
REVOKE ALL ON public.context_handoffs FROM anon, authenticated;
GRANT SELECT ON public.context_handoffs TO authenticated;
GRANT ALL ON public.context_handoffs TO service_role;

-- ─── 4. Übergabe anlegen ────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.create_context_handoff(
  p_source_task_id uuid,
  p_target_product text,
  p_fields         text[],
  p_confirmed      boolean
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_uid       uuid := auth.uid();
  v_src       public.workspace_tasks%ROWTYPE;
  v_allowed   text[];
  v_key       text;
  v_ent       integer;
  v_field     text;
  v_value     jsonb;
  v_payload   jsonb := '{}'::jsonb;
  v_target_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'HANDOFF_UNAUTHENTICATED' USING ERRCODE = '42501';
  END IF;
  IF p_confirmed IS NOT TRUE THEN
    RAISE EXCEPTION 'HANDOFF_NOT_CONFIRMED' USING ERRCODE = '22023';
  END IF;
  IF p_fields IS NULL OR cardinality(p_fields) = 0 OR cardinality(p_fields) > 20 THEN
    RAISE EXCEPTION 'HANDOFF_FIELDS_INVALID' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_src FROM public.workspace_tasks WHERE id = p_source_task_id;
  -- Fremde und unbekannte Tasks liefern dieselbe Meldung.
  IF NOT FOUND
     OR v_src.created_by <> v_uid
     OR NOT public.is_tenant_writer(v_src.tenant_id) THEN
    RAISE EXCEPTION 'HANDOFF_SOURCE_NOT_FOUND' USING ERRCODE = '42501';
  END IF;

  v_allowed := public.workspace_handoff_allowed_fields(v_src.product, p_target_product);
  IF NOT (p_fields <@ v_allowed) OR cardinality(v_allowed) = 0 THEN
    RAISE EXCEPTION 'HANDOFF_FIELD_NOT_ALLOWED' USING ERRCODE = '42501';
  END IF;

  v_key := public.workspace_product_entitlement_key(p_target_product);
  IF v_key IS NULL THEN
    RAISE EXCEPTION 'HANDOFF_TARGET_NOT_AVAILABLE' USING ERRCODE = '42501';
  END IF;
  SELECT r.value INTO v_ent
    FROM public.tenant_entitlements_resolve(v_src.tenant_id) r
   WHERE r.key = v_key;
  IF v_ent IS NULL OR NOT (v_ent = -1 OR v_ent > 0) THEN
    RAISE EXCEPTION 'HANDOFF_TARGET_NOT_ENTITLED' USING ERRCODE = '42501';
  END IF;

  FOREACH v_field IN ARRAY (SELECT array_agg(DISTINCT f ORDER BY f) FROM unnest(p_fields) f) LOOP
    v_value := v_src.context -> v_field;
    IF v_value IS NULL OR jsonb_typeof(v_value) = 'null' THEN
      RAISE EXCEPTION 'HANDOFF_FIELD_EMPTY' USING ERRCODE = '22023';
    END IF;
    IF jsonb_typeof(v_value) = 'string' THEN
      IF char_length(v_value #>> '{}') > 2000 THEN
        RAISE EXCEPTION 'HANDOFF_VALUE_TOO_LONG' USING ERRCODE = '22023';
      END IF;
    ELSIF jsonb_typeof(v_value) = 'array' THEN
      IF jsonb_array_length(v_value) > 50
         OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_value) e
                     WHERE jsonb_typeof(e) <> 'string' OR char_length(e #>> '{}') > 2000) THEN
        RAISE EXCEPTION 'HANDOFF_VALUE_INVALID' USING ERRCODE = '22023';
      END IF;
    ELSE
      RAISE EXCEPTION 'HANDOFF_VALUE_INVALID' USING ERRCODE = '22023';
    END IF;
    v_payload := v_payload || jsonb_build_object(v_field, v_value);
  END LOOP;

  INSERT INTO public.workspace_tasks (tenant_id, product, title, context, created_by)
  VALUES (
    v_src.tenant_id,
    p_target_product,
    left('Übernommen aus ' || v_src.title, 120),
    v_payload || jsonb_build_object('_handoff', jsonb_build_object(
      'source_task_id', v_src.id,
      'source_product', v_src.product,
      'untrusted', true
    )),
    v_uid
  )
  RETURNING id INTO v_target_id;

  INSERT INTO public.context_handoffs (
    tenant_id, source_task_id, target_task_id, source_product, target_product,
    fields, values_sha256, confirmed_by
  ) VALUES (
    v_src.tenant_id, v_src.id, v_target_id, v_src.product, p_target_product,
    (SELECT array_agg(DISTINCT f ORDER BY f) FROM unnest(p_fields) f),
    encode(extensions.digest(convert_to(v_payload::text, 'UTF8'), 'sha256'), 'hex'),
    v_uid
  );

  RETURN v_target_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_context_handoff(uuid, text, text[], boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_context_handoff(uuid, text, text[], boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.workspace_handoff_allowed_fields(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.workspace_handoff_allowed_fields(text, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.workspace_product_entitlement_key(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.workspace_product_entitlement_key(text) TO authenticated, service_role;

COMMIT;
