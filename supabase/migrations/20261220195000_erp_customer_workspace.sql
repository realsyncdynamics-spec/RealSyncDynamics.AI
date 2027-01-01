-- ERP customer workspace: additive schema. Owner authorized preparation 2026-12-20.
-- DO NOT APPLY TO PRODUCTION without separate migration/deploy approval.
BEGIN;
-- Prerequisites verified as metadata on 2026-12-20: public.tenants(id uuid),
-- public.is_tenant_member(uuid), public.is_tenant_writer(uuid), auth.uid().
-- Needs isolated Postgres/Supabase DB tests, security review, timestamp allocation,
-- the approved customer-access contract (all authenticated tenant members, role restrictions), separate migration approval and deployment approval.

CREATE SCHEMA erp_internal;
REVOKE ALL ON SCHEMA erp_internal FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA erp_internal TO authenticated;

CREATE TABLE public.erp_customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  email text CHECK (length(email)<=254),
  phone text CHECK (length(phone)<=80),
  billing_address text CHECK (length(billing_address)<=2000),
  status text NOT NULL DEFAULT 'lead' CHECK (status IN ('lead','customer','archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id)
);
CREATE TABLE public.erp_team_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  weekly_minutes integer NOT NULL CHECK (weekly_minutes BETWEEN 0 AND 10080),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id)
);
CREATE TABLE public.erp_team_costs (
  tenant_id uuid NOT NULL,
  team_member_id uuid NOT NULL,
  cost_per_hour_cents integer NOT NULL CHECK (cost_per_hour_cents BETWEEN 0 AND 10000000),
  PRIMARY KEY (tenant_id,team_member_id),
  FOREIGN KEY (tenant_id,team_member_id) REFERENCES public.erp_team_members(tenant_id,id) ON DELETE RESTRICT
);
CREATE TABLE public.erp_projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  customer_id uuid NOT NULL,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('quote','active','done','archived')),
  budget_cents bigint NOT NULL DEFAULT 0 CHECK (budget_cents BETWEEN 0 AND 1000000000000),
  hourly_rate_cents integer NOT NULL CHECK (hourly_rate_cents BETWEEN 0 AND 10000000),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,id,customer_id),
  FOREIGN KEY (tenant_id,customer_id) REFERENCES public.erp_customers(tenant_id,id) ON DELETE RESTRICT
);
CREATE TABLE public.erp_invoice_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  project_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  request_id uuid NOT NULL,
  governance_event_id uuid NOT NULL UNIQUE REFERENCES public.governance_events(id) ON DELETE RESTRICT,
  governance_approval_id uuid NOT NULL UNIQUE REFERENCES public.governance_approvals(id) ON DELETE RESTRICT,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  service_from date NOT NULL,
  service_to date NOT NULL CHECK (service_to>=service_from),
  currency text NOT NULL DEFAULT 'EUR' CHECK (currency='EUR'),
  net_cents bigint NOT NULL CHECK (net_cents>=0),
  state text NOT NULL DEFAULT 'draft' CHECK (state='draft'),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,request_id),
  FOREIGN KEY (tenant_id,project_id,customer_id) REFERENCES public.erp_projects(tenant_id,id,customer_id) ON DELETE RESTRICT
);
CREATE TABLE public.erp_time_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  project_id uuid NOT NULL,
  team_member_id uuid NOT NULL,
  work_date date NOT NULL,
  minutes integer NOT NULL CHECK (minutes BETWEEN 1 AND 1440),
  description text NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 2000),
  reserved_draft_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,id,reserved_draft_id),
  FOREIGN KEY (tenant_id,project_id) REFERENCES public.erp_projects(tenant_id,id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id,team_member_id) REFERENCES public.erp_team_members(tenant_id,id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id,reserved_draft_id) REFERENCES public.erp_invoice_drafts(tenant_id,id) ON DELETE RESTRICT
);
CREATE TABLE public.erp_invoice_draft_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  draft_id uuid NOT NULL,
  time_entry_id uuid NOT NULL,
  description text NOT NULL,
  minutes integer NOT NULL CHECK (minutes BETWEEN 1 AND 1440),
  hourly_rate_cents integer NOT NULL CHECK (hourly_rate_cents BETWEEN 0 AND 10000000),
  line_net_cents bigint GENERATED ALWAYS AS (round(minutes::numeric * hourly_rate_cents / 60)::bigint) STORED,
  UNIQUE (tenant_id,time_entry_id),
  FOREIGN KEY (tenant_id,draft_id) REFERENCES public.erp_invoice_drafts(tenant_id,id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id,time_entry_id,draft_id) REFERENCES public.erp_time_entries(tenant_id,id,reserved_draft_id) ON DELETE RESTRICT
);
CREATE INDEX erp_customers_tenant_status_idx ON public.erp_customers(tenant_id,status);
CREATE INDEX erp_team_members_tenant_idx ON public.erp_team_members(tenant_id);
CREATE INDEX erp_projects_tenant_status_idx ON public.erp_projects(tenant_id,status);
CREATE INDEX erp_projects_customer_fk_idx ON public.erp_projects(tenant_id,customer_id);
CREATE INDEX erp_time_project_open_idx ON public.erp_time_entries(tenant_id,project_id,work_date) WHERE reserved_draft_id IS NULL;
CREATE INDEX erp_time_project_fk_idx ON public.erp_time_entries(tenant_id,project_id);
CREATE INDEX erp_time_team_fk_idx ON public.erp_time_entries(tenant_id,team_member_id);
CREATE INDEX erp_time_draft_fk_idx ON public.erp_time_entries(tenant_id,reserved_draft_id);
CREATE INDEX erp_invoice_draft_project_fk_idx ON public.erp_invoice_drafts(tenant_id,project_id,customer_id);
CREATE INDEX erp_invoice_draft_lines_draft_fk_idx ON public.erp_invoice_draft_lines(tenant_id,draft_id);

-- Least privilege: no anon access, no direct writes to drafts/lines, no tenant/id changes.
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['erp_customers','erp_team_members','erp_projects','erp_time_entries','erp_invoice_drafts','erp_invoice_draft_lines','erp_team_costs'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated',t);
    EXECUTE format('GRANT SELECT ON TABLE public.%I TO authenticated',t);
    IF t IN ('erp_invoice_drafts','erp_invoice_draft_lines','erp_team_costs') THEN
      EXECUTE format('CREATE POLICY erp_admin_select ON public.%I FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL AND public.is_tenant_owner_or_admin(tenant_id) IS TRUE)',t);
    ELSE
      EXECUTE format('CREATE POLICY erp_member_select ON public.%I FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL AND public.is_tenant_member(tenant_id) IS TRUE)',t);
    END IF;
  END LOOP;
  FOREACH t IN ARRAY ARRAY['erp_customers','erp_team_members','erp_projects'] LOOP
    EXECUTE format('CREATE POLICY erp_writer_insert ON public.%I FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL AND public.is_tenant_writer(tenant_id) IS TRUE)',t);
    EXECUTE format('CREATE POLICY erp_writer_update ON public.%I FOR UPDATE TO authenticated USING (auth.uid() IS NOT NULL AND public.is_tenant_writer(tenant_id) IS TRUE) WITH CHECK (auth.uid() IS NOT NULL AND public.is_tenant_writer(tenant_id) IS TRUE)',t);
  END LOOP;
END $$;
GRANT INSERT (tenant_id,name,email,phone,billing_address,status), UPDATE (name,email,phone,billing_address,status) ON public.erp_customers TO authenticated;
GRANT INSERT (tenant_id,name,weekly_minutes,active), UPDATE (name,weekly_minutes,active) ON public.erp_team_members TO authenticated;
GRANT INSERT (tenant_id,team_member_id,cost_per_hour_cents), UPDATE (cost_per_hour_cents) ON public.erp_team_costs TO authenticated;
CREATE POLICY erp_cost_admin_insert ON public.erp_team_costs FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL AND public.is_tenant_owner_or_admin(tenant_id) IS TRUE);
CREATE POLICY erp_cost_admin_update ON public.erp_team_costs FOR UPDATE TO authenticated USING (auth.uid() IS NOT NULL AND public.is_tenant_owner_or_admin(tenant_id) IS TRUE) WITH CHECK (auth.uid() IS NOT NULL AND public.is_tenant_owner_or_admin(tenant_id) IS TRUE);
-- Project customer is intentionally immutable after creation; create a new project if ownership changes.
GRANT INSERT (tenant_id,customer_id,name,status,budget_cents,hourly_rate_cents), UPDATE (name,status,budget_cents,hourly_rate_cents) ON public.erp_projects TO authenticated;
GRANT INSERT (tenant_id,project_id,team_member_id,work_date,minutes,description), UPDATE (work_date,minutes,description) ON public.erp_time_entries TO authenticated;
CREATE POLICY erp_time_writer_insert ON public.erp_time_entries FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL AND public.is_tenant_writer(tenant_id) IS TRUE AND reserved_draft_id IS NULL);
CREATE POLICY erp_time_writer_update ON public.erp_time_entries FOR UPDATE TO authenticated USING (auth.uid() IS NOT NULL AND public.is_tenant_writer(tenant_id) IS TRUE AND reserved_draft_id IS NULL) WITH CHECK (auth.uid() IS NOT NULL AND public.is_tenant_writer(tenant_id) IS TRUE AND reserved_draft_id IS NULL);

-- Privileged draft creation uses one atomic transaction and dedicated private-schema implementation;
-- no invoice issuance or payment execution. The caller cannot supply tenant ID, rate, totals or lines.
CREATE FUNCTION erp_internal.create_invoice_draft(p_project_id uuid,p_request_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_tenant uuid; v_customer uuid; v_rate integer; v_id uuid; v_user uuid; v_existing_project uuid;
  v_ids uuid[]; v_min date; v_max date; v_total bigint;
  v_event uuid; v_approval uuid;
BEGIN
  v_user := auth.uid();
  IF v_user IS NULL OR p_project_id IS NULL OR p_request_id IS NULL THEN RAISE EXCEPTION 'access denied' USING ERRCODE='42501'; END IF;
  -- Authorization and lock are tied to the database's actual project tenant, not a request tenant.
  SELECT p.tenant_id,p.customer_id,p.hourly_rate_cents INTO v_tenant,v_customer,v_rate
    FROM public.erp_projects p WHERE p.id=p_project_id AND public.is_tenant_owner_or_admin(p.tenant_id) IS TRUE FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'access denied' USING ERRCODE='42501'; END IF;
  IF public.is_tenant_owner_or_admin(v_tenant) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'access denied' USING ERRCODE='42501'; END IF;
  -- Serialize same request ID even if reused for another project within the same tenant.
  PERFORM pg_advisory_xact_lock(hashtextextended(v_tenant::text || ':' || p_request_id::text,0));
  SELECT id,project_id INTO v_id,v_existing_project FROM public.erp_invoice_drafts WHERE tenant_id=v_tenant AND request_id=p_request_id;
  IF FOUND THEN
    IF v_existing_project <> p_project_id THEN RAISE EXCEPTION 'request already bound' USING ERRCODE='22023'; END IF;
    RETURN v_id;
  END IF;
  SELECT array_agg(x.id),min(x.work_date),max(x.work_date),sum(round(x.minutes::numeric*v_rate/60))::bigint
  INTO v_ids,v_min,v_max,v_total
  FROM (SELECT e.id,e.work_date,e.minutes FROM public.erp_time_entries e
        WHERE e.tenant_id=v_tenant AND e.project_id=p_project_id AND e.reserved_draft_id IS NULL
        ORDER BY e.id LIMIT 1001 FOR UPDATE) x;
  IF v_ids IS NULL THEN RAISE EXCEPTION 'no unreserved time entries' USING ERRCODE='22023'; END IF;
  -- Fetch one extra row to fail closed, never create a silently partial draft.
  IF cardinality(v_ids) > 1000 THEN RAISE EXCEPTION 'invoice draft exceeds 1000 unreserved time entries' USING ERRCODE='22023'; END IF;
  IF public.is_tenant_owner_or_admin(v_tenant) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'access denied' USING ERRCODE='42501'; END IF;
  -- Reuse the canonical governance event and approval queue. The audit
  -- payload contains only identifiers (no amounts, rates or customer PII),
  -- because existing Governance visibility can include non-finance roles.
  v_id:=gen_random_uuid();
  INSERT INTO public.governance_events(tenant_id,event_type,event_source,title,risk_level,policy_action,payload)
    VALUES(v_tenant,'erp.invoice_draft.review','api','ERP invoice draft review','medium','require_approval',
      jsonb_build_object('erp_invoice_draft_id',v_id,'request_id',p_request_id,'requested_by_user_id',v_user))
    RETURNING id INTO v_event;
  INSERT INTO public.governance_approvals(tenant_id,event_id,status,requested_action)
    VALUES(v_tenant,v_event,'pending','erp.invoice_draft.review')
    RETURNING id INTO v_approval;
  INSERT INTO public.erp_invoice_drafts(id,tenant_id,project_id,customer_id,request_id,governance_event_id,governance_approval_id,created_by,service_from,service_to,net_cents)
    VALUES(v_id,v_tenant,p_project_id,v_customer,p_request_id,v_event,v_approval,v_user,v_min,v_max,v_total);
  UPDATE public.erp_time_entries SET reserved_draft_id=v_id WHERE tenant_id=v_tenant AND project_id=p_project_id AND id=ANY(v_ids) AND reserved_draft_id IS NULL;
  INSERT INTO public.erp_invoice_draft_lines(tenant_id,draft_id,time_entry_id,description,minutes,hourly_rate_cents)
    SELECT e.tenant_id,v_id,e.id,e.description,e.minutes,v_rate FROM public.erp_time_entries e WHERE e.tenant_id=v_tenant AND e.reserved_draft_id=v_id AND e.id=ANY(v_ids);
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION erp_internal.create_invoice_draft(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION erp_internal.create_invoice_draft(uuid,uuid) TO authenticated;
CREATE FUNCTION public.erp_create_invoice_draft(p_project_id uuid,p_request_id uuid)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = pg_catalog AS $$
  SELECT erp_internal.create_invoice_draft(p_project_id,p_request_id)
$$;
REVOKE ALL ON FUNCTION public.erp_create_invoice_draft(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.erp_create_invoice_draft(uuid,uuid) TO authenticated;
-- Read-only bridge to the existing Governance/Evidence process. It never
-- changes an approval, releases time, issues an invoice or treats mere
-- status='approved' as an evidence-backed decision.
CREATE FUNCTION erp_internal.get_invoice_draft_review(p_draft_id uuid)
RETURNS TABLE (approval_id uuid, approval_status text, evidence_status text, evidence_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_row record; v_total bigint; v_evidence uuid; v_status text;
BEGIN
  IF auth.uid() IS NULL OR p_draft_id IS NULL THEN RAISE EXCEPTION 'access denied' USING ERRCODE='42501'; END IF;
  SELECT d.tenant_id,d.governance_event_id,d.governance_approval_id,a.status,a.resolved_by,a.resolved_at,a.expires_at,a.created_at
    INTO v_row
    FROM public.erp_invoice_drafts d
    JOIN public.governance_approvals a ON a.id=d.governance_approval_id
      AND a.event_id=d.governance_event_id AND a.tenant_id=d.tenant_id
      AND a.requested_action='erp.invoice_draft.review'
    JOIN public.governance_events g ON g.id=d.governance_event_id AND g.tenant_id=d.tenant_id
      AND g.event_type='erp.invoice_draft.review' AND g.policy_action='require_approval'
      AND g.payload->>'erp_invoice_draft_id'=d.id::text AND g.payload->>'request_id'=d.request_id::text
    WHERE d.id=p_draft_id AND public.is_tenant_owner_or_admin(d.tenant_id) IS TRUE;
  IF NOT FOUND THEN RAISE EXCEPTION 'access denied or approval binding invalid' USING ERRCODE='42501'; END IF;
  v_status:=v_row.status;
  IF v_status='pending' AND v_row.expires_at<=clock_timestamp() THEN v_status:='expired'; END IF;
  IF v_status NOT IN ('approved','rejected') THEN
    RETURN QUERY SELECT v_row.governance_approval_id,v_status,'not_recorded'::text,NULL::uuid;
    RETURN;
  END IF;
  IF v_row.resolved_by IS NULL OR v_row.resolved_at IS NULL
      OR v_row.resolved_at<v_row.created_at OR v_row.resolved_at>v_row.expires_at THEN
    RETURN QUERY SELECT v_row.governance_approval_id,v_status,'invalid_decision'::text,NULL::uuid;
    RETURN;
  END IF;
  SELECT count(*) INTO v_total FROM public.governance_evidence e
    WHERE e.tenant_id=v_row.tenant_id AND e.event_id=v_row.governance_event_id
      AND e.evidence_type='approval' AND e.metadata->>'approval_id'=v_row.governance_approval_id::text;
  IF v_total<>1 THEN
    RETURN QUERY SELECT v_row.governance_approval_id,v_status,
      CASE WHEN v_total=0 THEN 'missing' ELSE 'ambiguous' END,NULL::uuid;
    RETURN;
  END IF;
  -- The service-only canonical append path performs JCS hashing; this is a
  -- structural binding/presence check, not an independent hash verification.
  SELECT e.id INTO v_evidence FROM public.governance_evidence e
    WHERE e.tenant_id=v_row.tenant_id AND e.event_id=v_row.governance_event_id
      AND e.evidence_type='approval' AND e.metadata->>'approval_id'=v_row.governance_approval_id::text
      AND e.content_hash ~ '^[0-9a-f]{64}$'
      AND e.metadata->>'source'='governance-approvals'
      AND e.metadata->>'hash_method'='sha256_hex(utf8(RFC8785_JCS(metadata.snapshot)))'
      AND e.metadata->>'status'=v_status AND e.metadata->>'resolved_by_user_id'=v_row.resolved_by::text
      AND (e.metadata->>'resolved_at')::timestamptz=v_row.resolved_at
      AND e.metadata#>>'{snapshot,source}'='governance-approvals'
      AND e.metadata#>>'{snapshot,evidence_type}'='approval'
      AND e.metadata#>>'{snapshot,tenant_id}'=v_row.tenant_id::text
      AND e.metadata#>>'{snapshot,event_id}'=v_row.governance_event_id::text
      AND e.metadata#>>'{snapshot,approval_id}'=v_row.governance_approval_id::text
      AND e.metadata#>>'{snapshot,evidence_id}'=e.id::text
      AND e.metadata#>>'{snapshot,status}'=v_status
      AND e.metadata#>>'{snapshot,resolved_by_user_id}'=v_row.resolved_by::text
      AND (e.metadata#>>'{snapshot,resolved_at}')::timestamptz=v_row.resolved_at
      AND e.metadata#>>'{snapshot,previous_hash}' IS NOT DISTINCT FROM e.previous_hash;
  RETURN QUERY SELECT v_row.governance_approval_id,v_status,
    CASE WHEN v_evidence IS NULL THEN 'mismatch' ELSE 'recorded' END,v_evidence;
END $$;
REVOKE ALL ON FUNCTION erp_internal.get_invoice_draft_review(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION erp_internal.get_invoice_draft_review(uuid) TO authenticated;
CREATE FUNCTION public.erp_get_invoice_draft_review(p_draft_id uuid)
RETURNS TABLE (approval_id uuid, approval_status text, evidence_status text, evidence_id uuid)
LANGUAGE sql SECURITY INVOKER SET search_path = pg_catalog AS $$
  SELECT * FROM erp_internal.get_invoice_draft_review(p_draft_id)
$$;
REVOKE ALL ON FUNCTION public.erp_get_invoice_draft_review(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.erp_get_invoice_draft_review(uuid) TO authenticated;
-- Pending Governance request and read-only decision/Evidence binding are integrated.
-- Draft release/cancellation, end-to-end approval/Evidence verification, access-contract
-- verification and actual invoice issuance intentionally deferred. No customer deployment
-- until those requirements and isolated RLS/concurrency tests are satisfied.
COMMIT;
