-- AP-GS-04a: Kunden-Wissensspeicher (mandantenisoliert), Schritt 1 nur Volltext.
--
-- Zweck: Kunden legen eigene Markdown-Dokumente (Obsidian-kompatibel) ab;
-- SYNC kann später darin suchen. Getrennt von legal_* (Rechtsquellen,
-- service_role) und vom internen Unternehmens-Vault (Projektvorgabe 8).
--
-- Grundsätze:
--   - Mandant und Rolle kommen aus der Sitzung (auth.uid() über
--     is_tenant_member / is_tenant_writer), nie aus einer Annahme des Clients.
--   - Lesen: jedes Mitglied des Mandanten (RLS, FORCE).
--   - Schreiben nur über SECURITY-DEFINER-Funktionen mit Rollenprüfung;
--     authenticated hat auf den Tabellen nur SELECT.
--   - Kein Embedding in Schritt 1 (Entscheidung E-W2 offen); Suche über
--     deutschen tsvector (GIN).
--   - Löschen ist echtes Löschen (Betroffenenrechte), Chunks kaskadieren.
--   - Rein additiv: keine bestehende Tabelle wird geändert.
--
-- Abhängigkeiten: public.tenants, public.is_tenant_member, public.is_tenant_writer.

BEGIN;

CREATE TABLE IF NOT EXISTS public.tenant_knowledge_documents (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  title          text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 300),
  source_kind    text NOT NULL DEFAULT 'markdown_upload'
                   CHECK (source_kind IN ('markdown_upload', 'manual')),
  source_name    text NULL CHECK (source_name IS NULL OR char_length(source_name) <= 255),
  content_sha256 text NOT NULL CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  byte_size      integer NOT NULL CHECK (byte_size BETWEEN 1 AND 2097152),
  chunk_count    integer NOT NULL CHECK (chunk_count BETWEEN 1 AND 500),
  created_by     uuid NULL DEFAULT auth.uid(),
  created_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tenant_knowledge_documents_id_tenant_key UNIQUE (id, tenant_id),
  CONSTRAINT tenant_knowledge_documents_dedupe UNIQUE (tenant_id, content_sha256)
);

CREATE INDEX IF NOT EXISTS tenant_knowledge_documents_tenant_created_idx
  ON public.tenant_knowledge_documents (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.tenant_knowledge_chunks (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id  uuid NOT NULL,
  tenant_id    uuid NOT NULL,
  chunk_index  integer NOT NULL CHECK (chunk_index BETWEEN 0 AND 499),
  heading      text NULL CHECK (heading IS NULL OR char_length(heading) <= 300),
  content      text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 8000),
  tsv          tsvector GENERATED ALWAYS AS (
                 to_tsvector('german', coalesce(heading, '') || ' ' || content)
               ) STORED,
  -- Mandant des Chunks muss der des Dokuments sein (kein Mandanten-Mix).
  CONSTRAINT tenant_knowledge_chunks_document_fk
    FOREIGN KEY (document_id, tenant_id)
    REFERENCES public.tenant_knowledge_documents (id, tenant_id) ON DELETE CASCADE,
  CONSTRAINT tenant_knowledge_chunks_order UNIQUE (document_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS tenant_knowledge_chunks_tsv_idx
  ON public.tenant_knowledge_chunks USING gin (tsv);
CREATE INDEX IF NOT EXISTS tenant_knowledge_chunks_tenant_idx
  ON public.tenant_knowledge_chunks (tenant_id);

ALTER TABLE public.tenant_knowledge_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_knowledge_documents FORCE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_knowledge_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_knowledge_chunks FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_knowledge_documents_member_read ON public.tenant_knowledge_documents;
CREATE POLICY tenant_knowledge_documents_member_read ON public.tenant_knowledge_documents
  FOR SELECT TO authenticated USING (public.is_tenant_member(tenant_id));

DROP POLICY IF EXISTS tenant_knowledge_chunks_member_read ON public.tenant_knowledge_chunks;
CREATE POLICY tenant_knowledge_chunks_member_read ON public.tenant_knowledge_chunks
  FOR SELECT TO authenticated USING (public.is_tenant_member(tenant_id));

REVOKE ALL ON public.tenant_knowledge_documents FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.tenant_knowledge_chunks FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.tenant_knowledge_documents TO authenticated;
GRANT SELECT ON public.tenant_knowledge_chunks TO authenticated;

-- ── Import: ein Dokument mit seinen Abschnitten, atomar ─────────────
-- p_chunks: JSON-Array [{ "heading": text|null, "content": text }, ...]
-- (Zerlegung macht der Client/Server vorher; Reihenfolge = Array-Index).
CREATE OR REPLACE FUNCTION public.import_tenant_knowledge_document(
  p_tenant_id      uuid,
  p_title          text,
  p_source_name    text,
  p_content_sha256 text,
  p_byte_size      integer,
  p_chunks         jsonb
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_doc   uuid;
  v_count integer;
  v_docs  integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '28000';
  END IF;
  IF p_tenant_id IS NULL OR NOT public.is_tenant_writer(p_tenant_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_chunks IS NULL OR jsonb_typeof(p_chunks) <> 'array' THEN
    RAISE EXCEPTION 'chunks must be a json array' USING ERRCODE = '22023';
  END IF;
  v_count := jsonb_array_length(p_chunks);
  IF v_count < 1 OR v_count > 500 THEN
    RAISE EXCEPTION 'chunk count out of range' USING ERRCODE = '22023';
  END IF;

  -- Obergrenze je Mandant (Kosten/Missbrauch); Sperre gegen parallele Importe.
  PERFORM pg_advisory_xact_lock(hashtextextended('tkb:' || p_tenant_id::text, 0));
  SELECT count(*) INTO v_docs FROM public.tenant_knowledge_documents WHERE tenant_id = p_tenant_id;
  IF v_docs >= 1000 THEN
    RAISE EXCEPTION 'document limit reached' USING ERRCODE = '54000';
  END IF;

  INSERT INTO public.tenant_knowledge_documents
    (tenant_id, title, source_kind, source_name, content_sha256, byte_size, chunk_count, created_by)
  VALUES
    (p_tenant_id, btrim(p_title), 'markdown_upload', NULLIF(btrim(p_source_name), ''),
     lower(p_content_sha256), p_byte_size, v_count, auth.uid())
  RETURNING id INTO v_doc;

  INSERT INTO public.tenant_knowledge_chunks (document_id, tenant_id, chunk_index, heading, content)
  SELECT v_doc, p_tenant_id, (e.ord - 1)::integer,
         NULLIF(btrim(e.val ->> 'heading'), ''),
         e.val ->> 'content'
  FROM jsonb_array_elements(p_chunks) WITH ORDINALITY AS e(val, ord);

  RETURN v_doc;
END;
$$;

-- ── Löschen (Betroffenenrechte): Dokument samt Abschnitten ──────────
CREATE OR REPLACE FUNCTION public.delete_tenant_knowledge_document(p_document_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '28000';
  END IF;
  SELECT tenant_id INTO v_tenant FROM public.tenant_knowledge_documents WHERE id = p_document_id;
  -- Unbekannt und fremd sehen gleich aus (kein Existenz-Orakel).
  IF v_tenant IS NULL OR NOT public.is_tenant_writer(v_tenant) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.tenant_knowledge_documents WHERE id = p_document_id;
  RETURN true;
END;
$$;

-- ── Suche: SECURITY INVOKER, RLS entscheidet über die Sichtbarkeit ──
CREATE OR REPLACE FUNCTION public.search_tenant_knowledge(
  p_tenant_id uuid,
  p_query     text,
  p_limit     integer DEFAULT 8
) RETURNS TABLE (
  document_id uuid,
  title       text,
  chunk_index integer,
  heading     text,
  snippet     text,
  rank        real
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  WITH q AS (
    SELECT websearch_to_tsquery('german', left(coalesce(p_query, ''), 400)) AS tsq
  )
  SELECT c.document_id, d.title, c.chunk_index, c.heading,
         ts_headline('german', c.content, q.tsq,
                     'MaxWords=40, MinWords=15, ShortWord=3, MaxFragments=1') AS snippet,
         ts_rank(c.tsv, q.tsq) AS rank
  FROM public.tenant_knowledge_chunks c
  JOIN public.tenant_knowledge_documents d
    ON d.id = c.document_id AND d.tenant_id = c.tenant_id
  CROSS JOIN q
  WHERE c.tenant_id = p_tenant_id
    AND c.tsv @@ q.tsq
  ORDER BY rank DESC, c.document_id, c.chunk_index
  LIMIT greatest(1, least(coalesce(p_limit, 8), 20));
$$;

REVOKE ALL ON FUNCTION public.import_tenant_knowledge_document(uuid, text, text, text, integer, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_tenant_knowledge_document(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.search_tenant_knowledge(uuid, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.import_tenant_knowledge_document(uuid, text, text, text, integer, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_tenant_knowledge_document(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.search_tenant_knowledge(uuid, text, integer) TO authenticated;

COMMENT ON TABLE public.tenant_knowledge_documents IS
  'AP-GS-04a: Kunden-Wissensspeicher je Mandant (Markdown). Getrennt von legal_* und internem Vault. Schreiben nur über import_/delete_tenant_knowledge_document.';

COMMIT;
