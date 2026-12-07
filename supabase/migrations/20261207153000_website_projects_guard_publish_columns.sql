-- website_projects: Veroeffentlichungsspalten nur serverseitig schreibbar.
--
-- NICHT OHNE FREIGABE VON DOMINIK ANWENDEN (Migration, Produktionswirkung).
--
-- Befund (Sicherheitspruefung zu PR #2599):
--   Die Policy "website_projects_tenant_update" (20260924033000) erlaubt jedem
--   Mandantenmitglied (public.is_tenant_member) ein UPDATE ohne
--   Spalteneinschraenkung. Ein Mitglied mit beliebiger Rolle kann damit
--   `deployment_url` frei setzen und `status = 'live'` eintragen, ohne dass
--   eine Veroeffentlichung ueber siteos/publish-production stattfand. Ueber
--   die INSERT-Policy laesst sich ein Projekt ebenso direkt als 'live' anlegen.
--   Dasselbe gilt fuer die Publish-Nachweise in `configuration.siteos_*`
--   (siteos_last_preview, siteos_cloudflare_project_name, ...), die
--   publish-production als Vorbedingung liest.
--
-- Bestand der Schreibpfade (Stand origin/main):
--   service_role (Edge Functions):
--     siteos/handlers/publish-production  status='live', deployment_url,
--                                         last_deployed_at, cloudflare_project_id,
--                                         configuration.siteos_*
--     siteos/handlers/publish-preview     status='preview', preview_url,
--                                         cloudflare_project_id, configuration.siteos_*
--     siteos/handlers/project-bind        INSERT status='draft', configuration.siteos_*
--     website-operations-agent            INSERT status='draft'; UPDATE status='preview'
--     cloudflare-deployer                 cloudflare_project_id, configuration
--   authenticated (Browser):
--     src/features/website-operations/TenantCustomDomainPanel.tsx
--                                         nur INSERT (tenant_id, name, industry,
--                                         status='draft'); kein UPDATE.
--   Kein Trigger und keine RPC in den Migrationen schreibt diese Tabelle.
--
-- Loesung: BEFORE INSERT OR UPDATE-Trigger statt REVOKE. Die RLS-Policies
-- bleiben unveraendert, Inhaltsspalten (name, description, company_info,
-- services, configuration ohne siteos_*) bleiben fuer Mitglieder schreibbar.
-- Fuer jede Rolle ausser service_role / postgres / supabase_admin gilt:
--   INSERT  status muss 'draft' sein; Veroeffentlichungs- und
--           Compliance-Spalten muessen leer sein; keine configuration.siteos_*.
--   UPDATE  tenant_id, Veroeffentlichungs- und Compliance-Spalten sowie
--           configuration.siteos_* bleiben unveraendert.
-- Verstoss -> Fehler 42501 (insufficient_privilege), die Anweisung bricht ab.
-- Fail-closed: Erlaubt ist nur eine feste Liste von Server-Rollen; jede
-- andere Rolle (authenticated, anon, unbekannt) wird geprueft.
--
-- Additiv: neue Funktion, neuer Trigger. Keine Daten, Spalten oder Policies
-- werden geaendert oder geloescht. Rollback: supabase/rollback/<diese Datei>.

CREATE OR REPLACE FUNCTION public.tg_website_projects_guard_publish_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  -- Spalten, die nur serverseitig gesetzt werden. Zugriff ueber to_jsonb(),
  -- damit eine auf einer Umgebung fehlende Spalte (last_successful_deployment
  -- kommt aus einer spaeteren Migration) nicht zum Fehler fuehrt.
  v_cols CONSTANT text[] := ARRAY[
    'status',
    'deployment_url',
    'preview_url',
    'cloudflare_project_id',
    'cloudflare_r2_bucket',
    'last_deployed_at',
    'last_successful_deployment',
    'compliance_score',
    'compliance_last_checked_at',
    'compliance_findings'
  ];
  v_new jsonb := to_jsonb(NEW);
  v_old jsonb;
  v_col text;
  v_new_siteos jsonb;
  v_old_siteos jsonb;
BEGIN
  IF current_user IN ('service_role', 'postgres', 'supabase_admin') THEN
    RETURN NEW;
  END IF;

  v_new_siteos := CASE
    WHEN jsonb_typeof(NEW.configuration) = 'object' THEN (
      SELECT coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
        FROM jsonb_each(NEW.configuration) AS e
       WHERE e.key LIKE 'siteos\_%'
    )
    ELSE NULL
  END;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status IS DISTINCT FROM 'draft' THEN
      RAISE EXCEPTION 'website_projects.status: neue Projekte duerfen nur als draft angelegt werden'
        USING ERRCODE = '42501',
              HINT = 'Vorschau und Veroeffentlichung laufen ueber siteos/publish-preview bzw. siteos/publish-production.';
    END IF;

    FOREACH v_col IN ARRAY v_cols LOOP
      CONTINUE WHEN v_col = 'status';
      IF v_new ? v_col
         AND v_new -> v_col IS DISTINCT FROM 'null'::jsonb
         AND NOT (v_col = 'compliance_findings' AND v_new -> v_col = '[]'::jsonb) THEN
        RAISE EXCEPTION 'website_projects.%: nur serverseitig schreibbar', v_col
          USING ERRCODE = '42501',
                HINT = 'Diese Spalte setzt ausschliesslich eine Edge Function mit service_role.';
      END IF;
    END LOOP;

    IF v_new_siteos IS DISTINCT FROM '{}'::jsonb
       AND jsonb_typeof(NEW.configuration) = 'object' THEN
      RAISE EXCEPTION 'website_projects.configuration.siteos_*: nur serverseitig schreibbar'
        USING ERRCODE = '42501',
              HINT = 'SiteOS-Bindung und Publish-Nachweise setzt ausschliesslich siteos (service_role).';
    END IF;

    RETURN NEW;
  END IF;

  -- UPDATE
  v_old := to_jsonb(OLD);

  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id THEN
    RAISE EXCEPTION 'website_projects.tenant_id: darf nicht geaendert werden'
      USING ERRCODE = '42501';
  END IF;

  FOREACH v_col IN ARRAY v_cols LOOP
    IF v_new -> v_col IS DISTINCT FROM v_old -> v_col THEN
      RAISE EXCEPTION 'website_projects.%: nur serverseitig schreibbar', v_col
        USING ERRCODE = '42501',
              HINT = 'Diese Spalte setzt ausschliesslich eine Edge Function mit service_role.';
    END IF;
  END LOOP;

  v_old_siteos := CASE
    WHEN jsonb_typeof(OLD.configuration) = 'object' THEN (
      SELECT coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
        FROM jsonb_each(OLD.configuration) AS e
       WHERE e.key LIKE 'siteos\_%'
    )
    ELSE NULL
  END;

  -- Ist configuration kein Objekt mehr, ist v_new_siteos NULL und weicht
  -- von jedem Objekt-Altwert ab -> abgelehnt (fail-closed).
  IF v_new_siteos IS DISTINCT FROM v_old_siteos THEN
    RAISE EXCEPTION 'website_projects.configuration.siteos_*: nur serverseitig schreibbar'
      USING ERRCODE = '42501',
            HINT = 'SiteOS-Bindung und Publish-Nachweise setzt ausschliesslich siteos (service_role).';
  END IF;

  RETURN NEW;
END;
$fn$;

COMMENT ON FUNCTION public.tg_website_projects_guard_publish_columns() IS
  'Lehnt fuer Nicht-Server-Rollen Aenderungen an Veroeffentlichungs-/Compliance-Spalten, tenant_id und configuration.siteos_* von website_projects ab (42501).';

-- Triggerfunktionen werden beim Feuern nicht auf EXECUTE geprueft; ein
-- direkter Aufruf ist ohnehin nicht moeglich. Rechte trotzdem eng halten.
REVOKE ALL ON FUNCTION public.tg_website_projects_guard_publish_columns() FROM PUBLIC;
DO $grants$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION public.tg_website_projects_guard_publish_columns() FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION public.tg_website_projects_guard_publish_columns() FROM authenticated;
  END IF;
END
$grants$;

DROP TRIGGER IF EXISTS website_projects_guard_publish_columns ON public.website_projects;
CREATE TRIGGER website_projects_guard_publish_columns
  BEFORE INSERT OR UPDATE ON public.website_projects
  FOR EACH ROW EXECUTE FUNCTION public.tg_website_projects_guard_publish_columns();
