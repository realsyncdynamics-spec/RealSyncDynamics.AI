-- Emergency containment only; no data deletion, no destructive DROP.
-- Requires explicit production incident/rollback approval. Stop/revert customer
-- route first to avoid misleading failures. Data remains for audit/recovery.
-- Re-enable by reviewed, append-only corrective migration, not ad-hoc grants.
BEGIN;
REVOKE EXECUTE ON FUNCTION public.erp_create_invoice_draft(uuid,uuid) FROM PUBLIC,anon,authenticated;
REVOKE EXECUTE ON FUNCTION erp_internal.create_invoice_draft(uuid,uuid) FROM PUBLIC,anon,authenticated;
REVOKE USAGE ON SCHEMA erp_internal FROM PUBLIC,anon,authenticated;
REVOKE ALL ON TABLE public.erp_customers,public.erp_team_members,public.erp_team_costs,public.erp_projects,public.erp_time_entries,public.erp_invoice_drafts,public.erp_invoice_draft_lines FROM PUBLIC,anon,authenticated;
COMMIT;
