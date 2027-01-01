-- Run ONLY against a fresh disposable Postgres database named realsync_p0_test_*.
-- psql -X -v ON_ERROR_STOP=1 "$EMPLOYEE_P0_TEST_DB_URL" -f test/db/digital-employee-p0.integration.sql
-- Minimal Supabase-shaped fixture, NOT a test against the complete migration chain.
\set ON_ERROR_STOP on
DO $$ BEGIN
  IF current_database() NOT LIKE 'realsync_p0_test_%' OR to_regclass('public.bots') IS NOT NULL THEN
    RAISE EXCEPTION 'requires an empty, disposable realsync_p0_test_* database';
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END $$;
CREATE SCHEMA auth;
CREATE SCHEMA storage;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE TABLE public.tenants (id uuid PRIMARY KEY);
CREATE TABLE public.memberships (tenant_id uuid REFERENCES public.tenants, user_id uuid REFERENCES auth.users, role text);
CREATE TABLE public.bots (id uuid PRIMARY KEY, tenant_id uuid REFERENCES public.tenants, enabled boolean DEFAULT true);
CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
CREATE TABLE storage.objects (id uuid DEFAULT gen_random_uuid(), bucket_id text REFERENCES storage.buckets, name text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
CREATE FUNCTION public.is_tenant_member(t uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.memberships WHERE tenant_id = t AND user_id = auth.uid());
$$;
CREATE FUNCTION public.is_tenant_writer(t uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.memberships WHERE tenant_id = t AND user_id = auth.uid() AND role IN ('owner','admin','editor','dpo'));
$$;
GRANT USAGE ON SCHEMA public, auth, storage TO authenticated, anon, service_role;
GRANT SELECT ON public.bots TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO authenticated;
ALTER TABLE public.bots ENABLE ROW LEVEL SECURITY;
CREATE POLICY bots_member_read ON public.bots FOR SELECT TO authenticated USING (public.is_tenant_member(tenant_id));
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO authenticated, service_role;

\ir ../../supabase/migrations/20261220120000_digital_employee_profiles_p0.sql

CREATE FUNCTION pg_temp.assert_p0(ok boolean, message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'P0 assertion failed: %', message; END IF; END;
$$;
SELECT pg_temp.assert_p0(NOT public, 'bucket is private') FROM storage.buckets WHERE id = 'employee-media';
SELECT pg_temp.assert_p0(NOT has_table_privilege('service_role','public.media_voice_consents','DELETE'), 'default grants cannot delete evidence');

BEGIN;
INSERT INTO public.tenants VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
INSERT INTO auth.users VALUES ('11111111-1111-4111-8111-111111111111'), ('22222222-2222-4222-8222-222222222222'), ('33333333-3333-4333-8333-333333333333');
INSERT INTO public.memberships VALUES
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111','owner'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','22222222-2222-4222-8222-222222222222','owner'),
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','33333333-3333-4333-8333-333333333333','viewer_auditor');
INSERT INTO public.bots (id, tenant_id) VALUES
 ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
 ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
INSERT INTO public.digital_employee_profiles (bot_id, tenant_id) VALUES
 ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
INSERT INTO public.media_voice_consents (id, tenant_id, bot_id, purpose, status, media_object_path, evidence_object_path, verified_by, verified_at)
VALUES ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
 'cccccccc-cccc-4ccc-8ccc-cccccccccccc','avatar_display','verified',
 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/cccccccc-cccc-4ccc-8ccc-cccccccccccc/avatars/photo.webp',
 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/cccccccc-cccc-4ccc-8ccc-cccccccccccc/consents/proof.pdf',
 '11111111-1111-4111-8111-111111111111',now());

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
INSERT INTO public.digital_employee_profiles (bot_id, tenant_id)
VALUES ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
SELECT pg_temp.assert_p0(count(*) = 1, 'tenant A sees only its profile') FROM public.digital_employee_profiles;
SELECT pg_temp.assert_p0(bool_and(kill_switch_engaged), 'new profiles start paused') FROM public.digital_employee_profiles;
SELECT pg_temp.assert_p0(public.can_access_employee_media(
 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/cccccccc-cccc-4ccc-8ccc-cccccccccccc/avatars/photo.webp',false), 'verified media allowed');
DO $$ BEGIN
  BEGIN
    INSERT INTO public.media_voice_consents (tenant_id) VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    RAISE EXCEPTION 'client verified its own consent';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.webhook_event_dedup (provider) VALUES ('client');
    RAISE EXCEPTION 'client poisoned dedup ledger';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.claim_employee_webhook_event('test','account','event','cccccccc-cccc-4ccc-8ccc-cccccccccccc');
    RAISE EXCEPTION 'client claimed a provider event';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE public.digital_employee_profiles SET tenant_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    RAISE EXCEPTION 'tenant identity changed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;

-- Viewer can read, but cannot update or upload a media object.
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',true);
WITH changed AS (UPDATE public.digital_employee_profiles SET operating_mode='local' RETURNING 1)
SELECT pg_temp.assert_p0(count(*)=0, 'viewer cannot update') FROM changed;
DO $$ BEGIN
  BEGIN
    INSERT INTO storage.objects (bucket_id,name) VALUES ('employee-media',
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/cccccccc-cccc-4ccc-8ccc-cccccccccccc/avatars/photo.webp');
    RAISE EXCEPTION 'viewer uploaded media';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.revoke_employee_media_consent('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');
    RAISE EXCEPTION 'viewer revoked consent';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;

SELECT set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
SELECT pg_temp.assert_p0(NOT public.can_access_employee_media(
 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/cccccccc-cccc-4ccc-8ccc-cccccccccccc/avatars/photo.webp',false), 'foreign media denied');
DO $$ BEGIN
  BEGIN
    PERFORM public.revoke_employee_media_consent('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');
    RAISE EXCEPTION 'foreign user revoked consent';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
SELECT public.revoke_employee_media_consent('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');
SELECT public.revoke_employee_media_consent('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');
SELECT pg_temp.assert_p0(NOT public.can_access_employee_media(
 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/cccccccc-cccc-4ccc-8ccc-cccccccccccc/avatars/photo.webp',false), 'revocation blocks later reads');

RESET ROLE;
-- The composite FK also protects against a privileged handler mixing tenants.
DO $$ BEGIN
  BEGIN
    INSERT INTO public.media_voice_consents (tenant_id,bot_id,purpose,media_object_path,evidence_object_path)
    VALUES ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','cccccccc-cccc-4ccc-8ccc-cccccccccccc','avatar_display',
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/cccccccc-cccc-4ccc-8ccc-cccccccccccc/avatars/x.webp',
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/cccccccc-cccc-4ccc-8ccc-cccccccccccc/consents/x.pdf');
    RAISE EXCEPTION 'cross-tenant bot accepted';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    UPDATE public.digital_employee_profiles SET avatar_consent_id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
    WHERE bot_id='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    RAISE EXCEPTION 'cross-tenant consent binding accepted';
  EXCEPTION WHEN insufficient_privilege OR foreign_key_violation THEN NULL; END;
  BEGIN
    UPDATE public.media_voice_consents SET status='verified',revoked_at=NULL WHERE id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
    RAISE EXCEPTION 'revoked consent resurrected';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;

SET LOCAL ROLE service_role;
SELECT pg_temp.assert_p0(public.claim_employee_webhook_event('test','account','evt-1','cccccccc-cccc-4ccc-8ccc-cccccccccccc'), 'first delivery claimed');
SELECT pg_temp.assert_p0(NOT public.claim_employee_webhook_event('test','account','evt-1','cccccccc-cccc-4ccc-8ccc-cccccccccccc'), 'duplicate delivery rejected');
SELECT pg_temp.assert_p0(count(*)=1, 'one receipt per event') FROM public.webhook_event_dedup;
DO $$ BEGIN
  BEGIN
    PERFORM public.claim_employee_webhook_event('test','account','evt-1','dddddddd-dddd-4ddd-8ddd-dddddddddddd');
    RAISE EXCEPTION 'duplicate reassigned to another bot';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
ROLLBACK;

-- After fixture rollback all P0 tables are empty; safe schema rollback succeeds.
SET realsync.allow_employee_p0_rollback = 'on';
\ir ../../supabase/rollback/20261220120000_digital_employee_profiles_p0.sql
SELECT pg_temp.assert_p0(to_regclass('public.digital_employee_profiles') IS NULL, 'P0 schema removed');
SELECT pg_temp.assert_p0(to_regclass('public.bots') IS NOT NULL, 'existing bot table retained');
\echo 'P0 minimal-fixture checks and empty rollback passed; full Supabase/Storage and parallel delivery tests still required.'
