-- Rollback AP-GS-04a (Kunden-Wissensspeicher).
-- NICHT OHNE FREIGABE ausführen (AGENTS.md → Freigaben).
--
-- Wirkung: Entfernt alle Objekte aus 20261213120000_tenant_knowledge_base.sql.
--   * ACHTUNG DATENVERLUST: `tenant_knowledge_documents` und
--     `tenant_knowledge_chunks` werden mit Inhalt gelöscht. Vorher die
--     Dokumente der Mandanten exportieren (Markdown aus den Chunks).
--   * Bestehende Objekte sind nicht betroffen (die Migration ist additiv).
-- Idempotent.

BEGIN;

DROP FUNCTION IF EXISTS public.search_tenant_knowledge(UUID, TEXT, INTEGER);
DROP FUNCTION IF EXISTS public.delete_tenant_knowledge_document(UUID);
DROP FUNCTION IF EXISTS public.import_tenant_knowledge_document(UUID, TEXT, TEXT, TEXT, INTEGER, JSONB);

-- Policies, Indizes und Grants fallen mit den Tabellen; Chunks zuerst (FK).
DROP TABLE IF EXISTS public.tenant_knowledge_chunks;
DROP TABLE IF EXISTS public.tenant_knowledge_documents;

COMMIT;
