-- Rollback zu 20261207153000_website_projects_guard_publish_columns.sql
--
-- NICHT OHNE FREIGABE VON DOMINIK ANWENDEN. Stellt die Luecke wieder her:
-- danach koennen Mandantenmitglieder status/deployment_url wieder frei setzen.
-- Entfernt nur Trigger und Funktion; Daten und Policies bleiben unberuehrt.

DROP TRIGGER IF EXISTS website_projects_guard_publish_columns ON public.website_projects;
DROP FUNCTION IF EXISTS public.tg_website_projects_guard_publish_columns();
