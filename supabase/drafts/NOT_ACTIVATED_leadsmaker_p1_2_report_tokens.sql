-- P1.2 inactive candidate. Apply only after P1.1 in isolated test DB.
BEGIN;
CREATE TABLE public.leadsmaker_report_tokens (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL, company_id uuid NOT NULL, audit_id uuid NOT NULL,
 token_hash text NOT NULL UNIQUE CHECK(token_hash ~ '^[0-9a-f]{64}$'),
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT now()+interval '14 days',
 revoked_at timestamptz,
 max_views integer NOT NULL DEFAULT 50 CHECK(max_views BETWEEN 1 AND 1000),
 view_count integer NOT NULL DEFAULT 0 CHECK(view_count BETWEEN 0 AND max_views),
 CHECK(expires_at > created_at),
 FOREIGN KEY(tenant_id,company_id,audit_id) REFERENCES public.leadsmaker_audits(tenant_id,company_id,id) ON DELETE RESTRICT
);
ALTER TABLE public.leadsmaker_report_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leadsmaker_report_tokens FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.leadsmaker_report_tokens FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT(id,tenant_id,company_id,audit_id,created_at,expires_at,revoked_at,max_views,view_count) ON public.leadsmaker_report_tokens TO authenticated;
CREATE POLICY lm_tokens_read ON public.leadsmaker_report_tokens FOR SELECT TO authenticated USING(public.leadsmaker_has_entitlement(tenant_id));
-- Service-only entry points; edge caller must authenticate issuance/revocation.
CREATE FUNCTION public.leadsmaker_create_report_token(p_tenant uuid,p_company uuid,p_audit uuid,p_actor uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_token text;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.memberships m WHERE m.tenant_id=p_tenant AND m.user_id=p_actor AND m.role IN ('owner','admin','editor')) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.tenant_entitlements(p_tenant) e WHERE e.key='leadsmaker.access' AND e.kind='boolean' AND (e.value=-1 OR e.value>0)) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.leadsmaker_audits a JOIN public.leadsmaker_companies c ON (c.tenant_id,c.id)=(a.tenant_id,a.company_id) WHERE (a.tenant_id,a.company_id,a.id)=(p_tenant,p_company,p_audit) AND a.scan_status='completed' AND c.deleted_at IS NULL AND c.retention_until>now()) THEN RAISE EXCEPTION 'report unavailable'; END IF;
 v_token:=encode(extensions.gen_random_bytes(32),'hex');
 INSERT INTO public.leadsmaker_report_tokens(tenant_id,company_id,audit_id,token_hash) VALUES(p_tenant,p_company,p_audit,encode(extensions.digest(v_token,'sha256'),'hex'));
 RETURN v_token;
END $$;
CREATE FUNCTION public.leadsmaker_consume_report_token(p_token text)
RETURNS TABLE(tenant_id uuid,company_id uuid,audit_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$' THEN RETURN; END IF;
 RETURN QUERY UPDATE public.leadsmaker_report_tokens t SET view_count=t.view_count+1
 WHERE t.token_hash=encode(extensions.digest(p_token,'sha256'),'hex') AND t.revoked_at IS NULL AND t.expires_at>clock_timestamp() AND t.view_count<t.max_views
 AND EXISTS(SELECT 1 FROM public.leadsmaker_companies c WHERE (c.tenant_id,c.id)=(t.tenant_id,t.company_id) AND c.deleted_at IS NULL AND c.retention_until>now())
 AND EXISTS(SELECT 1 FROM public.tenant_entitlements(t.tenant_id) e WHERE e.key='leadsmaker.access' AND e.kind='boolean' AND (e.value=-1 OR e.value>0))
 RETURNING t.tenant_id,t.company_id,t.audit_id;
END $$;
CREATE FUNCTION public.leadsmaker_revoke_report_token(p_tenant uuid,p_id uuid,p_actor uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.memberships m WHERE m.tenant_id=p_tenant AND m.user_id=p_actor AND m.role IN ('owner','admin','editor')) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 UPDATE public.leadsmaker_report_tokens SET revoked_at=now() WHERE tenant_id=p_tenant AND id=p_id AND revoked_at IS NULL;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.leadsmaker_create_report_token(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.leadsmaker_create_report_token(uuid,uuid,uuid,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.leadsmaker_consume_report_token(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.leadsmaker_consume_report_token(text) TO service_role;
REVOKE ALL ON FUNCTION public.leadsmaker_revoke_report_token(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.leadsmaker_revoke_report_token(uuid,uuid,uuid) TO service_role;
-- BLOCKED until verified: pgcrypto schema, definer owner and entitlement caller semantics.
-- No public endpoint, no token issuance in production. Edge must derive actor from verified JWT,
-- redact tokens from logs, rate-limit, return only sanitized report, and emit governance events.
COMMIT;
