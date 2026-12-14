-- Rollback zu 20261207090000_workspace_tasks_context_handoffs.sql
--
-- Nur mit Owner-Einzel-Freigabe. Löscht Aufgaben-Tabs und Übergabe-Nachweise
-- unwiderruflich — vorher exportieren, falls Daten vorhanden sind.

BEGIN;

DROP FUNCTION IF EXISTS public.create_context_handoff(uuid, text, text[], boolean);
DROP TABLE IF EXISTS public.context_handoffs;
DROP FUNCTION IF EXISTS public.context_handoffs_append_only();
DROP TABLE IF EXISTS public.workspace_tasks;
DROP FUNCTION IF EXISTS public.workspace_tasks_guard();
DROP FUNCTION IF EXISTS public.workspace_handoff_allowed_fields(text, text);
DROP FUNCTION IF EXISTS public.workspace_product_entitlement_key(text);

COMMIT;
