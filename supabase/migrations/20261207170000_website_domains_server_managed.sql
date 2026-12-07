-- website_domains: Kundendomains (P1-03) nur serverseitig schreibbar.
--
-- NICHT OHNE FREIGABE VON DOMINIK ANWENDEN (Migration, Produktionswirkung).
--
-- Befund (Bestandspruefung P1-03):
--   Die Policies "website_domains_tenant_insert/update/delete"
--   (20260924033000) erlauben jedem Mandantenmitglied (public.is_tenant_member)
--   INSERT, UPDATE und DELETE ohne Spalteneinschraenkung. Ein Mitglied mit
--   beliebiger Rolle kann damit direkt per PostgREST
--     * cloudflare_status = 'active', ssl_status = 'active' und
--       dns_validated_at setzen (Verifikation vortaeuschen),
--     * eine Domain einem anderen Projekt zuordnen (project_id/tenant_id),
--     * eine fremde Domain beanspruchen (domain ist UNIQUE) und so sperren.
--   Ab P1-03 entscheidet der Verifikationsstatus, auf welchen Hostnamen die
--   Anfragen-Inbox (site-inbox) Turnstile-Tokens und Weiterleitungen
--   akzeptiert. Er darf daher nur aus der Cloudflare-Antwort kommen.
--
-- Bestand der Schreibpfade (Stand dieses Branches):
--   service_role (Edge Functions):
--     website-domain-manager   INSERT/UPDATE/DELETE (Status aus Cloudflare)
--     cloudflare-deployer      INSERT (setup-domain, Altpfad)
--   authenticated (Browser):
--     src/features/website-operations/DomainManager.tsx  nur SELECT
--   Kein Trigger und keine RPC in den Migrationen schreibt diese Tabelle.
--
-- Loesung (Muster wie 20261207153000 / website_projects):
--   1. Neue Spalten (additiv): cloudflare_pages_project, cloudflare_domain_id,
--      status_message.
--   2. BEFORE INSERT OR UPDATE OR DELETE-Trigger: Fuer jede Rolle ausser
--      service_role / postgres / supabase_admin wird jede Schreiboperation mit
--      42501 abgelehnt (fail-closed). Lesen per RLS bleibt unveraendert.
--   3. BEFORE INSERT OR UPDATE-Trigger fuer ALLE Rollen: tenant_id muss zum
--      Mandanten des Projekts passen (auch service_role kann keine Domain
--      einem fremden Mandanten zuordnen).
--   4. public.site_verified_custom_domains(project) — nur service_role:
--      verifizierte Kundendomains eines Projekts fuer site-inbox.
--
-- Additiv: neue Spalten, Funktionen, Trigger. Keine Daten, Policies oder
-- bestehenden Spalten werden geaendert oder geloescht.
-- Rollback: supabase/rollback/20261207170000_website_domains_server_managed.sql

-- ─────────────────────────────────────────────────────────────────────
-- 1. Spalten
-- ─────────────────────────────────────────────────────────────────────

ALTER TABLE public.website_domains
  ADD COLUMN IF NOT EXISTS cloudflare_pages_project TEXT,
  ADD COLUMN IF NOT EXISTS cloudflare_domain_id TEXT,
  ADD COLUMN IF NOT EXISTS status_message TEXT;

COMMENT ON COLUMN public.website_domains.cloudflare_pages_project IS
  'P1-03: Cloudflare-Pages-Projekt, an dem die Domain haengt (aus website_projects.configuration.siteos_cloudflare_project_name). Nur serverseitig.';
COMMENT ON COLUMN public.website_domains.cloudflare_domain_id IS
  'P1-03: ID der Domain in der Cloudflare Pages Custom Domains API. Nur serverseitig.';
COMMENT ON COLUMN public.website_domains.status_message IS
  'P1-03: Letzte Fehlermeldung von Cloudflare (Verifikation/Zertifikat). Nur serverseitig.';

-- ─────────────────────────────────────────────────────────────────────
-- 2. Schreibsperre fuer Nicht-Server-Rollen
-- ─────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.tg_website_domains_server_only()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $fn$
BEGIN
  IF current_user IN ('service_role', 'postgres', 'supabase_admin') THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  RAISE EXCEPTION 'website_domains: nur serverseitig schreibbar (%)', TG_OP
    USING ERRCODE = '42501',
          HINT = 'Domains verwaltet ausschliesslich die Edge Function website-domain-manager (service_role); der Status kommt von Cloudflare.';
END;
$fn$;

COMMENT ON FUNCTION public.tg_website_domains_server_only() IS
  'P1-03: Lehnt INSERT/UPDATE/DELETE auf website_domains fuer Nicht-Server-Rollen ab (42501).';

REVOKE ALL ON FUNCTION public.tg_website_domains_server_only() FROM PUBLIC;

DROP TRIGGER IF EXISTS website_domains_server_only ON public.website_domains;
CREATE TRIGGER website_domains_server_only
  BEFORE INSERT OR UPDATE OR DELETE ON public.website_domains
  FOR EACH ROW EXECUTE FUNCTION public.tg_website_domains_server_only();

-- ─────────────────────────────────────────────────────────────────────
-- 3. Mandant der Domain = Mandant des Projekts (alle Rollen)
-- ─────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.tg_website_domains_tenant_matches_project()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  v_tenant uuid;
BEGIN
  SELECT p.tenant_id INTO v_tenant
    FROM public.website_projects p
   WHERE p.id = NEW.project_id;

  IF v_tenant IS NULL OR v_tenant IS DISTINCT FROM NEW.tenant_id THEN
    RAISE EXCEPTION 'website_domains.tenant_id passt nicht zum Mandanten des Projekts'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$fn$;

COMMENT ON FUNCTION public.tg_website_domains_tenant_matches_project() IS
  'P1-03: Erzwingt website_domains.tenant_id = website_projects.tenant_id (auch fuer service_role).';

REVOKE ALL ON FUNCTION public.tg_website_domains_tenant_matches_project() FROM PUBLIC;

DROP TRIGGER IF EXISTS website_domains_tenant_matches_project ON public.website_domains;
CREATE TRIGGER website_domains_tenant_matches_project
  BEFORE INSERT OR UPDATE OF tenant_id, project_id ON public.website_domains
  FOR EACH ROW EXECUTE FUNCTION public.tg_website_domains_tenant_matches_project();

-- ─────────────────────────────────────────────────────────────────────
-- 4. Verifizierte Kundendomains eines Projekts (nur service_role)
-- ─────────────────────────────────────────────────────────────────────

-- Verifiziert heisst: Cloudflare meldet die Domain als aktiv
-- (cloudflare_status = 'active' UND dns_validated_at gesetzt, beides nur
-- serverseitig schreibbar), die Domain ist aktiv, gehoert zum Mandanten des
-- Projekts und haengt am AKTUELLEN Pages-Projekt der Seite.
CREATE OR REPLACE FUNCTION public.site_verified_custom_domains(p_website_project_id uuid)
RETURNS TABLE (domain text)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $fn$
  SELECT lower(d.domain)::text
    FROM public.website_domains d
    JOIN public.website_projects p
      ON p.id = d.project_id AND p.tenant_id = d.tenant_id
   WHERE d.project_id = p_website_project_id
     AND d.domain_type = 'custom'
     AND d.is_active IS TRUE
     AND d.cloudflare_status = 'active'
     AND d.dns_validated_at IS NOT NULL
     AND d.cloudflare_pages_project IS NOT NULL
     AND d.cloudflare_pages_project = (p.configuration ->> 'siteos_cloudflare_project_name')
   ORDER BY 1;
$fn$;

COMMENT ON FUNCTION public.site_verified_custom_domains(uuid) IS
  'P1-03: Von Cloudflare verifizierte Kundendomains eines Projekts (site-inbox: Turnstile-Hostname, Weiterleitung). Nur service_role.';

REVOKE ALL ON FUNCTION public.site_verified_custom_domains(uuid) FROM PUBLIC;
DO $grants$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION public.tg_website_domains_server_only() FROM anon;
    REVOKE ALL ON FUNCTION public.tg_website_domains_tenant_matches_project() FROM anon;
    REVOKE ALL ON FUNCTION public.site_verified_custom_domains(uuid) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION public.tg_website_domains_server_only() FROM authenticated;
    REVOKE ALL ON FUNCTION public.tg_website_domains_tenant_matches_project() FROM authenticated;
    REVOKE ALL ON FUNCTION public.site_verified_custom_domains(uuid) FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.site_verified_custom_domains(uuid) TO service_role;
  END IF;
END
$grants$;
