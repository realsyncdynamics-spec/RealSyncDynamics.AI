-- Synthetic data only. Runs in the outer transaction in the local test database.
INSERT INTO public.tenants(id,name) VALUES
 ('ee000000-0000-4000-8000-000000000001','ERP CI Tenant A'),
 ('ee000000-0000-4000-8000-000000000002','ERP CI Tenant B');
INSERT INTO auth.users(id,email) VALUES
 ('ee000000-0000-4000-8000-000000000011','erp-ci-owner-a@example.invalid'),
 ('ee000000-0000-4000-8000-000000000012','erp-ci-editor-a@example.invalid'),
 ('ee000000-0000-4000-8000-000000000013','erp-ci-viewer-a@example.invalid'),
 ('ee000000-0000-4000-8000-000000000014','erp-ci-owner-b@example.invalid'),
 ('ee000000-0000-4000-8000-000000000015','erp-ci-dpo-a@example.invalid');
INSERT INTO public.memberships(tenant_id,user_id,role) VALUES
 ('ee000000-0000-4000-8000-000000000001','ee000000-0000-4000-8000-000000000011','owner'),
 ('ee000000-0000-4000-8000-000000000001','ee000000-0000-4000-8000-000000000012','editor'),
 ('ee000000-0000-4000-8000-000000000001','ee000000-0000-4000-8000-000000000013','viewer_auditor'),
 ('ee000000-0000-4000-8000-000000000002','ee000000-0000-4000-8000-000000000014','owner'),
 ('ee000000-0000-4000-8000-000000000001','ee000000-0000-4000-8000-000000000015','dpo');

-- B creates customer under real authenticated role, not bypass-RLS postgres.
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"ee000000-0000-4000-8000-000000000014","role":"authenticated"}';
INSERT INTO public.erp_customers(tenant_id,name) VALUES ('ee000000-0000-4000-8000-000000000002','B customer');
DO $$ BEGIN
 IF (SELECT count(*) FROM public.erp_customers) <> 1 THEN RAISE EXCEPTION 'B cannot read its own customer'; END IF;
END $$;
RESET ROLE;

-- Admin seeds deterministic IDs only in this test transaction; authenticated writes
-- are also proven below, including real customer/project/team/time creation.
INSERT INTO public.erp_customers(id,tenant_id,name) VALUES ('ee000000-0000-4000-8000-000000000021','ee000000-0000-4000-8000-000000000001','A customer');
INSERT INTO public.erp_team_members(id,tenant_id,name,weekly_minutes) VALUES ('ee000000-0000-4000-8000-000000000031','ee000000-0000-4000-8000-000000000001','A human',2400);
INSERT INTO public.erp_projects(id,tenant_id,customer_id,name,hourly_rate_cents) VALUES
 ('ee000000-0000-4000-8000-000000000041','ee000000-0000-4000-8000-000000000001','ee000000-0000-4000-8000-000000000021','A project',10000);

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"ee000000-0000-4000-8000-000000000012","role":"authenticated"}';
-- positive: editor sees A only and may create all operative objects.
DO $$ BEGIN
 IF (SELECT count(*) FROM public.erp_customers) <> 1 THEN RAISE EXCEPTION 'editor read scope wrong'; END IF;
 IF EXISTS(SELECT 1 FROM public.erp_customers WHERE tenant_id='ee000000-0000-4000-8000-000000000002') THEN RAISE EXCEPTION 'B customer leaked'; END IF;
END $$;
INSERT INTO public.erp_customers(tenant_id,name) VALUES ('ee000000-0000-4000-8000-000000000001','Editor customer');
INSERT INTO public.erp_team_members(tenant_id,name,weekly_minutes) VALUES ('ee000000-0000-4000-8000-000000000001','Editor team',1200);
INSERT INTO public.erp_projects(tenant_id,customer_id,name,hourly_rate_cents) VALUES
 ('ee000000-0000-4000-8000-000000000001','ee000000-0000-4000-8000-000000000021','Editor project',5000);
INSERT INTO public.erp_time_entries(tenant_id,project_id,team_member_id,work_date,minutes,description) VALUES
 ('ee000000-0000-4000-8000-000000000001','ee000000-0000-4000-8000-000000000041','ee000000-0000-4000-8000-000000000031','2026-12-01',90,'Design'),
 ('ee000000-0000-4000-8000-000000000001','ee000000-0000-4000-8000-000000000041','ee000000-0000-4000-8000-000000000031','2026-12-02',45,'Build');
UPDATE public.erp_customers SET status='customer' WHERE name='Editor customer';
DO $$ BEGIN
 IF (SELECT count(*) FROM public.erp_customers WHERE status='customer') <> 1 THEN RAISE EXCEPTION 'editor edit failed'; END IF;
 BEGIN
  INSERT INTO public.erp_customers(tenant_id,name) VALUES ('ee000000-0000-4000-8000-000000000002','Unauthorized');
  RAISE EXCEPTION 'cross-tenant insert allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.erp_create_invoice_draft('ee000000-0000-4000-8000-000000000041','ee000000-0000-4000-8000-000000000051');
  RAISE EXCEPTION 'editor created financial draft';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF (SELECT count(*) FROM public.erp_invoice_drafts) <> 0 THEN RAISE EXCEPTION 'editor draft access'; END IF;
END $$;

-- Existing canonical DPO role is a writer, not a financial approver.
SET LOCAL "request.jwt.claims" = '{"sub":"ee000000-0000-4000-8000-000000000015","role":"authenticated"}';
INSERT INTO public.erp_customers(tenant_id,name) VALUES ('ee000000-0000-4000-8000-000000000001','DPO customer');
DO $$ BEGIN
 IF (SELECT count(*) FROM public.erp_customers) <> 3 THEN RAISE EXCEPTION 'DPO writer scope wrong'; END IF;
 BEGIN
  PERFORM public.erp_create_invoice_draft('ee000000-0000-4000-8000-000000000041','ee000000-0000-4000-8000-000000000051');
  RAISE EXCEPTION 'DPO created financial draft';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET LOCAL "request.jwt.claims" = '{"sub":"ee000000-0000-4000-8000-000000000013","role":"authenticated"}';
DO $$ BEGIN
 IF (SELECT count(*) FROM public.erp_customers) <> 3 THEN RAISE EXCEPTION 'viewer read failed'; END IF;
 BEGIN
  INSERT INTO public.erp_customers(tenant_id,name) VALUES ('ee000000-0000-4000-8000-000000000001','Viewer write');
  RAISE EXCEPTION 'viewer write allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;

-- B cannot access A draft RPC, despite being an owner in B.
SET LOCAL "request.jwt.claims" = '{"sub":"ee000000-0000-4000-8000-000000000014","role":"authenticated"}';
DO $$ BEGIN
 BEGIN
  PERFORM public.erp_create_invoice_draft('ee000000-0000-4000-8000-000000000041','ee000000-0000-4000-8000-000000000051');
  RAISE EXCEPTION 'foreign-owner draft allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;

-- Owner A creates an atomic draft from 135 minutes x EUR 100/hour.
SET LOCAL "request.jwt.claims" = '{"sub":"ee000000-0000-4000-8000-000000000011","role":"authenticated"}';
DO $$ DECLARE first_id uuid; retry_id uuid; n bigint; changed integer; BEGIN
 first_id:=public.erp_create_invoice_draft('ee000000-0000-4000-8000-000000000041','ee000000-0000-4000-8000-000000000051');
 retry_id:=public.erp_create_invoice_draft('ee000000-0000-4000-8000-000000000041','ee000000-0000-4000-8000-000000000051');
 IF first_id IS NULL OR first_id IS DISTINCT FROM retry_id THEN RAISE EXCEPTION 'request id not idempotent'; END IF;
 IF (SELECT count(*) FROM public.erp_invoice_drafts) <> 1 THEN RAISE EXCEPTION 'incorrect draft count'; END IF;
 SELECT net_cents INTO n FROM public.erp_invoice_drafts WHERE id=first_id;
 IF n IS DISTINCT FROM 22500 THEN RAISE EXCEPTION 'wrong net amount %', n; END IF;
 IF (SELECT count(*) FROM public.erp_invoice_draft_lines WHERE draft_id=first_id) <> 2 THEN RAISE EXCEPTION 'wrong draft lines'; END IF;
 IF (SELECT sum(line_net_cents) FROM public.erp_invoice_draft_lines WHERE draft_id=first_id) IS DISTINCT FROM 22500::numeric THEN RAISE EXCEPTION 'wrong line total'; END IF;
 IF (SELECT count(*) FROM public.erp_time_entries WHERE reserved_draft_id=first_id) <> 2 THEN RAISE EXCEPTION 'time reservation failed'; END IF;
 UPDATE public.erp_time_entries SET minutes=1 WHERE reserved_draft_id=first_id;
 GET DIAGNOSTICS changed=ROW_COUNT;
 IF changed<>0 THEN RAISE EXCEPTION 'reserved time remained mutable'; END IF;
 BEGIN
  PERFORM public.erp_create_invoice_draft('ee000000-0000-4000-8000-000000000041','ee000000-0000-4000-8000-000000000052');
  RAISE EXCEPTION 'second draft billed same time';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN
  UPDATE public.erp_invoice_drafts SET net_cents=0 WHERE id=first_id;
  RAISE EXCEPTION 'draft direct write allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET LOCAL "request.jwt.claims" = '{"sub":"ee000000-0000-4000-8000-000000000012","role":"authenticated"}';
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.erp_invoice_drafts) OR EXISTS(SELECT 1 FROM public.erp_invoice_draft_lines) THEN RAISE EXCEPTION 'financial data leaked to editor'; END IF;
END $$;
SET LOCAL "request.jwt.claims" = '{"sub":"ee000000-0000-4000-8000-000000000014","role":"authenticated"}';
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.erp_invoice_drafts) OR EXISTS(SELECT 1 FROM public.erp_invoice_draft_lines) THEN RAISE EXCEPTION 'financial data leaked across tenants'; END IF;
END $$;
RESET ROLE;

-- Finance-role contract: costs can only be read/written by same-tenant owner/admin.
-- Separate admin actor proves the admin policy rather than assuming owner equivalence.
INSERT INTO auth.users(id,email) VALUES
 ('ee000000-0000-4000-8000-000000000016','erp-ci-admin-a@example.invalid');
INSERT INTO public.memberships(tenant_id,user_id,role) VALUES
 ('ee000000-0000-4000-8000-000000000001','ee000000-0000-4000-8000-000000000016','admin');
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"ee000000-0000-4000-8000-000000000011","role":"authenticated"}';
INSERT INTO public.erp_team_costs(tenant_id,team_member_id,cost_per_hour_cents) VALUES
 ('ee000000-0000-4000-8000-000000000001','ee000000-0000-4000-8000-000000000031',4200);
DO $$ BEGIN
 IF (SELECT count(*) FROM public.erp_team_costs WHERE cost_per_hour_cents=4200)<>1 THEN RAISE EXCEPTION 'owner cost access failed'; END IF;
END $$;
SET LOCAL "request.jwt.claims" = '{"sub":"ee000000-0000-4000-8000-000000000016","role":"authenticated"}';
UPDATE public.erp_team_costs SET cost_per_hour_cents=4300 WHERE team_member_id='ee000000-0000-4000-8000-000000000031';
DO $$ BEGIN
 IF (SELECT count(*) FROM public.erp_team_costs WHERE cost_per_hour_cents=4300)<>1 THEN RAISE EXCEPTION 'admin cost update failed'; END IF;
END $$;
DO $$
DECLARE v_actor uuid; v_unauthorized_team uuid; v_changed integer;
BEGIN
 FOREACH v_actor IN ARRAY ARRAY[
  'ee000000-0000-4000-8000-000000000012'::uuid, -- editor
  'ee000000-0000-4000-8000-000000000015'::uuid, -- dpo
  'ee000000-0000-4000-8000-000000000013'::uuid  -- viewer_auditor
 ] LOOP
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_actor,'role','authenticated')::text,true);
  IF EXISTS(SELECT 1 FROM public.erp_team_costs) THEN RAISE EXCEPTION 'cost visible to non-finance actor %',v_actor; END IF;
  SELECT id INTO STRICT v_unauthorized_team FROM public.erp_team_members WHERE name='Editor team';
  BEGIN
   INSERT INTO public.erp_team_costs(tenant_id,team_member_id,cost_per_hour_cents) VALUES
    ('ee000000-0000-4000-8000-000000000001',v_unauthorized_team,1);
   RAISE EXCEPTION 'cost insert allowed to non-finance actor %',v_actor;
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE public.erp_team_costs SET cost_per_hour_cents=1 WHERE team_member_id='ee000000-0000-4000-8000-000000000031';
  GET DIAGNOSTICS v_changed=ROW_COUNT;
  IF v_changed<>0 THEN RAISE EXCEPTION 'cost update allowed to non-finance actor %',v_actor; END IF;
 END LOOP;
END $$;
SET LOCAL "request.jwt.claims" = '{"sub":"ee000000-0000-4000-8000-000000000014","role":"authenticated"}';
DO $$
DECLARE v_team uuid; v_changed integer;
BEGIN
 IF EXISTS(SELECT 1 FROM public.erp_team_costs) THEN RAISE EXCEPTION 'foreign owner read A costs'; END IF;
 UPDATE public.erp_team_costs SET cost_per_hour_cents=1 WHERE team_member_id='ee000000-0000-4000-8000-000000000031';
 GET DIAGNOSTICS v_changed=ROW_COUNT;
 IF v_changed<>0 THEN RAISE EXCEPTION 'foreign owner updated A cost'; END IF;
 BEGIN
  INSERT INTO public.erp_team_costs(tenant_id,team_member_id,cost_per_hour_cents) VALUES
   ('ee000000-0000-4000-8000-000000000001','ee000000-0000-4000-8000-000000000031',1);
  RAISE EXCEPTION 'foreign owner inserted A cost';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 -- RLS permits a B owner to write B, but the composite FK must reject an A team.
 BEGIN
  INSERT INTO public.erp_team_costs(tenant_id,team_member_id,cost_per_hour_cents) VALUES
   ('ee000000-0000-4000-8000-000000000002','ee000000-0000-4000-8000-000000000031',1);
  RAISE EXCEPTION 'cross-tenant team cost foreign key allowed';
 EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 INSERT INTO public.erp_team_members(tenant_id,name,weekly_minutes) VALUES
  ('ee000000-0000-4000-8000-000000000002','B batch team',2400) RETURNING id INTO v_team;
 INSERT INTO public.erp_team_costs(tenant_id,team_member_id,cost_per_hour_cents) VALUES
  ('ee000000-0000-4000-8000-000000000002',v_team,5100);
 IF (SELECT count(*) FROM public.erp_team_costs)<>1 OR NOT EXISTS(
  SELECT 1 FROM public.erp_team_costs WHERE team_member_id=v_team AND cost_per_hour_cents=5100
 ) THEN RAISE EXCEPTION 'B cost access scope wrong'; END IF;
END $$;
SET LOCAL "request.jwt.claims" = '{"sub":"ee000000-0000-4000-8000-000000000011","role":"authenticated"}';
DO $$ BEGIN
 IF (SELECT count(*) FROM public.erp_team_costs)<>1 OR NOT EXISTS(
  SELECT 1 FROM public.erp_team_costs WHERE team_member_id='ee000000-0000-4000-8000-000000000031' AND cost_per_hour_cents=4300
 ) THEN RAISE EXCEPTION 'A cost isolation or integrity failed'; END IF;
END $$;

-- The cap is fail-closed, not a silently incomplete draft. Use B so the
-- existing A draft/containment checks retain the same expected row counts.
SET LOCAL "request.jwt.claims" = '{"sub":"ee000000-0000-4000-8000-000000000014","role":"authenticated"}';
DO $$
DECLARE v_customer uuid; v_team uuid; v_ok uuid; v_large uuid; v_draft uuid;
BEGIN
 SELECT id INTO STRICT v_customer FROM public.erp_customers WHERE name='B customer';
 SELECT id INTO STRICT v_team FROM public.erp_team_members WHERE name='B batch team';
 INSERT INTO public.erp_projects(tenant_id,customer_id,name,hourly_rate_cents) VALUES
  ('ee000000-0000-4000-8000-000000000002',v_customer,'B exact cap',60) RETURNING id INTO v_ok;
 INSERT INTO public.erp_projects(tenant_id,customer_id,name,hourly_rate_cents) VALUES
  ('ee000000-0000-4000-8000-000000000002',v_customer,'B exceeds cap',60) RETURNING id INTO v_large;
 INSERT INTO public.erp_time_entries(tenant_id,project_id,team_member_id,work_date,minutes,description)
 SELECT 'ee000000-0000-4000-8000-000000000002'::uuid,v_ok,v_team,'2026-12-03'::date,1,'Exact-capped entry '||g FROM generate_series(1,1000) g;
 INSERT INTO public.erp_time_entries(tenant_id,project_id,team_member_id,work_date,minutes,description)
 SELECT 'ee000000-0000-4000-8000-000000000002'::uuid,v_large,v_team,'2026-12-03'::date,1,'Over-cap entry '||g FROM generate_series(1,1001) g;
 -- Confirm rejection before testing valid boundary; the original LIMIT 1000
 -- silently created a draft here, so this assertion would fail on that code.
 BEGIN
  PERFORM public.erp_create_invoice_draft(v_large,'ee000000-0000-4000-8000-000000000061');
  RAISE EXCEPTION 'over-cap request created a partial invoice draft';
 EXCEPTION WHEN invalid_parameter_value THEN
  IF SQLERRM <> 'invoice draft exceeds 1000 unreserved time entries' THEN RAISE; END IF;
 END;
 IF EXISTS(SELECT 1 FROM public.erp_invoice_drafts WHERE project_id=v_large)
  OR (SELECT count(*) FROM public.erp_time_entries WHERE project_id=v_large AND reserved_draft_id IS NULL)<>1001
 THEN RAISE EXCEPTION 'rejected batch left draft or time reservations'; END IF;
 v_draft:=public.erp_create_invoice_draft(v_ok,'ee000000-0000-4000-8000-000000000062');
 IF (SELECT net_cents FROM public.erp_invoice_drafts WHERE id=v_draft) IS DISTINCT FROM 1000::bigint
  OR (SELECT count(*) FROM public.erp_invoice_draft_lines WHERE draft_id=v_draft)<>1000
  OR (SELECT count(*) FROM public.erp_time_entries WHERE project_id=v_ok AND reserved_draft_id=v_draft)<>1000
 THEN RAISE EXCEPTION 'exact batch cap did not create a complete draft'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE anon;
SET LOCAL "request.jwt.claims" = '{"role":"anon"}';
DO $$ BEGIN
 BEGIN
  PERFORM 1 FROM public.erp_customers;
  RAISE EXCEPTION 'anon select allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM 1 FROM public.erp_team_costs;
  RAISE EXCEPTION 'anon team cost read allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  INSERT INTO public.erp_team_costs(tenant_id,team_member_id,cost_per_hour_cents) VALUES
   ('ee000000-0000-4000-8000-000000000001','ee000000-0000-4000-8000-000000000031',1);
  RAISE EXCEPTION 'anon team cost insert allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.erp_create_invoice_draft('ee000000-0000-4000-8000-000000000041','ee000000-0000-4000-8000-000000000051');
  RAISE EXCEPTION 'anon RPC allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SELECT 'ERP_SQL_ACCEPTANCE_OK';
