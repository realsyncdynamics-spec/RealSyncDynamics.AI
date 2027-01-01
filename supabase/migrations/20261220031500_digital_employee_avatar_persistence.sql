-- Digital Employee Engine & Avatar Studio — Phase P0: Persistenz, Auth/RLS & Idempotenz.
--
-- STATUS: vorbereitet auf Branch feat/p0-digital-employee-avatar-persistence, NICHT gegen
-- Produktion ausgefuehrt. Merge auf main = automatisches `supabase db push` (deploy.yml)
-- und erfordert gesonderte Produktions-/Merge-Freigabe gemaess AGENTS.md.
--
-- Leitplanken (AGENTS.md + RealSync Digital Employee Engine):
--   1. Keine zweite Bot-Welt: Ein digitaler Mitarbeiter IST ein Eintrag in `public.bots`.
--      `public.digital_employee_profiles` erweitert `public.bots` 1:1 um Avatar-Bindung,
--      Sprach-Provider (`cloud` / `local` / `hybrid`), aktive Kommunikationskanaele,
--      Art.-50-KI-Transparenztext, Monatsbudget-Schranke und sofortigen Kill-Switch.
--   2. Persistenz vor Funktionserweiterung: Ersetzt die fluechtigen In-Memory-Maps in
--      `avatar.realsyncdynamicsai.de` durch mandantengebundene Tabellen
--      (`avatar_studio_avatars`, `avatar_studio_projects`, `avatar_studio_media`) plus
--      privaten Storage-Bucket `avatar-studio-media` (`public = false`).
--   3. Zweckbezogene Einwilligungsnachweise (`media_voice_consents`): Bild-, Stimmklon-,
--      Live-Avatar- und Externe-KI-Einwilligungen mit SHA-256-Nachweis; ein Widerruf
--      (`status = 'revoked'`) ist endgueltig und durch Trigger fail-closed gesperrt.
--   4. Webhook-Idempotenz (`webhook_event_dedup` + `claim_webhook_event`): Atomare
--      Einmal-Verarbeitung eingehender Telefonie- und Kanal-Webhooks (Twilio, Telnyx,
--      SIP, WhatsApp, LiveKit, Live-Avatar) ausschliesslich ueber `service_role`.
--   5. Vollstaendige Mandantentrennung (RLS ENABLE + FORCE): Lesen ueber
--      `public.is_tenant_member(tenant_id)`, Schreiben ueber `public.is_tenant_writer(tenant_id)`,
--      Loeschen nur ueber `public.is_tenant_owner_or_admin(tenant_id)`. Cross-Tenant-FKs
--      werden zusaetzlich per Trigger fail-closed geprueft (`ERRCODE = '42501'`).
--
-- Abhaengigkeiten: public.tenants, public.bots, public.memberships,
--   public.is_tenant_member(uuid), public.is_tenant_writer(uuid),
--   public.is_tenant_owner_or_admin(uuid), public.update_modified_column(),
--   storage.buckets, storage.objects, storage.foldername(text), auth.users.
--
-- Rollback: supabase/rollback/20261220031500_digital_employee_avatar_persistence.sql

BEGIN;

-- ─── 1. Zweckbezogene Einwilligungsnachweise (Bild, Stimme, Live-Avatar, Externe KI) ───

CREATE TABLE IF NOT EXISTS public.media_voice_consents (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    subject_name        TEXT NOT NULL CHECK (char_length(btrim(subject_name)) BETWEEN 1 AND 160),
    subject_email       TEXT CHECK (subject_email IS NULL OR char_length(subject_email) <= 254),
    consent_kind        TEXT NOT NULL
                            CHECK (consent_kind IN (
                                'image_likeness',
                                'voice_clone',
                                'live_avatar_publication',
                                'external_ai_processing'
                            )),
    purpose             TEXT NOT NULL CHECK (char_length(btrim(purpose)) BETWEEN 1 AND 300),
    allowed_channels    TEXT[] NOT NULL DEFAULT '{}'
                            CHECK (
                                cardinality(allowed_channels) <= 6
                                AND allowed_channels <@ ARRAY[
                                    'phone', 'live_avatar', 'webchat', 'whatsapp', 'email', 'internal'
                                ]::text[]
                            ),
    consent_version     TEXT NOT NULL DEFAULT '2026-12-20-v1'
                            CHECK (char_length(btrim(consent_version)) BETWEEN 1 AND 64),
    evidence_sha256     TEXT NOT NULL CHECK (evidence_sha256 ~ '^[0-9a-f]{64}$'),
    storage_object_path TEXT CHECK (
                            storage_object_path IS NULL
                            OR (
                                char_length(storage_object_path) <= 512
                                AND position(tenant_id::text || '/' in storage_object_path) = 1
                            )
                        ),
    status              TEXT NOT NULL DEFAULT 'granted'
                            CHECK (status IN ('granted', 'revoked', 'expired')),
    granted_by          UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    granted_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at          TIMESTAMPTZ,
    revoked_at          TIMESTAMPTZ,
    revoked_by          UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    CONSTRAINT media_voice_consents_revoked_consistency
        CHECK ((status = 'revoked') = (revoked_at IS NOT NULL)),
    CONSTRAINT media_voice_consents_expiry_after_grant
        CHECK (expires_at IS NULL OR expires_at > granted_at)
);

CREATE INDEX IF NOT EXISTS idx_media_voice_consents_tenant
    ON public.media_voice_consents (tenant_id, granted_at DESC);
CREATE INDEX IF NOT EXISTS idx_media_voice_consents_active_kind
    ON public.media_voice_consents (tenant_id, consent_kind)
    WHERE status = 'granted';

-- ─── 2. Persistente Avatare je Mandant (Avatar Studio & Digital Employee) ──────────────

CREATE TABLE IF NOT EXISTS public.avatar_studio_avatars (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    slug                    TEXT CHECK (slug IS NULL OR slug ~ '^[a-zA-Z0-9_-]{1,64}$'),
    name                    TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 160),
    representation_kind     TEXT NOT NULL DEFAULT 'photo_25d'
                                CHECK (representation_kind IN (
                                    'static_photo', 'portrait_2d', 'photo_25d', 'mesh_3d'
                                )),
    config                  JSONB NOT NULL DEFAULT '{}'::jsonb
                                CHECK (jsonb_typeof(config) = 'object'),
    portrait_storage_path   TEXT CHECK (
                                portrait_storage_path IS NULL
                                OR (
                                    char_length(portrait_storage_path) <= 512
                                    AND position(tenant_id::text || '/' in portrait_storage_path) = 1
                                )
                            ),
    thumbnail_data          TEXT CHECK (thumbnail_data IS NULL OR char_length(thumbnail_data) <= 262144),
    image_consent_id        UUID REFERENCES public.media_voice_consents(id) ON DELETE SET NULL,
    voice_consent_id        UUID REFERENCES public.media_voice_consents(id) ON DELETE SET NULL,
    ai_disclosure_required  BOOLEAN NOT NULL DEFAULT true
                                CHECK (ai_disclosure_required = true),
    created_by              UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_avatar_studio_avatars_tenant
    ON public.avatar_studio_avatars (tenant_id, updated_at DESC);

-- ─── 3. Persistente Studio-Projekte je Mandant ─────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.avatar_studio_projects (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    external_key    TEXT CHECK (external_key IS NULL OR external_key ~ '^[a-zA-Z0-9_-]{1,64}$'),
    avatar_id       UUID REFERENCES public.avatar_studio_avatars(id) ON DELETE SET NULL,
    name            TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 180),
    app_mode        TEXT NOT NULL DEFAULT 'avatar'
                        CHECK (app_mode IN ('avatar', 'video', 'live', 'grok', 'space')),
    aspect_ratio    TEXT NOT NULL DEFAULT '16:9'
                        CHECK (aspect_ratio IN ('16:9', '9:16', '1:1', '4:5', '4:3', 'custom')),
    state_json      JSONB NOT NULL DEFAULT '{}'::jsonb
                        CHECK (jsonb_typeof(state_json) = 'object'),
    thumbnail_data  TEXT CHECK (thumbnail_data IS NULL OR char_length(thumbnail_data) <= 262144),
    updated_by      UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, external_key)
);

CREATE INDEX IF NOT EXISTS idx_avatar_studio_projects_tenant
    ON public.avatar_studio_projects (tenant_id, updated_at DESC);

-- ─── 4. Private Medienbibliothek je Mandant (Index auf Bucket `avatar-studio-media`) ───

CREATE TABLE IF NOT EXISTS public.avatar_studio_media (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    external_key    TEXT CHECK (external_key IS NULL OR external_key ~ '^[a-zA-Z0-9_-]{1,64}$'),
    project_id      UUID REFERENCES public.avatar_studio_projects(id) ON DELETE SET NULL,
    name            TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 180),
    mime_type       TEXT NOT NULL CHECK (char_length(btrim(mime_type)) BETWEEN 3 AND 140),
    category        TEXT NOT NULL DEFAULT 'image'
                        CHECK (category IN ('image', 'audio', 'video', 'model_3d', 'document')),
    size_bytes      BIGINT NOT NULL CHECK (size_bytes BETWEEN 1 AND 26214400),
    storage_path    TEXT NOT NULL
                        CHECK (
                            char_length(storage_path) BETWEEN 38 AND 512
                            AND position(tenant_id::text || '/' in storage_path) = 1
                        ),
    extracted_text  TEXT CHECK (extracted_text IS NULL OR char_length(extracted_text) <= 16000),
    created_by      UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, external_key),
    UNIQUE (storage_path)
);

CREATE INDEX IF NOT EXISTS idx_avatar_studio_media_tenant
    ON public.avatar_studio_media (tenant_id, created_at DESC);

-- ─── 5. Gemeinsamer Digitaler Mitarbeiter (1:1-Erweiterung zu `public.bots`) ───────────

CREATE TABLE IF NOT EXISTS public.digital_employee_profiles (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                   UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    bot_id                      UUID NOT NULL REFERENCES public.bots(id) ON DELETE CASCADE,
    avatar_id                   UUID REFERENCES public.avatar_studio_avatars(id) ON DELETE SET NULL,
    studio_project_id           UUID REFERENCES public.avatar_studio_projects(id) ON DELETE SET NULL,
    role_template               TEXT NOT NULL DEFAULT 'receptionist'
                                    CHECK (char_length(btrim(role_template)) BETWEEN 1 AND 80),
    runtime_mode                TEXT NOT NULL DEFAULT 'cloud'
                                    CHECK (runtime_mode IN ('cloud', 'local', 'hybrid')),
    voice_provider              TEXT NOT NULL DEFAULT 'grok'
                                    CHECK (voice_provider IN (
                                        'grok', 'piper_local', 'composite_local', 'elevenlabs', 'openai'
                                    )),
    voice_id                    TEXT NOT NULL DEFAULT 'dominik-studio-hd'
                                    CHECK (char_length(btrim(voice_id)) BETWEEN 1 AND 120),
    voice_consent_id            UUID REFERENCES public.media_voice_consents(id) ON DELETE SET NULL,
    active_channels             TEXT[] NOT NULL DEFAULT ARRAY['webchat']::text[]
                                    CHECK (
                                        cardinality(active_channels) <= 6
                                        AND active_channels <@ ARRAY[
                                            'phone', 'live_avatar', 'webchat', 'whatsapp', 'email', 'internal'
                                        ]::text[]
                                    ),
    ai_disclosure_text          TEXT NOT NULL DEFAULT 'Hinweis gemäß Art. 50 EU AI Act: Sie interagieren mit einem digitalen KI-Mitarbeiter.'
                                    CHECK (char_length(btrim(ai_disclosure_text)) BETWEEN 10 AND 500),
    monthly_budget_cap_cents    INTEGER CHECK (monthly_budget_cap_cents IS NULL OR monthly_budget_cap_cents >= 0),
    kill_switch                 BOOLEAN NOT NULL DEFAULT false,
    retention_days              INTEGER NOT NULL DEFAULT 90
                                    CHECK (retention_days BETWEEN 1 AND 3650),
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (bot_id)
);

CREATE INDEX IF NOT EXISTS idx_digital_employee_profiles_tenant
    ON public.digital_employee_profiles (tenant_id, updated_at DESC);

-- ─── 6. Idempotente Verarbeitung eingehender Webhooks (Service-Role-Schreibpfad) ───────

CREATE TABLE IF NOT EXISTS public.webhook_event_dedup (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    provider            TEXT NOT NULL
                            CHECK (provider IN (
                                'twilio', 'telnyx', 'sip', 'whatsapp', 'livekit', 'live_avatar'
                            )),
    provider_event_id   TEXT NOT NULL CHECK (char_length(btrim(provider_event_id)) BETWEEN 1 AND 256),
    tenant_id           UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
    bot_id              UUID REFERENCES public.bots(id) ON DELETE SET NULL,
    payload_sha256      TEXT NOT NULL CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'),
    status              TEXT NOT NULL DEFAULT 'processing'
                            CHECK (status IN ('processing', 'completed', 'failed')),
    first_seen_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at        TIMESTAMPTZ,
    expires_at          TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '7 days'),
    UNIQUE (provider, provider_event_id)
);

CREATE INDEX IF NOT EXISTS idx_webhook_event_dedup_tenant
    ON public.webhook_event_dedup (tenant_id, first_seen_at DESC)
    WHERE tenant_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_webhook_event_dedup_expires
    ON public.webhook_event_dedup (expires_at);

-- ─── 7. Fail-Closed Trigger (Unveraenderlichkeit, Widerruf & Mandanten-Konsistenz) ─────

-- 7a. Einwilligungen: Herkunftsfelder unveraenderlich; ein Widerruf ist endgueltig.
CREATE OR REPLACE FUNCTION public.media_voice_consents_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
       OR NEW.subject_name IS DISTINCT FROM OLD.subject_name
       OR NEW.consent_kind IS DISTINCT FROM OLD.consent_kind
       OR NEW.purpose IS DISTINCT FROM OLD.purpose
       OR NEW.evidence_sha256 IS DISTINCT FROM OLD.evidence_sha256
       OR NEW.granted_at IS DISTINCT FROM OLD.granted_at THEN
        RAISE EXCEPTION 'consent: provenance fields are immutable' USING ERRCODE = '42501';
    END IF;

    IF OLD.status = 'revoked' AND (
           NEW.status IS DISTINCT FROM 'revoked'
        OR NEW.revoked_at IS DISTINCT FROM OLD.revoked_at) THEN
        RAISE EXCEPTION 'consent: revocation is final' USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_media_voice_consents_guard ON public.media_voice_consents;
CREATE TRIGGER trg_media_voice_consents_guard
    BEFORE UPDATE ON public.media_voice_consents
    FOR EACH ROW EXECUTE FUNCTION public.media_voice_consents_guard();

-- 7b. Mandanten- & Einwilligungs-Konsistenz ueber alle FKs (auch gegen service_role).
CREATE OR REPLACE FUNCTION public.digital_employee_enforce_tenant_consistency()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_tenant UUID;
    v_status TEXT;
BEGIN
    IF TG_TABLE_NAME = 'avatar_studio_avatars' THEN
        IF NEW.image_consent_id IS NOT NULL THEN
            SELECT tenant_id, status INTO v_tenant, v_status
              FROM public.media_voice_consents WHERE id = NEW.image_consent_id;
            IF v_tenant IS NULL OR v_tenant <> NEW.tenant_id OR v_status <> 'granted' THEN
                RAISE EXCEPTION 'avatar_studio_avatars: invalid or revoked image_consent_id' USING ERRCODE = '42501';
            END IF;
        END IF;
        IF NEW.voice_consent_id IS NOT NULL THEN
            SELECT tenant_id, status INTO v_tenant, v_status
              FROM public.media_voice_consents WHERE id = NEW.voice_consent_id;
            IF v_tenant IS NULL OR v_tenant <> NEW.tenant_id OR v_status <> 'granted' THEN
                RAISE EXCEPTION 'avatar_studio_avatars: invalid or revoked voice_consent_id' USING ERRCODE = '42501';
            END IF;
        END IF;

    ELSIF TG_TABLE_NAME = 'avatar_studio_projects' THEN
        IF NEW.avatar_id IS NOT NULL THEN
            SELECT tenant_id INTO v_tenant
              FROM public.avatar_studio_avatars WHERE id = NEW.avatar_id;
            IF v_tenant IS NULL OR v_tenant <> NEW.tenant_id THEN
                RAISE EXCEPTION 'avatar_studio_projects: cross-tenant avatar_id forbidden' USING ERRCODE = '42501';
            END IF;
        END IF;

    ELSIF TG_TABLE_NAME = 'avatar_studio_media' THEN
        IF NEW.project_id IS NOT NULL THEN
            SELECT tenant_id INTO v_tenant
              FROM public.avatar_studio_projects WHERE id = NEW.project_id;
            IF v_tenant IS NULL OR v_tenant <> NEW.tenant_id THEN
                RAISE EXCEPTION 'avatar_studio_media: cross-tenant project_id forbidden' USING ERRCODE = '42501';
            END IF;
        END IF;

    ELSIF TG_TABLE_NAME = 'digital_employee_profiles' THEN
        SELECT tenant_id INTO v_tenant FROM public.bots WHERE id = NEW.bot_id;
        IF v_tenant IS NULL OR v_tenant <> NEW.tenant_id THEN
            RAISE EXCEPTION 'digital_employee_profiles: cross-tenant bot_id forbidden' USING ERRCODE = '42501';
        END IF;

        IF NEW.avatar_id IS NOT NULL THEN
            SELECT tenant_id INTO v_tenant FROM public.avatar_studio_avatars WHERE id = NEW.avatar_id;
            IF v_tenant IS NULL OR v_tenant <> NEW.tenant_id THEN
                RAISE EXCEPTION 'digital_employee_profiles: cross-tenant avatar_id forbidden' USING ERRCODE = '42501';
            END IF;
        END IF;

        IF NEW.studio_project_id IS NOT NULL THEN
            SELECT tenant_id INTO v_tenant FROM public.avatar_studio_projects WHERE id = NEW.studio_project_id;
            IF v_tenant IS NULL OR v_tenant <> NEW.tenant_id THEN
                RAISE EXCEPTION 'digital_employee_profiles: cross-tenant studio_project_id forbidden' USING ERRCODE = '42501';
            END IF;
        END IF;

        IF NEW.voice_consent_id IS NOT NULL THEN
            SELECT tenant_id, status INTO v_tenant, v_status
              FROM public.media_voice_consents WHERE id = NEW.voice_consent_id;
            IF v_tenant IS NULL OR v_tenant <> NEW.tenant_id OR v_status <> 'granted' THEN
                RAISE EXCEPTION 'digital_employee_profiles: invalid or revoked voice_consent_id' USING ERRCODE = '42501';
            END IF;
        END IF;

    ELSIF TG_TABLE_NAME = 'webhook_event_dedup' THEN
        IF NEW.bot_id IS NOT NULL AND NEW.tenant_id IS NOT NULL THEN
            SELECT tenant_id INTO v_tenant FROM public.bots WHERE id = NEW.bot_id;
            IF v_tenant IS NULL OR v_tenant <> NEW.tenant_id THEN
                RAISE EXCEPTION 'webhook_event_dedup: cross-tenant bot_id forbidden' USING ERRCODE = '42501';
            END IF;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY[
        'avatar_studio_avatars',
        'avatar_studio_projects',
        'avatar_studio_media',
        'digital_employee_profiles',
        'webhook_event_dedup'
    ] LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_%1$s_tenant_guard ON public.%1$I;', t);
        EXECUTE format(
            'CREATE TRIGGER trg_%1$s_tenant_guard BEFORE INSERT OR UPDATE ON public.%1$I '
            'FOR EACH ROW EXECUTE FUNCTION public.digital_employee_enforce_tenant_consistency();',
            t
        );
    END LOOP;
END $$;

-- 7c. updated_at Pflege
DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY[
        'avatar_studio_avatars',
        'avatar_studio_projects',
        'avatar_studio_media',
        'digital_employee_profiles'
    ] LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS update_%1$s_modtime ON public.%1$I;', t);
        EXECUTE format(
            'CREATE TRIGGER update_%1$s_modtime BEFORE UPDATE ON public.%1$I '
            'FOR EACH ROW EXECUTE PROCEDURE public.update_modified_column();',
            t
        );
    END LOOP;
END $$;

-- ─── 8. Atomarer Webhook-Idempotenz-Claim (nur service_role) ───────────────────────────

CREATE OR REPLACE FUNCTION public.claim_webhook_event(
    p_provider          TEXT,
    p_provider_event_id TEXT,
    p_payload_sha256    TEXT,
    p_tenant_id         UUID DEFAULT NULL,
    p_bot_id            UUID DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_claimed_id UUID;
BEGIN
    IF p_provider IS NULL OR p_provider_event_id IS NULL OR char_length(btrim(p_provider_event_id)) = 0 THEN
        RAISE EXCEPTION 'webhook_dedup_invalid_args' USING ERRCODE = '22023';
    END IF;
    IF p_payload_sha256 IS NULL OR p_payload_sha256 !~ '^[0-9a-f]{64}$' THEN
        RAISE EXCEPTION 'webhook_dedup_invalid_hash' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.webhook_event_dedup (
        provider, provider_event_id, tenant_id, bot_id, payload_sha256, status
    )
    VALUES (
        p_provider, btrim(p_provider_event_id), p_tenant_id, p_bot_id, p_payload_sha256, 'processing'
    )
    ON CONFLICT (provider, provider_event_id) DO NOTHING
    RETURNING id INTO v_claimed_id;

    RETURN v_claimed_id IS NOT NULL;
END;
$$;

-- Trigger-Funktionen & Service-Role-RPC strikt fuer Client-Rollen sperren (ACL-Drift-Guard).
REVOKE ALL ON FUNCTION public.media_voice_consents_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.digital_employee_enforce_tenant_consistency() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_webhook_event(text, text, text, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_webhook_event(text, text, text, uuid, uuid) TO service_role;

-- ─── 9. Row Level Security (ENABLE + FORCE + Least-Privilege Grants) ──────────────────

DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY[
        'media_voice_consents',
        'avatar_studio_avatars',
        'avatar_studio_projects',
        'avatar_studio_media',
        'digital_employee_profiles',
        'webhook_event_dedup'
    ] LOOP
        EXECUTE format('ALTER TABLE public.%1$I ENABLE ROW LEVEL SECURITY;', t);
        EXECUTE format('ALTER TABLE public.%1$I FORCE ROW LEVEL SECURITY;', t);
        EXECUTE format('REVOKE ALL ON public.%1$I FROM anon, authenticated;', t);
    END LOOP;
END $$;

-- Leserecht fuer alle authentifizierten Mitglieder des eigenen Mandanten
GRANT SELECT ON public.media_voice_consents      TO authenticated;
GRANT SELECT ON public.avatar_studio_avatars     TO authenticated;
GRANT SELECT ON public.avatar_studio_projects    TO authenticated;
GRANT SELECT ON public.avatar_studio_media       TO authenticated;
GRANT SELECT ON public.digital_employee_profiles TO authenticated;
GRANT SELECT ON public.webhook_event_dedup       TO authenticated;

-- Schreibrechte nur auf Fach-Tabellen (webhook_event_dedup bleibt rein service_role-schreibbar!)
GRANT INSERT, UPDATE ON public.media_voice_consents              TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.avatar_studio_avatars     TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.avatar_studio_projects    TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.avatar_studio_media       TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.digital_employee_profiles TO authenticated;

-- 9a. media_voice_consents (kein Client-DELETE: Einwilligungen werden widerrufen, nicht spurlos geloescht)
DROP POLICY IF EXISTS media_voice_consents_select_member ON public.media_voice_consents;
DROP POLICY IF EXISTS media_voice_consents_insert_writer ON public.media_voice_consents;
DROP POLICY IF EXISTS media_voice_consents_update_writer ON public.media_voice_consents;

CREATE POLICY media_voice_consents_select_member
    ON public.media_voice_consents FOR SELECT TO authenticated
    USING (public.is_tenant_member(tenant_id));

CREATE POLICY media_voice_consents_insert_writer
    ON public.media_voice_consents FOR INSERT TO authenticated
    WITH CHECK (public.is_tenant_writer(tenant_id) AND status = 'granted');

CREATE POLICY media_voice_consents_update_writer
    ON public.media_voice_consents FOR UPDATE TO authenticated
    USING (public.is_tenant_writer(tenant_id))
    WITH CHECK (public.is_tenant_writer(tenant_id));

-- 9b. avatar_studio_avatars, avatar_studio_projects, avatar_studio_media, digital_employee_profiles
DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY[
        'avatar_studio_avatars',
        'avatar_studio_projects',
        'avatar_studio_media',
        'digital_employee_profiles'
    ] LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', t || '_select_member', t);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', t || '_insert_writer', t);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', t || '_update_writer', t);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', t || '_delete_admin', t);

        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated '
            'USING (public.is_tenant_member(tenant_id));',
            t || '_select_member', t
        );
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated '
            'WITH CHECK (public.is_tenant_writer(tenant_id));',
            t || '_insert_writer', t
        );
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated '
            'USING (public.is_tenant_writer(tenant_id)) '
            'WITH CHECK (public.is_tenant_writer(tenant_id));',
            t || '_update_writer', t
        );
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated '
            'USING (public.is_tenant_owner_or_admin(tenant_id));',
            t || '_delete_admin', t
        );
    END LOOP;
END $$;

-- 9c. webhook_event_dedup: nur Lesen eigener Mandanten-Quittungen (Schreiben exklusiv service_role)
DROP POLICY IF EXISTS webhook_event_dedup_select_member ON public.webhook_event_dedup;
CREATE POLICY webhook_event_dedup_select_member
    ON public.webhook_event_dedup FOR SELECT TO authenticated
    USING (tenant_id IS NOT NULL AND public.is_tenant_member(tenant_id));

-- ─── 10. Privater Storage-Bucket `avatar-studio-media` (mandantengebundene Pfade) ──────

INSERT INTO storage.buckets (id, name, public)
VALUES ('avatar-studio-media', 'avatar-studio-media', false)
ON CONFLICT (id) DO NOTHING;

-- Sichere UUID-Extraktion des ersten Pfadsegments `<tenant_uuid>/<dateiname>` ohne Cast-Fehler
CREATE OR REPLACE FUNCTION public.avatar_storage_path_tenant_id(p_object_name TEXT)
RETURNS UUID
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
    v_seg TEXT;
BEGIN
    IF p_object_name IS NULL OR position('/' in p_object_name) = 0 THEN
        RETURN NULL;
    END IF;
    v_seg := split_part(p_object_name, '/', 1);
    IF v_seg IS NOT NULL AND v_seg ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RETURN v_seg::uuid;
    END IF;
    RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.avatar_storage_path_tenant_id(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.avatar_storage_path_tenant_id(text) TO authenticated, service_role;

-- Ausschliesslich `TO authenticated` (keine `public`-Rolle -> konform mit storage-open-policy.db.test.ts)
DROP POLICY IF EXISTS avatar_studio_media_objects_select ON storage.objects;
DROP POLICY IF EXISTS avatar_studio_media_objects_insert ON storage.objects;
DROP POLICY IF EXISTS avatar_studio_media_objects_update ON storage.objects;
DROP POLICY IF EXISTS avatar_studio_media_objects_delete ON storage.objects;

CREATE POLICY avatar_studio_media_objects_select
    ON storage.objects FOR SELECT TO authenticated
    USING (
        bucket_id = 'avatar-studio-media'
        AND public.avatar_storage_path_tenant_id(name) IS NOT NULL
        AND public.is_tenant_member(public.avatar_storage_path_tenant_id(name))
    );

CREATE POLICY avatar_studio_media_objects_insert
    ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (
        bucket_id = 'avatar-studio-media'
        AND public.avatar_storage_path_tenant_id(name) IS NOT NULL
        AND public.is_tenant_writer(public.avatar_storage_path_tenant_id(name))
    );

CREATE POLICY avatar_studio_media_objects_update
    ON storage.objects FOR UPDATE TO authenticated
    USING (
        bucket_id = 'avatar-studio-media'
        AND public.avatar_storage_path_tenant_id(name) IS NOT NULL
        AND public.is_tenant_writer(public.avatar_storage_path_tenant_id(name))
    )
    WITH CHECK (
        bucket_id = 'avatar-studio-media'
        AND public.avatar_storage_path_tenant_id(name) IS NOT NULL
        AND public.is_tenant_writer(public.avatar_storage_path_tenant_id(name))
    );

CREATE POLICY avatar_studio_media_objects_delete
    ON storage.objects FOR DELETE TO authenticated
    USING (
        bucket_id = 'avatar-studio-media'
        AND public.avatar_storage_path_tenant_id(name) IS NOT NULL
        AND public.is_tenant_owner_or_admin(public.avatar_storage_path_tenant_id(name))
    );

COMMENT ON TABLE public.media_voice_consents IS
    'Zweckbezogene Einwilligungsnachweise fuer Bildrechte, Stimmklone, Live-Avatar und externe KI-Verarbeitung (SHA-256-Nachweis, unwiderruflicher Revoke-Lock).';
COMMENT ON TABLE public.avatar_studio_avatars IS
    'Persistente Avatare je Mandant fuer Avatar Studio und digitale Mitarbeiter (Art.-50-KI-Transparenzpflicht fest verankert).';
COMMENT ON TABLE public.avatar_studio_projects IS
    'Persistente Avatar- und Video-Studio-Projekte je Mandant (ersetzt fluechtige Edge-Worker-Maps).';
COMMENT ON TABLE public.avatar_studio_media IS
    'Mandantengetrennter Medienindex auf den privaten Storage-Bucket avatar-studio-media (<tenant_uuid>/...).';
COMMENT ON TABLE public.digital_employee_profiles IS
    'Gemeinsames Profil eines digitalen Mitarbeiters (1:1 zu public.bots) fuer Telefon, Website-Live-Avatar, Webchat, WhatsApp, E-Mail und interne Prozesse.';
COMMENT ON TABLE public.webhook_event_dedup IS
    'Atomare Idempotenz-Tabelle fuer eingehende Provider-Webhooks (Schreibpfad exklusiv ueber claim_webhook_event / service_role).';

COMMIT;
