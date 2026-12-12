-- SYNC Agent: serverseitige Bindung der Freigabe (AP-WS2, Folgeschritt).
--
-- STATUS: vorbereitet, NICHT ausgeführt. Migration braucht Owner-Einzel-
-- Freigabe (AGENTS.md). Merge auf main = automatisches `db push` (deploy.yml).
--
-- Bisher (PR #2593) prüft nur der Browser, dass eine Aktion freigegeben ist
-- und der Inhalt seit der Freigabe gleich blieb; beim Speichern setzt allein
-- RLS den Mandanten durch. Diese Migration verlegt die Bindung in die
-- Datenbank:
--
--   1. approve_sync_action() legt eine Freigabe an. Mandant, Aufrufer und
--      Rolle kommen aus der Sitzung (auth.uid(), is_tenant_writer), nicht
--      aus einer Angabe des Clients. Der Server bildet den Hash über Aktion,
--      Ziel und Inhalt selbst und merkt sich den Hash des aktuellen
--      Zielzustands. Gültig 10 Minuten, höchstens 30 je Mandant und Stunde.
--   2. execute_sync_action() führt genau einmal aus: nur der Freigebende,
--      nur Status APPROVED, nicht abgelaufen, Inhalt mit identischem Hash,
--      Ziel seit der Freigabe unverändert, Mandant nicht pausiert. Jede
--      Abweichung → keine Änderung (fail-closed), Freigabe verbraucht.
--   3. revoke_sync_action() widerruft eine offene Freigabe.
--   4. set_sync_agent_paused() ist der Kill Switch je Mandant (nur owner/
--      admin). Pausiert = keine neue Freigabe, keine Ausführung.
--   5. Nachweise nur als Hashes (Inhalt, Zustand davor, Zustand danach);
--      kein Klartext der Begrüßung in sync_action_approvals.
--
-- Bekannte Grenze: Freigabe und Ausführung laufen in derselben Sitzung des
-- Nutzers. Die Datenbank verhindert Wiederholung, geänderte Inhalte,
-- veraltete Ziele, fremde Mandanten und Ausführen trotz Pause — sie kann
-- aber nicht unterscheiden, ob „Freigeben“ von einem Menschen geklickt wurde.
--
-- Erste und einzige Aktion: 'bot.update_greeting' (public.bots.greeting).
--
-- Abhängigkeiten: public.tenants, public.bots, public.is_tenant_member,
-- public.is_tenant_writer, public.is_tenant_owner_or_admin,
-- extensions.digest (pgcrypto), auth.uid().
--
-- Rollback (nur ohne Daten, mit Freigabe):
--   DROP FUNCTION IF EXISTS public.set_sync_agent_paused(uuid, boolean);
--   DROP FUNCTION IF EXISTS public.revoke_sync_action(uuid);
--   DROP FUNCTION IF EXISTS public.execute_sync_action(uuid, jsonb);
--   DROP FUNCTION IF EXISTS public.approve_sync_action(uuid, text, text, uuid, jsonb, text[]);
--   DROP FUNCTION IF EXISTS public.sync_action_payload_hash(text, uuid, text);
--   DROP FUNCTION IF EXISTS public.sync_action_state_hash(text);
--   DROP TABLE IF EXISTS public.sync_action_approvals;
--   DROP TABLE IF EXISTS public.sync_agent_controls;

BEGIN;

-- ─── 1. Kill Switch je Mandant ──────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.sync_agent_controls (
  tenant_id   uuid PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  paused      boolean NOT NULL DEFAULT false,
  updated_by  uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.sync_agent_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sync_agent_controls FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.sync_agent_controls FROM anon, authenticated;
GRANT SELECT ON public.sync_agent_controls TO authenticated;

DROP POLICY IF EXISTS sync_agent_controls_select_member ON public.sync_agent_controls;
CREATE POLICY sync_agent_controls_select_member ON public.sync_agent_controls
  FOR SELECT TO authenticated USING (public.is_tenant_member(tenant_id));

-- ─── 2. Freigaben ───────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.sync_action_approvals (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  frame_id            text NOT NULL CHECK (char_length(frame_id) BETWEEN 1 AND 128),
  action              text NOT NULL CHECK (action IN ('bot.update_greeting')),
  target_kind         text NOT NULL CHECK (target_kind IN ('bot')),
  target_id           uuid NOT NULL,
  data_classes        text[] NOT NULL DEFAULT '{}'
                      CHECK (cardinality(data_classes) <= 20),
  payload_hash        text NOT NULL CHECK (payload_hash ~ '^[0-9a-f]{64}$'),
  target_before_hash  text NOT NULL CHECK (target_before_hash ~ '^[0-9a-f]{64}$'),
  status              text NOT NULL DEFAULT 'APPROVED'
                      CHECK (status IN ('APPROVED','EXECUTED','REVOKED','FAILED')),
  approved_by         uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  approved_at         timestamptz NOT NULL DEFAULT now(),
  expires_at          timestamptz NOT NULL,
  closed_at           timestamptz,
  result_hash         text CHECK (result_hash IS NULL OR result_hash ~ '^[0-9a-f]{64}$'),
  failure_code        text CHECK (failure_code IS NULL OR char_length(failure_code) <= 64),
  CHECK (expires_at > approved_at),
  CHECK ((status = 'APPROVED') = (closed_at IS NULL)),
  CHECK ((status = 'EXECUTED') = (result_hash IS NOT NULL)),
  CHECK ((status = 'FAILED') = (failure_code IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS sync_action_approvals_tenant_time_idx
  ON public.sync_action_approvals (tenant_id, approved_at DESC);

ALTER TABLE public.sync_action_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sync_action_approvals FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.sync_action_approvals FROM anon, authenticated;
GRANT SELECT ON public.sync_action_approvals TO authenticated;

DROP POLICY IF EXISTS sync_action_approvals_select_member ON public.sync_action_approvals;
CREATE POLICY sync_action_approvals_select_member ON public.sync_action_approvals
  FOR SELECT TO authenticated USING (public.is_tenant_member(tenant_id));

-- ─── 3. Hashes ──────────────────────────────────────────────────────────
-- Inhalt: sha256(utf8("sync-action/v1\n" || action || "\n" || target_id || "\n" || greeting))
-- Zustand: sha256(utf8("sync-state/v1\n" || coalesce(greeting, "\u0000null")))
-- Dieselbe Formel steht in src/features/sync-agent/syncActionServer.ts.

CREATE OR REPLACE FUNCTION public.sync_action_payload_hash(p_action text, p_target_id uuid, p_greeting text)
RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public, extensions AS $$
  SELECT encode(extensions.digest(
    convert_to('sync-action/v1' || chr(10) || p_action || chr(10) || p_target_id::text || chr(10) || p_greeting, 'UTF8'),
    'sha256'), 'hex');
$$;

CREATE OR REPLACE FUNCTION public.sync_action_state_hash(p_value text)
RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public, extensions AS $$
  SELECT encode(extensions.digest(
    convert_to('sync-state/v1' || chr(10) || coalesce(p_value, '<null>'), 'UTF8'),
    'sha256'), 'hex');
$$;

REVOKE ALL ON FUNCTION public.sync_action_payload_hash(text, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sync_action_state_hash(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_action_payload_hash(text, uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.sync_action_state_hash(text) TO authenticated, service_role;

-- Inhalt der Aktion prüfen und die Begrüßung herauslösen. Unbekannte Schlüssel,
-- Nicht-Text, Steuerzeichen oder mehr als 600 Zeichen → Abbruch.
CREATE OR REPLACE FUNCTION public.sync_action_greeting_from_payload(p_payload jsonb)
RETURNS text
LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE v text;
BEGIN
  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object'
     OR (SELECT count(*) FROM jsonb_object_keys(p_payload)) <> 1
     OR jsonb_typeof(p_payload -> 'greeting') IS DISTINCT FROM 'string' THEN
    RAISE EXCEPTION 'sync_action_payload_invalid' USING ERRCODE = '22023';
  END IF;
  v := p_payload ->> 'greeting';
  IF char_length(btrim(v)) = 0 OR char_length(v) > 600 OR v ~ '[\x01-\x1f\x7f]' THEN
    RAISE EXCEPTION 'sync_action_payload_invalid' USING ERRCODE = '22023';
  END IF;
  RETURN v;
END $$;

REVOKE ALL ON FUNCTION public.sync_action_greeting_from_payload(jsonb) FROM PUBLIC, anon, authenticated;

-- Pausiert? Fehlt die Zeile, ist der Mandant nicht pausiert.
CREATE OR REPLACE FUNCTION public.sync_agent_is_paused(p_tenant_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT paused FROM public.sync_agent_controls WHERE tenant_id = p_tenant_id), false);
$$;

REVOKE ALL ON FUNCTION public.sync_agent_is_paused(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_agent_is_paused(uuid) TO authenticated;

-- ─── 4. Freigeben ───────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.approve_sync_action(
  p_tenant_id     uuid,
  p_frame_id      text,
  p_action        text,
  p_target_id     uuid,
  p_payload       jsonb,
  p_data_classes  text[] DEFAULT '{}'
) RETURNS TABLE (approval_id uuid, payload_hash text, target_before_hash text, expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid       uuid := auth.uid();
  v_greeting  text;
  v_before    text;
  v_hash      text;
  v_state     text;
  v_id        uuid;
  v_exp       timestamptz := now() + interval '10 minutes';
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'sync_unauthenticated' USING ERRCODE = '42501';
  END IF;
  -- Kein Schreibrecht und fremder Mandant sind bewusst nicht unterscheidbar.
  IF p_tenant_id IS NULL OR NOT public.is_tenant_writer(p_tenant_id) THEN
    RAISE EXCEPTION 'sync_forbidden' USING ERRCODE = '42501';
  END IF;
  IF public.sync_agent_is_paused(p_tenant_id) THEN
    RAISE EXCEPTION 'sync_agent_paused' USING ERRCODE = 'P0001';
  END IF;
  IF p_action IS DISTINCT FROM 'bot.update_greeting' THEN
    RAISE EXCEPTION 'sync_action_not_allowed' USING ERRCODE = '42501';
  END IF;
  IF p_frame_id IS NULL OR char_length(p_frame_id) NOT BETWEEN 1 AND 128 THEN
    RAISE EXCEPTION 'sync_frame_invalid' USING ERRCODE = '22023';
  END IF;
  IF p_data_classes IS NOT NULL AND (cardinality(p_data_classes) > 20
     OR EXISTS (SELECT 1 FROM unnest(p_data_classes) d WHERE d IS NULL OR char_length(d) NOT BETWEEN 1 AND 80)) THEN
    RAISE EXCEPTION 'sync_data_classes_invalid' USING ERRCODE = '22023';
  END IF;

  v_greeting := public.sync_action_greeting_from_payload(p_payload);

  SELECT b.greeting INTO v_before
    FROM public.bots b
   WHERE b.id = p_target_id AND b.tenant_id = p_tenant_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'sync_target_not_found' USING ERRCODE = 'P0002';
  END IF;

  IF (SELECT count(*) FROM public.sync_action_approvals a
       WHERE a.tenant_id = p_tenant_id AND a.approved_at > now() - interval '1 hour') >= 30 THEN
    RAISE EXCEPTION 'sync_rate_limited' USING ERRCODE = 'P0001';
  END IF;

  v_hash  := public.sync_action_payload_hash(p_action, p_target_id, v_greeting);
  v_state := public.sync_action_state_hash(v_before);

  INSERT INTO public.sync_action_approvals
    (tenant_id, frame_id, action, target_kind, target_id, data_classes,
     payload_hash, target_before_hash, approved_by, expires_at)
  VALUES
    (p_tenant_id, p_frame_id, p_action, 'bot', p_target_id, COALESCE(p_data_classes, '{}'),
     v_hash, v_state, v_uid, v_exp)
  RETURNING id INTO v_id;

  RETURN QUERY SELECT v_id, v_hash, v_state, v_exp;
END $$;

REVOKE ALL ON FUNCTION public.approve_sync_action(uuid, text, text, uuid, jsonb, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_sync_action(uuid, text, text, uuid, jsonb, text[]) TO authenticated;

-- ─── 5. Ausführen (genau einmal) ────────────────────────────────────────
-- Ergebnis: 'EXECUTED' oder ein Fehlercode. Bei jedem Fehlercode ist nichts
-- gespeichert und die Freigabe verbraucht (FAILED). Unbekannte/fremde
-- Freigaben und solche eines anderen Nutzers lösen eine Ausnahme aus.

CREATE OR REPLACE FUNCTION public.execute_sync_action(p_approval_id uuid, p_payload jsonb)
RETURNS TABLE (status text, result_hash text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid      uuid := auth.uid();
  v_appr     public.sync_action_approvals%ROWTYPE;
  v_greeting text;
  v_current  text;
  v_code     text;
  v_result   text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'sync_unauthenticated' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_appr FROM public.sync_action_approvals WHERE id = p_approval_id FOR UPDATE;
  IF NOT FOUND OR v_appr.approved_by <> v_uid THEN
    RAISE EXCEPTION 'sync_approval_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_appr.status <> 'APPROVED' THEN
    RAISE EXCEPTION 'sync_approval_not_open' USING ERRCODE = 'P0001';
  END IF;

  -- Ab hier: jede Abweichung verbraucht die Freigabe.
  BEGIN
    v_greeting := public.sync_action_greeting_from_payload(p_payload);
  EXCEPTION WHEN invalid_parameter_value THEN
    v_greeting := NULL;
  END;

  IF v_appr.expires_at <= now() THEN
    v_code := 'EXPIRED';
  ELSIF NOT public.is_tenant_writer(v_appr.tenant_id) THEN
    v_code := 'FORBIDDEN';
  ELSIF public.sync_agent_is_paused(v_appr.tenant_id) THEN
    v_code := 'PAUSED';
  ELSIF v_greeting IS NULL
     OR public.sync_action_payload_hash(v_appr.action, v_appr.target_id, v_greeting) <> v_appr.payload_hash THEN
    v_code := 'PAYLOAD_MISMATCH';
  ELSE
    SELECT b.greeting INTO v_current
      FROM public.bots b
     WHERE b.id = v_appr.target_id AND b.tenant_id = v_appr.tenant_id
     FOR UPDATE;
    IF NOT FOUND THEN
      v_code := 'TARGET_NOT_FOUND';
    ELSIF public.sync_action_state_hash(v_current) <> v_appr.target_before_hash THEN
      v_code := 'TARGET_CHANGED';
    END IF;
  END IF;

  IF v_code IS NOT NULL THEN
    UPDATE public.sync_action_approvals
       SET status = 'FAILED', failure_code = v_code, closed_at = now()
     WHERE id = v_appr.id;
    RETURN QUERY SELECT v_code, NULL::text;
    RETURN;
  END IF;

  UPDATE public.bots
     SET greeting = v_greeting
   WHERE id = v_appr.target_id AND tenant_id = v_appr.tenant_id;

  v_result := public.sync_action_state_hash(v_greeting);
  UPDATE public.sync_action_approvals
     SET status = 'EXECUTED', result_hash = v_result, closed_at = now()
   WHERE id = v_appr.id;

  RETURN QUERY SELECT 'EXECUTED'::text, v_result;
END $$;

REVOKE ALL ON FUNCTION public.execute_sync_action(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.execute_sync_action(uuid, jsonb) TO authenticated;

-- ─── 6. Widerrufen ──────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.revoke_sync_action(p_approval_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'sync_unauthenticated' USING ERRCODE = '42501';
  END IF;
  UPDATE public.sync_action_approvals a
     SET status = 'REVOKED', closed_at = now()
   WHERE a.id = p_approval_id
     AND a.status = 'APPROVED'
     AND (a.approved_by = auth.uid() OR public.is_tenant_owner_or_admin(a.tenant_id))
  RETURNING a.id INTO v_id;
  RETURN v_id IS NOT NULL;
END $$;

REVOKE ALL ON FUNCTION public.revoke_sync_action(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_sync_action(uuid) TO authenticated;

-- ─── 7. Kill Switch setzen (owner/admin) ────────────────────────────────
-- Pausieren widerruft zusätzlich alle offenen Freigaben des Mandanten.

CREATE OR REPLACE FUNCTION public.set_sync_agent_paused(p_tenant_id uuid, p_paused boolean)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'sync_unauthenticated' USING ERRCODE = '42501';
  END IF;
  IF p_tenant_id IS NULL OR p_paused IS NULL OR NOT public.is_tenant_owner_or_admin(p_tenant_id) THEN
    RAISE EXCEPTION 'sync_forbidden' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.sync_agent_controls (tenant_id, paused, updated_by, updated_at)
  VALUES (p_tenant_id, p_paused, auth.uid(), now())
  ON CONFLICT (tenant_id) DO UPDATE
    SET paused = EXCLUDED.paused, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at;
  IF p_paused THEN
    UPDATE public.sync_action_approvals
       SET status = 'REVOKED', closed_at = now()
     WHERE tenant_id = p_tenant_id AND status = 'APPROVED';
  END IF;
  RETURN p_paused;
END $$;

REVOKE ALL ON FUNCTION public.set_sync_agent_paused(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_sync_agent_paused(uuid, boolean) TO authenticated;

COMMENT ON TABLE public.sync_action_approvals IS
  'Freigaben des SYNC Agent im Arbeitsbereich. An Inhalt (payload_hash) und Zielzustand (target_before_hash) gebunden, 10 Minuten gültig, einmal ausführbar. Nur Hashes, kein Klartext. Schreiben nur über approve/execute/revoke_sync_action.';
COMMENT ON TABLE public.sync_agent_controls IS
  'Kill Switch des SYNC Agent je Mandant. Pausiert = keine neue Freigabe, keine Ausführung; offene Freigaben werden widerrufen.';

COMMIT;
