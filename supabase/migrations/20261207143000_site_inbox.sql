-- P1-01: Anfragen-Inbox für SYNC Pages (Formulare veröffentlichter Seiten).
-- ADDITIV / NON-BREAKING. Zwei neue Tabellen + vier Funktionen, keine
-- Änderung an bestehenden Objekten, keine gelöschten Tabellen, kein DELETE auf Bestand.
--
-- STATUS: Migrationsdatei liegt im Repo, wird OHNE Einzel-Freigabe des Owners
-- NICHT angewendet (AGENTS.md → Freigaben).
--
-- Herkunft: Wiederverwendung des geparkten Ansatzes
-- `backup/m9-inbox-pre-split-20261103` (20261102220000_site_inbox_bindings.sql),
-- ohne Kopplung an `bots`: Anfragen landen in einer eigenen Tabelle
-- `site_inquiries`, nicht in einem Bot-Posteingang.
--
-- Leitplanken
--   * Das öffentliche Formular kennt nur `site_ref` (144 Bit Zufall,
--     base64url, 24 Zeichen, serverseitig erzeugt, unveränderlich).
--     `tenant_id` und `website_project_id` stehen nie im Markup und werden
--     nie aus dem Request-Body übernommen.
--   * Auflösung fail-closed (`resolve_site_inbox`): nur wenn Binding aktiv
--     UND Seite `live`; sonst keine Zeile. Nur service_role.
--   * Bindings standardmäßig deaktiviert (enabled = false).
--   * Anfragen: Lesen nur Mitglieder des Mandanten (RLS, ohne `ip_hash`).
--     Löschen einzelner Anfragen nur Owner/Admin des Mandanten (RLS, DSGVO
--     Art. 17). anon hat keinerlei Zugriff; geschrieben wird ausschließlich
--     über `submit_site_inquiry` (service_role, Edge Function `site-inbox`).
--   * Rate-Limit atomar in `submit_site_inquiry`: je Binding 30/h und je
--     gesalzenem IP-Hash und Binding 5/h, serialisiert per Advisory-Lock.
--     IP nie im Klartext; `ip_hash` wird nach Ablauf des Zeitfensters geleert.
--   * Löschfrist: jede Anfrage trägt `delete_after` (Standard 180 Tage nach
--     Eingang, Vorschlag — Owner-Entscheidung offen). `purge_expired_site_inquiries()`
--     entfernt nur abgelaufene Zeilen; ein Cron-Job wird hier NICHT angelegt.

-- ─────────────────────────────────────────────────────────────────────
-- 1. Binding: veröffentlichte Seite ↔ Anfragen-Eingang
-- ─────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.site_inbox_bindings (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    website_project_id  UUID NOT NULL REFERENCES public.website_projects(id) ON DELETE CASCADE,
    site_ref            TEXT NOT NULL,
    enabled             BOOLEAN NOT NULL DEFAULT false,
    created_by          UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    disabled_at         TIMESTAMPTZ,
    CONSTRAINT site_inbox_bindings_site_ref_format
        CHECK (site_ref ~ '^[A-Za-z0-9_-]{24}$')
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_site_inbox_bindings_project
    ON public.site_inbox_bindings(website_project_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_site_inbox_bindings_site_ref
    ON public.site_inbox_bindings(site_ref);
CREATE INDEX IF NOT EXISTS idx_site_inbox_bindings_tenant
    ON public.site_inbox_bindings(tenant_id, created_at DESC);

COMMENT ON TABLE public.site_inbox_bindings IS
    'P1-01: Zuordnung veröffentlichte SiteOS-Seite → Anfragen-Eingang. Öffentlicher Schlüssel ist site_ref (serverseitig erzeugt, unveränderlich).';

-- Serverseitige site_ref: 18 Zufallsbytes = 144 Bit, base64url ohne Padding.
CREATE OR REPLACE FUNCTION public.site_inbox_new_ref()
RETURNS TEXT
LANGUAGE sql
VOLATILE
SET search_path = public, extensions, pg_temp
AS $$
    SELECT translate(encode(extensions.gen_random_bytes(18), 'base64'), '+/', '-_');
$$;

REVOKE ALL ON FUNCTION public.site_inbox_new_ref() FROM PUBLIC, anon, authenticated;

-- Guard: Berechtigung → Unveränderlichkeit → Mandantengleichheit.
-- Die Berechtigung wird ZUERST geprüft: BEFORE-Trigger laufen vor der
-- RLS-Prüfung (WITH CHECK); sonst ließe sich über die Fehlerart ablesen, ob
-- ein fremdes Projekt existiert.
CREATE OR REPLACE FUNCTION public.site_inbox_bindings_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_project_tenant UUID;
BEGIN
    IF auth.role() IN ('anon', 'authenticated')
       AND NOT public.is_tenant_owner_or_admin(NEW.tenant_id) THEN
        RAISE EXCEPTION 'new row violates row-level security policy for table "site_inbox_bindings"'
            USING ERRCODE = '42501';
    END IF;

    IF TG_OP = 'INSERT' THEN
        -- Client-Wert ignorieren: site_ref entsteht nur hier.
        NEW.site_ref    := public.site_inbox_new_ref();
        NEW.created_at  := now();
        NEW.updated_at  := now();
        NEW.disabled_at := NULL;
        IF auth.role() IN ('anon', 'authenticated') THEN
            NEW.created_by := auth.uid();
        END IF;
    ELSE
        IF NEW.tenant_id             IS DISTINCT FROM OLD.tenant_id
           OR NEW.website_project_id IS DISTINCT FROM OLD.website_project_id
           OR NEW.site_ref           IS DISTINCT FROM OLD.site_ref
           OR NEW.created_by         IS DISTINCT FROM OLD.created_by
           OR NEW.created_at         IS DISTINCT FROM OLD.created_at THEN
            RAISE EXCEPTION 'site_inbox_bindings: immutable column changed'
                USING ERRCODE = '42501';
        END IF;
        IF OLD.enabled AND NOT NEW.enabled THEN
            NEW.disabled_at := now();
        ELSIF NEW.enabled AND NOT OLD.enabled THEN
            NEW.disabled_at := NULL;
        ELSE
            NEW.disabled_at := OLD.disabled_at;
        END IF;
        NEW.updated_at := now();
    END IF;

    SELECT tenant_id INTO v_project_tenant
      FROM public.website_projects WHERE id = NEW.website_project_id;
    IF v_project_tenant IS NULL OR v_project_tenant <> NEW.tenant_id THEN
        RAISE EXCEPTION 'new row violates row-level security policy for table "site_inbox_bindings"'
            USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.site_inbox_bindings_guard() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_site_inbox_bindings_guard ON public.site_inbox_bindings;
CREATE TRIGGER trg_site_inbox_bindings_guard
    BEFORE INSERT OR UPDATE ON public.site_inbox_bindings
    FOR EACH ROW EXECUTE FUNCTION public.site_inbox_bindings_guard();

ALTER TABLE public.site_inbox_bindings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "site_inbox_bindings tenant-read" ON public.site_inbox_bindings;
CREATE POLICY "site_inbox_bindings tenant-read"
    ON public.site_inbox_bindings FOR SELECT TO authenticated
    USING (public.is_tenant_member(tenant_id));

DROP POLICY IF EXISTS "site_inbox_bindings admin-insert" ON public.site_inbox_bindings;
CREATE POLICY "site_inbox_bindings admin-insert"
    ON public.site_inbox_bindings FOR INSERT TO authenticated
    WITH CHECK (public.is_tenant_owner_or_admin(tenant_id));

DROP POLICY IF EXISTS "site_inbox_bindings admin-update" ON public.site_inbox_bindings;
CREATE POLICY "site_inbox_bindings admin-update"
    ON public.site_inbox_bindings FOR UPDATE TO authenticated
    USING (public.is_tenant_owner_or_admin(tenant_id))
    WITH CHECK (public.is_tenant_owner_or_admin(tenant_id));

-- Kein DELETE und kein Zugriff für anon. Abschalten über enabled = false.
REVOKE ALL ON public.site_inbox_bindings FROM anon, authenticated;
GRANT SELECT ON public.site_inbox_bindings TO authenticated;
GRANT INSERT (tenant_id, website_project_id, enabled) ON public.site_inbox_bindings TO authenticated;
GRANT UPDATE (enabled) ON public.site_inbox_bindings TO authenticated;
GRANT ALL ON public.site_inbox_bindings TO service_role;

-- ─────────────────────────────────────────────────────────────────────
-- 2. Anfragen
-- ─────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.site_inquiries (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    website_project_id  UUID NOT NULL REFERENCES public.website_projects(id) ON DELETE CASCADE,
    binding_id          UUID NOT NULL REFERENCES public.site_inbox_bindings(id) ON DELETE CASCADE,
    -- Block-ID des Formulars im veröffentlichten Blueprint und dessen Art.
    form_ref            TEXT NOT NULL CHECK (char_length(form_ref) BETWEEN 1 AND 80),
    form_kind           TEXT NOT NULL CHECK (form_kind IN ('contact-form', 'booking')),
    contact_name        TEXT CHECK (contact_name   IS NULL OR char_length(contact_name)   <= 200),
    contact_email       TEXT CHECK (contact_email  IS NULL OR char_length(contact_email)  <= 320),
    contact_phone       TEXT CHECK (contact_phone  IS NULL OR char_length(contact_phone)  <= 50),
    message             TEXT CHECK (message        IS NULL OR char_length(message)        <= 4000),
    preferred_slot      TEXT CHECK (preferred_slot IS NULL OR char_length(preferred_slot) <= 100),
    -- Weitere im Blueprint deklarierte Felder (nur diese, gekappt).
    extra_fields        JSONB NOT NULL DEFAULT '{}'::jsonb,
    -- Einwilligung (Art. 7 Abs. 1 DSGVO: Nachweis). NULL = Formular verlangt
    -- keine Einwilligung (z. B. Rechtsgrundlage Art. 6 Abs. 1 lit. b).
    consent_at          TIMESTAMPTZ,
    consent_text        TEXT CHECK (consent_text IS NULL OR char_length(consent_text) <= 2000),
    -- Idempotenz je Absendeversuch (optional, vom Formularskript erzeugt).
    nonce               TEXT CHECK (nonce IS NULL OR nonce ~ '^[A-Za-z0-9_-]{16,64}$'),
    turnstile_verified  BOOLEAN NOT NULL DEFAULT false,
    -- HMAC-SHA-256 der Client-IP (Salz nur als Function-Secret), ausschließlich
    -- für das Teillimit je IP. Nie Klartext; nach 1 h geleert (submit_site_inquiry).
    ip_hash             TEXT CHECK (ip_hash IS NULL OR ip_hash ~ '^[0-9a-f]{64}$'),
    -- Benachrichtigung: bleibt NULL, bis der Mailweg entschieden ist.
    notified_at         TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- Löschfrist (Art. 5 Abs. 1 lit. e DSGVO). Standard 180 Tage — Vorschlag,
    -- Owner-Entscheidung offen. Ausgeführt durch purge_expired_site_inquiries().
    delete_after        TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '180 days'),
    CONSTRAINT site_inquiries_delete_after_future CHECK (delete_after > created_at),
    CONSTRAINT site_inquiries_consent_pair
        CHECK ((consent_at IS NULL) = (consent_text IS NULL))
);

CREATE INDEX IF NOT EXISTS idx_site_inquiries_tenant_created
    ON public.site_inquiries(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_site_inquiries_binding_created
    ON public.site_inquiries(binding_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_site_inquiries_delete_after
    ON public.site_inquiries(delete_after);
CREATE INDEX IF NOT EXISTS idx_site_inquiries_binding_ip_created
    ON public.site_inquiries(binding_id, ip_hash, created_at DESC) WHERE ip_hash IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_site_inquiries_binding_nonce
    ON public.site_inquiries(binding_id, nonce) WHERE nonce IS NOT NULL;

COMMENT ON TABLE public.site_inquiries IS
    'P1-01: Anfragen aus Formularen veröffentlichter SiteOS-Seiten. Schreiben nur service_role (Edge Function site-inbox); Lesen nur Mitglieder des Mandanten.';
COMMENT ON COLUMN public.site_inquiries.delete_after IS
    'Löschfrist. Standard 180 Tage nach Eingang (Vorschlag, Owner-Entscheidung offen). purge_expired_site_inquiries() löscht abgelaufene Zeilen; kein Cron in dieser Migration.';

ALTER TABLE public.site_inquiries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "site_inquiries tenant-read" ON public.site_inquiries;
CREATE POLICY "site_inquiries tenant-read"
    ON public.site_inquiries FOR SELECT TO authenticated
    USING (public.is_tenant_member(tenant_id));

-- Löschen einzelner Anfragen (DSGVO Art. 17): nur Owner/Admin des Mandanten.
DROP POLICY IF EXISTS "site_inquiries admin-delete" ON public.site_inquiries;
CREATE POLICY "site_inquiries admin-delete"
    ON public.site_inquiries FOR DELETE TO authenticated
    USING (public.is_tenant_owner_or_admin(tenant_id));

-- Kein INSERT/UPDATE für anon/authenticated; anon liest nichts.
-- Lesen spaltenweise: `ip_hash` bleibt für Mandanten unsichtbar.
REVOKE ALL ON public.site_inquiries FROM PUBLIC, anon, authenticated;
GRANT SELECT (
    id, tenant_id, website_project_id, binding_id, form_ref, form_kind,
    contact_name, contact_email, contact_phone, message, preferred_slot,
    extra_fields, consent_at, consent_text, nonce, turnstile_verified,
    notified_at, created_at, delete_after
) ON public.site_inquiries TO authenticated;
GRANT DELETE ON public.site_inquiries TO authenticated;
GRANT ALL ON public.site_inquiries TO service_role;

-- ─────────────────────────────────────────────────────────────────────
-- 3. Auflösung für die öffentliche Edge Function (fail-closed)
-- ─────────────────────────────────────────────────────────────────────

-- Liefert genau dann eine Zeile, wenn das Binding aktiv und die Seite live ist.
-- Unbekannt, deaktiviert oder nicht live → keine Zeile; der Aufrufer antwortet
-- einheitlich 404 und schreibt nichts.
CREATE OR REPLACE FUNCTION public.resolve_site_inbox(p_site_ref TEXT)
RETURNS TABLE (binding_id UUID, tenant_id UUID, website_project_id UUID, deployment_url TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT b.id, b.tenant_id, b.website_project_id, p.deployment_url
      FROM public.site_inbox_bindings b
      JOIN public.website_projects p
        ON p.id = b.website_project_id AND p.tenant_id = b.tenant_id
     WHERE p_site_ref ~ '^[A-Za-z0-9_-]{24}$'
       AND b.site_ref = p_site_ref
       AND b.enabled
       AND p.status = 'live';
$$;

REVOKE ALL ON FUNCTION public.resolve_site_inbox(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_site_inbox(TEXT) TO service_role;

-- ─────────────────────────────────────────────────────────────────────
-- 4. Annahme: Rate-Limit + Einfügen atomar (nur service_role)
-- ─────────────────────────────────────────────────────────────────────

-- Zählen und Einfügen in EINER Transaktion, serialisiert je Binding über
-- einen Advisory-Lock — parallele Einreichungen können die Limits nicht
-- überholen. Mandant und Projekt kommen aus dem Binding (erneut: aktiv +
-- live), nie vom Aufrufer.
--   Ergebnis `outcome`: created | duplicate | not_found |
--                       rate_limited_binding | rate_limited_ip
-- Limits: 30 je Binding und Stunde; 5 je IP-Hash und Binding und Stunde
-- (entsprechen RATE_LIMIT_PER_HOUR_PER_SITE / RATE_LIMIT_PER_HOUR_PER_IP in
-- supabase/functions/site-inbox/handler.ts).
CREATE OR REPLACE FUNCTION public.submit_site_inquiry(
    p_binding_id          UUID,
    p_ip_hash             TEXT,
    p_form_ref            TEXT,
    p_form_kind           TEXT,
    p_contact_name        TEXT,
    p_contact_email       TEXT,
    p_contact_phone       TEXT,
    p_message             TEXT,
    p_preferred_slot      TEXT,
    p_extra_fields        JSONB,
    p_consent_at          TIMESTAMPTZ,
    p_consent_text        TEXT,
    p_nonce               TEXT,
    p_turnstile_verified  BOOLEAN
)
RETURNS TABLE (outcome TEXT, inquiry_id UUID)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_tenant   UUID;
    v_project  UUID;
    v_existing UUID;
    v_id       UUID;
    v_count    INTEGER;
BEGIN
    IF p_ip_hash IS NOT NULL AND p_ip_hash !~ '^[0-9a-f]{64}$' THEN
        RAISE EXCEPTION 'submit_site_inquiry: invalid ip_hash' USING ERRCODE = '22023';
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended('site_inbox:' || p_binding_id::text, 0));

    SELECT b.tenant_id, b.website_project_id
      INTO v_tenant, v_project
      FROM public.site_inbox_bindings b
      JOIN public.website_projects p
        ON p.id = b.website_project_id AND p.tenant_id = b.tenant_id
     WHERE b.id = p_binding_id
       AND b.enabled
       AND p.status = 'live';
    IF v_tenant IS NULL THEN
        RETURN QUERY SELECT 'not_found'::TEXT, NULL::UUID;
        RETURN;
    END IF;

    IF p_nonce IS NOT NULL THEN
        SELECT i.id INTO v_existing
          FROM public.site_inquiries i
         WHERE i.binding_id = p_binding_id AND i.nonce = p_nonce;
        IF v_existing IS NOT NULL THEN
            RETURN QUERY SELECT 'duplicate'::TEXT, v_existing;
            RETURN;
        END IF;
    END IF;

    -- Datenminimierung: IP-Hashes außerhalb des Zeitfensters leeren.
    UPDATE public.site_inquiries i
       SET ip_hash = NULL
     WHERE i.binding_id = p_binding_id
       AND i.ip_hash IS NOT NULL
       AND i.created_at < now() - interval '1 hour';

    SELECT count(*) INTO v_count
      FROM public.site_inquiries i
     WHERE i.binding_id = p_binding_id
       AND i.created_at >= now() - interval '1 hour';
    IF v_count >= 30 THEN
        RETURN QUERY SELECT 'rate_limited_binding'::TEXT, NULL::UUID;
        RETURN;
    END IF;

    IF p_ip_hash IS NOT NULL THEN
        SELECT count(*) INTO v_count
          FROM public.site_inquiries i
         WHERE i.binding_id = p_binding_id
           AND i.ip_hash = p_ip_hash
           AND i.created_at >= now() - interval '1 hour';
        IF v_count >= 5 THEN
            RETURN QUERY SELECT 'rate_limited_ip'::TEXT, NULL::UUID;
            RETURN;
        END IF;
    END IF;

    INSERT INTO public.site_inquiries (
        tenant_id, website_project_id, binding_id, form_ref, form_kind,
        contact_name, contact_email, contact_phone, message, preferred_slot,
        extra_fields, consent_at, consent_text, nonce, turnstile_verified, ip_hash
    ) VALUES (
        v_tenant, v_project, p_binding_id, p_form_ref, p_form_kind,
        p_contact_name, p_contact_email, p_contact_phone, p_message, p_preferred_slot,
        COALESCE(p_extra_fields, '{}'::jsonb), p_consent_at, p_consent_text, p_nonce,
        COALESCE(p_turnstile_verified, false), p_ip_hash
    )
    RETURNING id INTO v_id;

    RETURN QUERY SELECT 'created'::TEXT, v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_site_inquiry(
    UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TIMESTAMPTZ, TEXT, TEXT, BOOLEAN
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_site_inquiry(
    UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TIMESTAMPTZ, TEXT, TEXT, BOOLEAN
) TO service_role;

-- ─────────────────────────────────────────────────────────────────────
-- 5. Löschfrist ausführen (nur service_role, nicht eingeplant)
-- ─────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.purge_expired_site_inquiries()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_count INTEGER;
BEGIN
    DELETE FROM public.site_inquiries WHERE delete_after <= now();
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.purge_expired_site_inquiries() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_expired_site_inquiries() TO service_role;
