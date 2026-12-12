-- S2 — Approval-Gates ohne Selbstfreigabe (additiv)
--
-- Status: VORBEREITET, NICHT AUSGEFUEHRT. Anwendung nur mit Owner-Einzel-
-- Freigabe (AGENTS.md → Freigaben: Migration). Kein `supabase db push` durch
-- Agenten.
--
-- Bezug: docs/architecture/runtime-security-plan-2026-12.md, Stufe S2
-- (Draft-PR #2570).
--
-- Befund (origin/main @ 0f1caa87)
--   20260516300000_runtime_core.sql und erneut
--   20260822000000_reconcile_missing_frontend_tables.sql legen die Policy
--   `runtime_approval_gates_tenant_update` an: FOR UPDATE fuer jedes
--   Mandantenmitglied (`is_tenant_member`), ohne WITH CHECK. Damit kann jedes
--   Mitglied – auch der Antragsteller selbst und auch `viewer_auditor` – ein
--   Gate per direktem UPDATE auf `granted` setzen und `decided_by` frei
--   waehlen. Zusaetzlich erlaubt die INSERT-Policy, ein Gate gleich mit
--   `status = 'granted'` anzulegen.
--
-- Was diese Migration tut
--   1. Spalte `requested_by` (Antragsteller) additiv ergaenzen. Ein BEFORE-
--      INSERT-Trigger setzt sie aus `auth.uid()`; ein Wert aus dem Request-
--      Body wird bei angemeldeten Aufrufern ueberschrieben. Nur im
--      Serverkontext ohne `auth.uid()` (service_role) bleibt ein gesetzter
--      Wert stehen. Derselbe Trigger erzwingt `status = 'pending'` ohne
--      Entscheidungsfelder beim Anlegen.
--   2. Append-only-Prueftabelle `runtime_approval_gate_decisions` fuer jede
--      Entscheidung (Herkunftsnachweis: wer, welche Rolle, wann, Begruendung).
--      Bewusst NICHT `runtime_events`: dort existieren zwei konkurrierende
--      Definitionen (runtime_core vs. partitioniertes Backbone), die Klaerung
--      ist Stufe S7 des Plans. Die Bruecke zu `runtime_events` folgt dort.
--   3. `public.decide_approval_gate(gate_id, decision, reason)` als einziger
--      Entscheidungsweg fuer angemeldete Nutzer. SECURITY DEFINER, search_path
--      fest. Prueft: angemeldet; Gate existiert und gehoert zu einer Execution
--      eines Mandanten, in dem der Aufrufer Mitglied ist (fremd und unbekannt
--      sind nicht unterscheidbar); Rolle `owner`, `admin` oder `dpo`
--      (Freigaberollen wie in `siteos_assert_human_approval`, ADR 0005 –
--      `editor` und `viewer_auditor` geben nicht frei); Aufrufer ist nicht der
--      Antragsteller; Uebergang atomar per
--      `UPDATE ... WHERE status = 'pending' RETURNING`.
--   4. UPDATE-Policy fuer Mitglieder entfernen und UPDATE-Recht fuer
--      `anon`/`authenticated` entziehen. Lesen und Anlegen bleiben wie bisher.
--
-- Restrisiko (bewusst, im PR dokumentiert)
--   * Gates mit `requested_by IS NULL` (Altbestand vor dieser Migration oder
--     serverseitig ohne Antragsteller angelegt) sind von jeder Freigaberolle
--     entscheidbar. Eine Selbstfreigabe ist dort nicht pruefbar.
--   * `runtime_executions` bleibt fuer Mitglieder per UPDATE aenderbar
--     (Status-Umgehung des Gates). Eigene Folgestufe, nicht Teil von S2.
--
-- Rueckfall: supabase/rollback/20261206130000_runtime_approval_gates_no_self_approval.sql
--   (stellt die alte UPDATE-Policy wieder her und entfernt Funktion/Trigger;
--   Spalte und Prueftabelle bleiben stehen, damit kein Nachweis verloren geht).
--
-- Idempotent: ADD COLUMN IF NOT EXISTS, CREATE TABLE IF NOT EXISTS,
-- CREATE OR REPLACE, DROP ... IF EXISTS. Keine Daten werden geloescht.

BEGIN;

-- ── 1. Antragsteller ─────────────────────────────────────────────────────

ALTER TABLE public.runtime_approval_gates
  ADD COLUMN IF NOT EXISTS requested_by uuid
    REFERENCES auth.users(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.runtime_approval_gates.requested_by IS
  'Antragsteller (auth.uid() beim Anlegen). Darf das Gate nicht selbst entscheiden. NULL = Altbestand oder serverseitig ohne Antragsteller.';

CREATE OR REPLACE FUNCTION public.runtime_approval_gates_before_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Antragsteller nie aus dem Request-Body, wenn ein Nutzer angemeldet ist.
  IF auth.uid() IS NOT NULL THEN
    NEW.requested_by := auth.uid();
  END IF;

  -- Ein Gate entsteht immer offen. Vorentschiedene Gates waeren eine
  -- Selbstfreigabe am Entscheidungsweg vorbei.
  IF NEW.status IS DISTINCT FROM 'pending'
     OR NEW.decided_by IS NOT NULL
     OR NEW.decided_at IS NOT NULL THEN
    RAISE EXCEPTION 'approval_gate_must_start_pending'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.runtime_approval_gates_before_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS runtime_approval_gates_before_insert ON public.runtime_approval_gates;
CREATE TRIGGER runtime_approval_gates_before_insert
  BEFORE INSERT ON public.runtime_approval_gates
  FOR EACH ROW EXECUTE FUNCTION public.runtime_approval_gates_before_insert();

-- ── 2. Prueftabelle der Entscheidungen (append-only) ─────────────────────

CREATE TABLE IF NOT EXISTS public.runtime_approval_gate_decisions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gate_id      uuid NOT NULL REFERENCES public.runtime_approval_gates(id) ON DELETE CASCADE,
  execution_id uuid NOT NULL REFERENCES public.runtime_executions(id) ON DELETE CASCADE,
  tenant_id    uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  decision     text NOT NULL CHECK (decision IN ('granted', 'denied')),
  decided_by   uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  decider_role text NOT NULL CHECK (decider_role IN ('owner', 'admin', 'dpo')),
  requested_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reason       text CHECK (reason IS NULL OR length(reason) <= 2000),
  decided_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS runtime_approval_gate_decisions_tenant_idx
  ON public.runtime_approval_gate_decisions (tenant_id, decided_at DESC);
CREATE INDEX IF NOT EXISTS runtime_approval_gate_decisions_gate_idx
  ON public.runtime_approval_gate_decisions (gate_id);

ALTER TABLE public.runtime_approval_gate_decisions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS runtime_approval_gate_decisions_tenant_select ON public.runtime_approval_gate_decisions;
CREATE POLICY runtime_approval_gate_decisions_tenant_select
  ON public.runtime_approval_gate_decisions FOR SELECT
  TO authenticated
  USING (public.is_tenant_member(tenant_id));

-- Schreiben nur ueber decide_approval_gate (SECURITY DEFINER).
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.runtime_approval_gate_decisions FROM PUBLIC, anon, authenticated;

COMMENT ON TABLE public.runtime_approval_gate_decisions IS
  'S2: append-only Prueftabelle jeder Gate-Entscheidung. Geschrieben nur von public.decide_approval_gate.';

-- ── 3. Entscheidungsweg ──────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.decide_approval_gate(
  p_gate_id  uuid,
  p_decision text,
  p_reason   text DEFAULT NULL
) RETURNS public.runtime_approval_gates
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid    uuid := auth.uid();
  v_gate   public.runtime_approval_gates%ROWTYPE;
  v_tenant uuid;
  v_role   text;
  v_out    public.runtime_approval_gates%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'approval_gate_unauthenticated' USING ERRCODE = '42501';
  END IF;

  IF p_decision IS NULL OR p_decision NOT IN ('granted', 'denied') THEN
    RAISE EXCEPTION 'approval_gate_invalid_decision' USING ERRCODE = '22023';
  END IF;

  IF p_reason IS NOT NULL AND length(p_reason) > 2000 THEN
    RAISE EXCEPTION 'approval_gate_reason_too_long' USING ERRCODE = '22023';
  END IF;

  SELECT g.* INTO v_gate
    FROM public.runtime_approval_gates g
   WHERE g.id = p_gate_id
   FOR UPDATE;

  IF FOUND THEN
    SELECT e.tenant_id INTO v_tenant
      FROM public.runtime_executions e
     WHERE e.id = v_gate.execution_id;

    SELECT m.role INTO v_role
      FROM public.memberships m
     WHERE m.tenant_id = v_tenant
       AND m.user_id   = v_uid;
  END IF;

  -- Unbekannt und mandantenfremd sind bewusst nicht unterscheidbar.
  IF v_gate.id IS NULL OR v_tenant IS NULL OR v_role IS NULL THEN
    RAISE EXCEPTION 'approval_gate_not_found' USING ERRCODE = 'P0002';
  END IF;

  IF v_role NOT IN ('owner', 'admin', 'dpo') THEN
    RAISE EXCEPTION 'approval_gate_forbidden_role' USING ERRCODE = '42501';
  END IF;

  IF v_gate.requested_by IS NOT NULL AND v_gate.requested_by = v_uid THEN
    RAISE EXCEPTION 'approval_gate_self_approval' USING ERRCODE = '42501';
  END IF;

  -- Atomarer Uebergang: nur aus `pending`, genau einmal.
  UPDATE public.runtime_approval_gates
     SET status     = p_decision,
         decided_by = v_uid,
         decided_at = now()
   WHERE id = p_gate_id
     AND status = 'pending'
  RETURNING * INTO v_out;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'approval_gate_not_pending' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.runtime_approval_gate_decisions
    (gate_id, execution_id, tenant_id, decision, decided_by, decider_role, requested_by, reason)
  VALUES
    (v_out.id, v_out.execution_id, v_tenant, p_decision, v_uid, v_role, v_out.requested_by, p_reason);

  RETURN v_out;
END;
$$;

COMMENT ON FUNCTION public.decide_approval_gate(uuid, text, text) IS
  'S2: einziger Entscheidungsweg fuer Approval-Gates. Rolle owner/admin/dpo im Mandanten der Execution, nicht Antragsteller, nur aus pending. Schreibt runtime_approval_gate_decisions.';

REVOKE ALL ON FUNCTION public.decide_approval_gate(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_approval_gate(uuid, text, text) TO authenticated;

-- ── 4. Direktes UPDATE fuer Mitglieder entziehen ─────────────────────────

DROP POLICY IF EXISTS runtime_approval_gates_tenant_update ON public.runtime_approval_gates;
REVOKE UPDATE ON public.runtime_approval_gates FROM PUBLIC, anon, authenticated;

COMMIT;
