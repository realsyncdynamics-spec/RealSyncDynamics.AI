-- Emergency containment only; no data deletion, no destructive DROP.
-- Requires explicit production incident/rollback approval. Stop/revert customer
-- route first to avoid misleading failures. Data remains for audit/recovery.
-- Re-enable by reviewed, append-only corrective migration, not ad-hoc grants.
BEGIN;
REVOKE EXECUTE ON FUNCTION public.erp_create_invoice_draft(uuid,uuid) FROM PUBLIC,anon,authenticated;
REVOKE EXECUTE ON FUNCTION erp_internal.create_invoice_draft(uuid,uuid) FROM PUBLIC,anon,authenticated;
REVOKE EXECUTE ON FUNCTION public.erp_get_invoice_draft_review(uuid) FROM PUBLIC,anon,authenticated;
REVOKE EXECUTE ON FUNCTION erp_internal.get_invoice_draft_review(uuid) FROM PUBLIC,anon,authenticated;
REVOKE USAGE ON SCHEMA erp_internal FROM PUBLIC,anon,authenticated;
REVOKE ALL ON TABLE public.erp_customers,public.erp_team_members,public.erp_team_costs,public.erp_projects,public.erp_time_entries,public.erp_invoice_drafts,public.erp_invoice_draft_lines FROM PUBLIC,anon,authenticated;
-- Table-level REVOKE does not remove independent column grants. Remove every
-- existing column privilege on the seven ERP tables, including future columns,
-- without dropping tables, rows or constraints.
DO $$
DECLARE t text; cols text;
BEGIN
  FOREACH t IN ARRAY ARRAY['erp_customers','erp_team_members','erp_team_costs','erp_projects',
    'erp_time_entries','erp_invoice_drafts','erp_invoice_draft_lines']
  LOOP
    SELECT string_agg(quote_ident(attname), ', ' ORDER BY attnum) INTO cols
      FROM pg_attribute
      WHERE attrelid=format('public.%I',t)::regclass AND attnum>0 AND NOT attisdropped;
    EXECUTE format('REVOKE ALL PRIVILEGES (%s) ON TABLE public.%I FROM PUBLIC, anon, authenticated',cols,t);
  END LOOP;
END $$;
COMMIT;
