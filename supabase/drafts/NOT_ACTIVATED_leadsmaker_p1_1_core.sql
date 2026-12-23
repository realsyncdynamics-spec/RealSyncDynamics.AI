-- P1.1 candidate; not an active migration. Validate in isolated DB before promotion.
BEGIN;
CREATE FUNCTION public.leadsmaker_has_entitlement(p_tenant_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog, public AS $$
 SELECT public.is_tenant_member(p_tenant_id) AND EXISTS (
 SELECT 1 FROM public.tenant_entitlements(p_tenant_id) e
 WHERE e.key = 'leadsmaker.access' AND e.kind = 'boolean' AND (e.value = -1 OR e.value > 0));
$$;
REVOKE ALL ON FUNCTION public.leadsmaker_has_entitlement(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.leadsmaker_has_entitlement(uuid) TO authenticated;
CREATE TABLE public.leadsmaker_companies (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
 company_name text NOT NULL CHECK (length(btrim(company_name)) > 0),
 industry text, region text, city text, website_url text, normalized_domain text,
 has_website boolean NOT NULL DEFAULT false,
 pipeline_status text NOT NULL DEFAULT 'new' CHECK (pipeline_status IN ('new','audited','scored','demo_ready','approved','contacted','offer_sent','won','lost','suppressed')),
 source_legal_basis text NOT NULL CHECK (source_legal_basis IN ('public_business_data_legitimate_interest','inbound_user_submission','explicit_import_consent','existing_customer_list','manual_research','unverified')),
 source_ref text, retention_until timestamptz NOT NULL DEFAULT (now()+interval '24 months'),
 created_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
 UNIQUE (tenant_id,id)
);
CREATE UNIQUE INDEX lm_companies_domain ON public.leadsmaker_companies(tenant_id,normalized_domain) WHERE normalized_domain IS NOT NULL AND deleted_at IS NULL;
CREATE TABLE public.leadsmaker_contacts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL,
 company_id uuid NOT NULL, full_name text, role_title text, email text, phone text,
 is_primary boolean NOT NULL DEFAULT false, do_not_contact boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
 UNIQUE (tenant_id,company_id,id),
 FOREIGN KEY (tenant_id,company_id) REFERENCES public.leadsmaker_companies(tenant_id,id) ON DELETE RESTRICT
);
CREATE TABLE public.leadsmaker_audits (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, company_id uuid NOT NULL,
 target_url text NOT NULL, final_url text,
 scan_status text NOT NULL DEFAULT 'queued' CHECK (scan_status IN ('queued','running','completed','timeout','unreachable','ssrf_rejected','blocked')),
 scanner_version text, http_status integer, tls_valid boolean, tls_issuer text, tls_expires_at timestamptz,
 cms_detected text, cms_version text, started_at timestamptz, completed_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (tenant_id,company_id,id),
 FOREIGN KEY (tenant_id,company_id) REFERENCES public.leadsmaker_companies(tenant_id,id) ON DELETE RESTRICT
);
ALTER TABLE public.leadsmaker_companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leadsmaker_companies FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.leadsmaker_companies FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.leadsmaker_companies TO authenticated;
CREATE POLICY lm_companies_select ON public.leadsmaker_companies FOR SELECT TO authenticated USING (public.leadsmaker_has_entitlement(tenant_id));
CREATE POLICY lm_companies_insert ON public.leadsmaker_companies FOR INSERT TO authenticated WITH CHECK (public.is_tenant_writer(tenant_id) AND public.leadsmaker_has_entitlement(tenant_id));

ALTER TABLE public.leadsmaker_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leadsmaker_contacts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.leadsmaker_contacts FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.leadsmaker_contacts TO authenticated;
CREATE POLICY lm_contacts_select ON public.leadsmaker_contacts FOR SELECT TO authenticated USING (public.leadsmaker_has_entitlement(tenant_id));
CREATE POLICY lm_contacts_insert ON public.leadsmaker_contacts FOR INSERT TO authenticated WITH CHECK (public.is_tenant_writer(tenant_id) AND public.leadsmaker_has_entitlement(tenant_id));

ALTER TABLE public.leadsmaker_audits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leadsmaker_audits FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.leadsmaker_audits FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.leadsmaker_audits TO authenticated;
CREATE POLICY lm_audits_select ON public.leadsmaker_audits FOR SELECT TO authenticated USING (public.leadsmaker_has_entitlement(tenant_id));
CREATE POLICY lm_audits_insert ON public.leadsmaker_audits FOR INSERT TO authenticated WITH CHECK (public.is_tenant_writer(tenant_id) AND public.leadsmaker_has_entitlement(tenant_id));

GRANT INSERT (tenant_id,company_name,industry,region,city,website_url,normalized_domain,has_website,source_legal_basis,source_ref) ON public.leadsmaker_companies TO authenticated;
GRANT UPDATE (company_name,industry,region,city,website_url,normalized_domain,has_website) ON public.leadsmaker_companies TO authenticated;
GRANT INSERT (tenant_id,company_id,full_name,role_title,email,phone,is_primary,do_not_contact) ON public.leadsmaker_contacts TO authenticated;
GRANT UPDATE (full_name,role_title,email,phone,is_primary) ON public.leadsmaker_contacts TO authenticated;
GRANT INSERT (tenant_id,company_id,target_url) ON public.leadsmaker_audits TO authenticated;
CREATE POLICY lm_companies_update ON public.leadsmaker_companies FOR UPDATE TO authenticated USING (public.is_tenant_writer(tenant_id) AND public.leadsmaker_has_entitlement(tenant_id)) WITH CHECK (public.is_tenant_writer(tenant_id) AND public.leadsmaker_has_entitlement(tenant_id));
CREATE POLICY lm_contacts_update ON public.leadsmaker_contacts FOR UPDATE TO authenticated USING (public.is_tenant_writer(tenant_id) AND public.leadsmaker_has_entitlement(tenant_id)) WITH CHECK (public.is_tenant_writer(tenant_id) AND public.leadsmaker_has_entitlement(tenant_id));
-- No service writer, dispatch, token or entitlement grant in this candidate.
-- Catalog registration, suppression RPC, retention, scanner authorization and tests remain required.
COMMIT;
