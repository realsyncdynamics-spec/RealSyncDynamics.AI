-- P0: additive preparation, not a production activation.
-- Requires memberships SSoT, bots, is_tenant_member and is_tenant_writer.
-- Consent verification is a trusted backend operation; a checkbox cannot verify it.
BEGIN;

CREATE UNIQUE INDEX digital_employee_bots_id_tenant_idx ON public.bots (id, tenant_id);

CREATE TABLE public.media_voice_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  bot_id uuid NOT NULL,
  purpose text NOT NULL CHECK (purpose IN ('avatar_display', 'voice_synthesis')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'revoked')),
  media_object_path text NOT NULL,
  evidence_object_path text NOT NULL,
  verified_by uuid REFERENCES auth.users(id),
  verified_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, bot_id, tenant_id),
  FOREIGN KEY (bot_id, tenant_id) REFERENCES public.bots(id, tenant_id),
  CHECK (media_object_path LIKE tenant_id::text || '/' || bot_id::text ||
    CASE purpose WHEN 'avatar_display' THEN '/avatars/%' ELSE '/voices/%' END),
  CHECK (media_object_path !~ '(^|/)\.\.?(/|$)' AND media_object_path !~ '//'),
  CHECK (evidence_object_path LIKE tenant_id::text || '/' || bot_id::text || '/consents/%'),
  CHECK (evidence_object_path !~ '(^|/)\.\.?(/|$)' AND evidence_object_path !~ '//'),
  CHECK (status <> 'verified' OR (verified_by IS NOT NULL AND verified_at IS NOT NULL)),
  CHECK ((status = 'revoked') = (revoked_at IS NOT NULL)),
  CHECK (expires_at IS NULL OR expires_at > created_at)
);
CREATE INDEX media_voice_consents_tenant_bot_idx ON public.media_voice_consents (tenant_id, bot_id);

CREATE TABLE public.digital_employee_profiles (
  bot_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  avatar_mode text NOT NULL DEFAULT 'none' CHECK (avatar_mode IN ('none', '2.5d-photo', '3d-model')),
  avatar_asset_path text,
  avatar_sculpt_json jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(avatar_sculpt_json) = 'object'),
  active_channels jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(active_channels) = 'object'),
  avatar_consent_id uuid,
  voice_consent_id uuid,
  operating_mode text NOT NULL DEFAULT 'cloud' CHECK (operating_mode IN ('cloud', 'local')),
  kill_switch_engaged boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (bot_id, tenant_id) REFERENCES public.bots(id, tenant_id) ON DELETE CASCADE,
  FOREIGN KEY (avatar_consent_id, bot_id, tenant_id) REFERENCES public.media_voice_consents(id, bot_id, tenant_id),
  FOREIGN KEY (voice_consent_id, bot_id, tenant_id) REFERENCES public.media_voice_consents(id, bot_id, tenant_id),
  CHECK (avatar_asset_path IS NULL OR (
    avatar_asset_path LIKE tenant_id::text || '/' || bot_id::text || '/avatars/%'
    AND avatar_asset_path !~ '(^|/)\.\.?(/|$)' AND avatar_asset_path !~ '//')),
  CHECK (avatar_mode = 'none' OR (avatar_asset_path IS NOT NULL AND avatar_consent_id IS NOT NULL)),
  CHECK ((active_channels - ARRAY['phone','live_avatar_web','webchat','whatsapp','email','internal']) = '{}'::jsonb),
  CHECK (jsonb_path_query_array(active_channels, '$.* ? (@.type() != "boolean")') = '[]'::jsonb)
);
CREATE INDEX digital_employee_profiles_tenant_idx ON public.digital_employee_profiles (tenant_id);

-- This ledger records receipt, not completion of a business action. Only a
-- verified provider handler may claim an event. No browser write privilege.
CREATE TABLE public.webhook_event_dedup (
  provider text NOT NULL CHECK (char_length(provider) BETWEEN 1 AND 64),
  provider_account_id text NOT NULL CHECK (char_length(provider_account_id) BETWEEN 1 AND 256),
  event_id text NOT NULL CHECK (char_length(event_id) BETWEEN 1 AND 512),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  bot_id uuid NOT NULL,
  state text NOT NULL DEFAULT 'received' CHECK (state IN ('received','processing','completed','failed')),
  received_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  PRIMARY KEY (provider, provider_account_id, event_id),
  FOREIGN KEY (bot_id, tenant_id) REFERENCES public.bots(id, tenant_id),
  CHECK ((state = 'completed') = (completed_at IS NOT NULL))
);
CREATE INDEX webhook_event_dedup_tenant_time_idx ON public.webhook_event_dedup (tenant_id, received_at);

ALTER TABLE public.digital_employee_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.digital_employee_profiles FORCE ROW LEVEL SECURITY;
ALTER TABLE public.media_voice_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.media_voice_consents FORCE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_event_dedup ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_event_dedup FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.digital_employee_profiles, public.media_voice_consents, public.webhook_event_dedup
  FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON public.digital_employee_profiles TO authenticated;
GRANT SELECT ON public.media_voice_consents, public.webhook_event_dedup TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.digital_employee_profiles, public.media_voice_consents, public.webhook_event_dedup TO service_role;

CREATE POLICY digital_employee_profiles_read ON public.digital_employee_profiles FOR SELECT TO authenticated
  USING (public.is_tenant_member(tenant_id));
CREATE POLICY digital_employee_profiles_insert ON public.digital_employee_profiles FOR INSERT TO authenticated
  WITH CHECK (public.is_tenant_member(tenant_id) AND public.is_tenant_writer(tenant_id));
CREATE POLICY digital_employee_profiles_update ON public.digital_employee_profiles FOR UPDATE TO authenticated
  USING (public.is_tenant_member(tenant_id) AND public.is_tenant_writer(tenant_id))
  WITH CHECK (public.is_tenant_member(tenant_id) AND public.is_tenant_writer(tenant_id));
CREATE POLICY media_voice_consents_read ON public.media_voice_consents FOR SELECT TO authenticated
  USING (public.is_tenant_member(tenant_id));
CREATE POLICY webhook_event_dedup_read ON public.webhook_event_dedup FOR SELECT TO authenticated
  USING (public.is_tenant_member(tenant_id));

CREATE FUNCTION public.claim_employee_webhook_event(
  p_provider text, p_provider_account_id text, p_event_id text, p_bot_id uuid
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE t uuid; claimed integer; existing public.webhook_event_dedup;
BEGIN
  -- Only callable by a trusted handler AFTER provider verification and
  -- server-side account-to-bot resolution. No tenant argument to spoof.
  SELECT tenant_id INTO t FROM public.bots WHERE id = p_bot_id FOR KEY SHARE;
  IF t IS NULL THEN RAISE EXCEPTION 'webhook bot missing' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.webhook_event_dedup (provider, provider_account_id, event_id, tenant_id, bot_id)
    VALUES (p_provider, p_provider_account_id, p_event_id, t, p_bot_id)
    ON CONFLICT (provider, provider_account_id, event_id) DO NOTHING;
  GET DIAGNOSTICS claimed = ROW_COUNT;
  IF claimed = 1 THEN RETURN true; END IF;
  SELECT * INTO existing FROM public.webhook_event_dedup
    WHERE provider = p_provider AND provider_account_id = p_provider_account_id AND event_id = p_event_id;
  IF existing.tenant_id IS DISTINCT FROM t OR existing.bot_id IS DISTINCT FROM p_bot_id THEN
    RAISE EXCEPTION 'webhook event binding conflict' USING ERRCODE = '42501';
  END IF;
  RETURN false;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_employee_webhook_event(text, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_employee_webhook_event(text, text, text, uuid) TO service_role;

CREATE FUNCTION public.digital_employee_profile_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE c public.media_voice_consents;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.bot_id IS DISTINCT FROM OLD.bot_id OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id) THEN
    RAISE EXCEPTION 'employee identity is immutable' USING ERRCODE = '42501';
  END IF;
  IF NEW.avatar_consent_id IS NOT NULL THEN
    SELECT * INTO c FROM public.media_voice_consents WHERE id = NEW.avatar_consent_id;
    IF NOT FOUND OR c.purpose <> 'avatar_display' OR c.media_object_path IS DISTINCT FROM NEW.avatar_asset_path THEN
      RAISE EXCEPTION 'avatar consent binding invalid' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF NEW.voice_consent_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.media_voice_consents WHERE id = NEW.voice_consent_id AND purpose = 'voice_synthesis'
  ) THEN RAISE EXCEPTION 'voice consent binding invalid' USING ERRCODE = '42501'; END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
CREATE TRIGGER digital_employee_profile_guard BEFORE INSERT OR UPDATE ON public.digital_employee_profiles
  FOR EACH ROW EXECUTE FUNCTION public.digital_employee_profile_guard();

CREATE FUNCTION public.media_voice_consent_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.bot_id IS DISTINCT FROM OLD.bot_id
     OR NEW.purpose IS DISTINCT FROM OLD.purpose OR NEW.media_object_path IS DISTINCT FROM OLD.media_object_path
     OR NEW.evidence_object_path IS DISTINCT FROM OLD.evidence_object_path OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR (OLD.status = 'revoked' AND NEW IS DISTINCT FROM OLD)
     OR (OLD.status = 'verified' AND (NEW.status NOT IN ('verified','revoked')
       OR NEW.verified_by IS DISTINCT FROM OLD.verified_by OR NEW.verified_at IS DISTINCT FROM OLD.verified_at
       OR NEW.expires_at IS DISTINCT FROM OLD.expires_at)) THEN
    RAISE EXCEPTION 'consent evidence is immutable; create a new consent' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER media_voice_consent_guard BEFORE UPDATE ON public.media_voice_consents
  FOR EACH ROW EXECUTE FUNCTION public.media_voice_consent_guard();

CREATE FUNCTION public.revoke_employee_media_consent(p_consent_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE t uuid;
BEGIN
  SELECT tenant_id INTO t FROM public.media_voice_consents WHERE id = p_consent_id FOR UPDATE;
  IF t IS NULL OR NOT public.is_tenant_member(t) OR NOT public.is_tenant_writer(t) THEN
    RAISE EXCEPTION 'consent access denied' USING ERRCODE = '42501';
  END IF;
  UPDATE public.media_voice_consents SET status = 'revoked', revoked_at = now()
    WHERE id = p_consent_id AND status <> 'revoked';
END;
$$;
REVOKE ALL ON FUNCTION public.revoke_employee_media_consent(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_employee_media_consent(uuid) TO authenticated;

-- Bucket names must be new: a conflicting pre-existing bucket aborts the transaction.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('employee-media', 'employee-media', false, 20971520,
  ARRAY['image/jpeg','image/png','image/webp','audio/mpeg','audio/wav','model/gltf-binary','application/pdf']);

-- Raw evidence is deliberately service-only. Avatars/voices are accessible
-- using a user JWT only while a matching verified consent is current.
CREATE FUNCTION public.can_access_employee_media(p_path text, p_write boolean) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.media_voice_consents c
    WHERE c.media_object_path = p_path AND c.status = 'verified'
      AND c.verified_at <= now() AND (c.expires_at IS NULL OR c.expires_at > now())
      AND public.is_tenant_member(c.tenant_id)
      AND (NOT p_write OR public.is_tenant_writer(c.tenant_id))
  );
$$;
REVOKE ALL ON FUNCTION public.can_access_employee_media(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_access_employee_media(text, boolean) TO authenticated;
CREATE POLICY employee_media_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'employee-media' AND public.can_access_employee_media(name, false));
CREATE POLICY employee_media_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'employee-media' AND public.can_access_employee_media(name, true));
-- No client UPDATE/DELETE: consent binds an immutable object; replacements need a new path and consent.

COMMENT ON TABLE public.digital_employee_profiles IS 'P0 configuration only. Runtime kill-switch/channel enforcement must be wired and tested separately.';
COMMENT ON TABLE public.webhook_event_dedup IS 'Receipt ledger only; provider signature, account and bot binding precede insert. Receipt is not execution or billing completion.';
COMMIT;
