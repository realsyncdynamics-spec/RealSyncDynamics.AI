-- Serverseitige Freigabesperre für bestehende agent_tasks.
-- Keine neue Tabelle. Der bisherige Trigger bleibt und wird erweitert.
-- Jede Statusänderung, nicht nur move_agent_task, wird geprüft.
-- Branch-Entwurf. Nicht gemergt. Nicht auf Produktion angewendet.

CREATE OR REPLACE FUNCTION public.agent_tasks_coordination_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_depth INT;
  v_dep  UUID;
BEGIN
  IF NEW.parent_task_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.parent_task_id IS DISTINCT FROM OLD.parent_task_id) THEN
    IF NEW.parent_task_id = NEW.id THEN
      RAISE EXCEPTION 'Delegationszyklus: Aufgabe kann nicht ihr eigener Elternteil sein' USING ERRCODE = '23514';
    END IF;
    WITH RECURSIVE ch(id, parent_task_id, d) AS (
      SELECT id, parent_task_id, 1 FROM public.agent_tasks WHERE id = NEW.parent_task_id
      UNION ALL SELECT p.id, p.parent_task_id, ch.d + 1 FROM public.agent_tasks p JOIN ch ON p.id = ch.parent_task_id
       WHERE ch.d < 50 AND p.id <> NEW.id)
    SELECT max(d) INTO v_depth FROM ch;
    IF EXISTS (WITH RECURSIVE ch(id, tenant_id, parent_task_id, d) AS (
                 SELECT id, tenant_id, parent_task_id, 1 FROM public.agent_tasks WHERE id = NEW.parent_task_id
                 UNION ALL SELECT p.id, p.tenant_id, p.parent_task_id, ch.d + 1 FROM public.agent_tasks p JOIN ch ON p.id = ch.parent_task_id WHERE ch.d < 50)
               SELECT 1 FROM ch WHERE tenant_id <> NEW.tenant_id) THEN
      RAISE EXCEPTION 'Delegation über Mandantengrenzen nicht erlaubt' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (WITH RECURSIVE ch(id, parent_task_id, d) AS (
                 SELECT id, parent_task_id, 1 FROM public.agent_tasks WHERE id = NEW.parent_task_id
                 UNION ALL SELECT p.id, p.parent_task_id, ch.d + 1 FROM public.agent_tasks p JOIN ch ON p.id = ch.parent_task_id WHERE ch.d < 50 AND p.id <> NEW.id)
               SELECT 1 FROM ch WHERE parent_task_id = NEW.id) THEN
      RAISE EXCEPTION 'Delegationszyklus: Elternkette führt zur Aufgabe zurück' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (WITH RECURSIVE ch(id, agent, parent_task_id, d) AS (
                 SELECT id, agent, parent_task_id, 1 FROM public.agent_tasks WHERE id = NEW.parent_task_id
                 UNION ALL SELECT p.id, p.agent, p.parent_task_id, ch.d + 1 FROM public.agent_tasks p JOIN ch ON p.id = ch.parent_task_id WHERE ch.d < 50)
               SELECT 1 FROM ch WHERE agent = NEW.agent AND d > 1) THEN
      RAISE EXCEPTION 'Zirkuläre Delegation: Agent % ist bereits in der Delegationskette', NEW.agent USING ERRCODE = '23514';
    END IF;
    IF v_depth >= 10 THEN
      RAISE EXCEPTION 'Delegationskette zu lang (max. 10 Ebenen)' USING ERRCODE = '23514';
    END IF;
  END IF;

  IF cardinality(NEW.depends_on) > 0 AND (TG_OP = 'INSERT' OR NEW.depends_on IS DISTINCT FROM OLD.depends_on) THEN
    IF NEW.id = ANY (NEW.depends_on) THEN
      RAISE EXCEPTION 'Abhängigkeitszyklus: Aufgabe hängt von sich selbst ab' USING ERRCODE = '23514';
    END IF;
    FOREACH v_dep IN ARRAY NEW.depends_on LOOP
      IF NOT EXISTS (SELECT 1 FROM public.agent_tasks WHERE id = v_dep AND tenant_id = NEW.tenant_id) THEN
        RAISE EXCEPTION 'Abhängigkeit % nicht im selben Mandanten gefunden', v_dep USING ERRCODE = '23503';
      END IF;
    END LOOP;
    IF EXISTS (WITH RECURSIVE dep(id, d) AS (
                 SELECT unnest(NEW.depends_on), 1
                 UNION SELECT unnest(t.depends_on), dep.d + 1 FROM public.agent_tasks t JOIN dep ON t.id = dep.id WHERE dep.d < 50)
               SELECT 1 FROM dep WHERE id = NEW.id) THEN
      RAISE EXCEPTION 'Abhängigkeitszyklus erkannt' USING ERRCODE = '23514';
    END IF;
  END IF;

  IF NEW.board_status IN ('in_review', 'done') OR NEW.status = 'done' THEN
    IF cardinality(NEW.depends_on) > 0 THEN
      PERFORM 1 FROM public.agent_tasks d
       WHERE d.id = ANY (NEW.depends_on)
       ORDER BY d.id
       FOR UPDATE;
      IF EXISTS (
        SELECT 1 FROM unnest(NEW.depends_on) AS dep(id)
        WHERE NOT EXISTS (
          SELECT 1 FROM public.agent_tasks d
          WHERE d.id = dep.id
            AND d.tenant_id = NEW.tenant_id
            AND (d.status = 'done' OR d.board_status = 'done')
        )
      ) THEN
        RAISE EXCEPTION 'Freigabe blockiert: eine Abhängigkeit ist nicht erledigt' USING ERRCODE = '23514';
      END IF;
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.move_agent_task(p_task_id uuid, p_board_status text, p_evidence jsonb DEFAULT NULL, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.agent_tasks%ROWTYPE; v_status TEXT; v_ev JSONB;
BEGIN
  SELECT * INTO r FROM public.agent_tasks WHERE id = p_task_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Aufgabe nicht gefunden' USING ERRCODE = 'P0002'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.memberships m WHERE m.tenant_id = r.tenant_id AND m.user_id = auth.uid() AND m.role IN ('owner','admin')) THEN
    RAISE EXCEPTION 'nur Owner/Admin des Mandanten' USING ERRCODE = '42501';
  END IF;
  IF p_board_status NOT IN ('backlog','planned','in_progress','awaiting_decision','blocked','in_review','done') THEN
    RAISE EXCEPTION 'unbekannte Spalte %', p_board_status USING ERRCODE = '22023';
  END IF;
  IF p_evidence IS NOT NULL AND jsonb_typeof(p_evidence) <> 'array' THEN
    RAISE EXCEPTION 'Nachweise müssen eine Liste sein' USING ERRCODE = '22023';
  END IF;
  IF p_board_status IN ('in_review', 'done') AND cardinality(r.depends_on) > 0 THEN
    PERFORM 1 FROM public.agent_tasks d
     WHERE d.id = ANY (r.depends_on)
     ORDER BY d.id
     FOR UPDATE;
    IF EXISTS (
      SELECT 1 FROM unnest(r.depends_on) AS dep(id)
      WHERE NOT EXISTS (
        SELECT 1 FROM public.agent_tasks d
        WHERE d.id = dep.id
          AND d.tenant_id = r.tenant_id
          AND (d.status = 'done' OR d.board_status = 'done')
      )
    ) THEN
      RAISE EXCEPTION 'Freigabe blockiert: eine Abhängigkeit ist nicht erledigt' USING ERRCODE = '23514';
    END IF;
  END IF;
  v_ev := r.evidence || COALESCE(p_evidence, '[]'::jsonb);
  IF p_board_status = 'done' AND jsonb_array_length(v_ev) = 0 THEN
    RAISE EXCEPTION 'ERLEDIGT erfordert mindestens einen Prüfnachweis' USING ERRCODE = '22023';
  END IF;
  v_status := CASE p_board_status
    WHEN 'done' THEN 'done' WHEN 'blocked' THEN 'blocked'
    WHEN 'in_progress' THEN 'in_progress' WHEN 'in_review' THEN 'in_progress' WHEN 'awaiting_decision' THEN 'blocked'
    ELSE 'open' END;
  UPDATE public.agent_tasks
     SET board_status = p_board_status, status = v_status, evidence = v_ev,
         blocker_reason = CASE WHEN v_status = 'blocked' THEN COALESCE(p_note, blocker_reason) ELSE blocker_reason END,
         completed_at = CASE WHEN v_status = 'done' THEN now() ELSE completed_at END
   WHERE id = p_task_id;
  INSERT INTO public.agent_events(tenant_id, event_type, subject_type, subject_id, agent, payload)
  VALUES (r.tenant_id, 'task.moved', 'task', p_task_id::text, NULL,
          jsonb_build_object('from', COALESCE(r.board_status, r.status), 'to', p_board_status, 'actor', auth.uid(), 'note', p_note));
  RETURN jsonb_build_object('id', p_task_id, 'board_status', p_board_status, 'status', v_status);
END $$;
