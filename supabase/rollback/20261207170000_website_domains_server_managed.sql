-- Rollback zu 20261207170000_website_domains_server_managed.sql
--
-- NICHT OHNE FREIGABE VON DOMINIK ANWENDEN. Stellt die Luecke wieder her:
-- danach koennen Mandantenmitglieder Status, Zuordnung und Domains in
-- website_domains wieder direkt schreiben. Vorher die Edge Functions
-- site-inbox und website-domain-manager auf den Stand vor P1-03 bringen —
-- site-inbox ruft site_verified_custom_domains() auf.
--
-- Entfernt nur Trigger und Funktionen. Die neuen Spalten
-- (cloudflare_pages_project, cloudflare_domain_id, status_message) bleiben
-- bewusst stehen: Sie loeschen hiesse Daten loeschen. Falls wirklich
-- gewuenscht, separat und mit eigener Freigabe:
--   ALTER TABLE public.website_domains
--     DROP COLUMN IF EXISTS cloudflare_pages_project,
--     DROP COLUMN IF EXISTS cloudflare_domain_id,
--     DROP COLUMN IF EXISTS status_message;

DROP FUNCTION IF EXISTS public.site_verified_custom_domains(uuid);
DROP TRIGGER IF EXISTS website_domains_tenant_matches_project ON public.website_domains;
DROP FUNCTION IF EXISTS public.tg_website_domains_tenant_matches_project();
DROP TRIGGER IF EXISTS website_domains_server_only ON public.website_domains;
DROP FUNCTION IF EXISTS public.tg_website_domains_server_only();
