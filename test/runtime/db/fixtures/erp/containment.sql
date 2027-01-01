-- Synthetic ERP rows and containment are contained in the test's outer transaction.
-- Verify all seven tables lose both table-level and column-level browser grants,
-- while privileged access still sees the previously generated draft and customers.
DO $$
DECLARE t text; r text; privilege_name text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    FOREACH t IN ARRAY ARRAY['erp_customers','erp_team_members','erp_team_costs','erp_projects',
      'erp_time_entries','erp_invoice_drafts','erp_invoice_draft_lines'] LOOP
      FOREACH privilege_name IN ARRAY ARRAY['SELECT','INSERT','UPDATE','REFERENCES'] LOOP
        IF has_any_column_privilege(r,format('public.%I',t),privilege_name) THEN
          RAISE EXCEPTION 'ERP containment left % column/table privilege on % for %',privilege_name,t,r;
        END IF;
      END LOOP;
      FOREACH privilege_name IN ARRAY ARRAY['DELETE','TRUNCATE','TRIGGER'] LOOP
        IF has_table_privilege(r,format('public.%I',t),privilege_name) THEN
          RAISE EXCEPTION 'ERP containment left % table privilege on % for %',privilege_name,t,r;
        END IF;
      END LOOP;
    END LOOP;
    IF has_function_privilege(r,'public.erp_create_invoice_draft(uuid,uuid)','EXECUTE') OR
       has_function_privilege(r,'erp_internal.create_invoice_draft(uuid,uuid)','EXECUTE') OR
       has_function_privilege(r,'public.erp_get_invoice_draft_review(uuid)','EXECUTE') OR
       has_function_privilege(r,'erp_internal.get_invoice_draft_review(uuid)','EXECUTE') THEN
      RAISE EXCEPTION 'ERP containment left draft RPC access for %',r;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM public.erp_customers WHERE tenant_id='ee000000-0000-4000-8000-000000000001')<>3 OR
     (SELECT count(*) FROM public.erp_invoice_drafts WHERE tenant_id='ee000000-0000-4000-8000-000000000001')<>1 THEN
    RAISE EXCEPTION 'ERP containment modified or lost data';
  END IF;
END $$;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"ee000000-0000-4000-8000-000000000011","role":"authenticated"}';
DO $$ BEGIN
  BEGIN
    INSERT INTO public.erp_customers(tenant_id,name) VALUES ('ee000000-0000-4000-8000-000000000001','Blocked customer');
    RAISE EXCEPTION 'ERP containment allowed direct customer INSERT';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE public.erp_customers SET status='customer' WHERE id='ee000000-0000-4000-8000-000000000021';
    RAISE EXCEPTION 'ERP containment allowed direct customer UPDATE';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.erp_create_invoice_draft('ee000000-0000-4000-8000-000000000041','ee000000-0000-4000-8000-000000000051');
    RAISE EXCEPTION 'ERP containment allowed direct draft RPC';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM 1 FROM public.erp_get_invoice_draft_review(current_setting('erp_test.draft_id')::uuid);
    RAISE EXCEPTION 'ERP containment allowed review RPC';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SELECT 'ERP_SQL_CONTAINMENT_OK';
