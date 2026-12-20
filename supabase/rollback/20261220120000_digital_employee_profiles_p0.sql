-- Manual rollback only, after reverting callers. Never deletes evidence or media.
-- Requires: SET realsync.allow_employee_p0_rollback = 'on';
BEGIN;
DO $$ BEGIN
  IF current_setting('realsync.allow_employee_p0_rollback', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'explicit rollback opt-in required';
  END IF;
  LOCK TABLE public.digital_employee_profiles, public.media_voice_consents, public.webhook_event_dedup IN ACCESS EXCLUSIVE MODE;
  LOCK TABLE storage.objects IN SHARE MODE;
  IF EXISTS (SELECT 1 FROM public.digital_employee_profiles)
    OR EXISTS (SELECT 1 FROM public.media_voice_consents)
    OR EXISTS (SELECT 1 FROM public.webhook_event_dedup)
    OR EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'employee-media') THEN
    RAISE EXCEPTION 'rollback refused: P0 contains data; retain schema and revert callers';
  END IF;
END $$;
DROP POLICY employee_media_read ON storage.objects;
DROP POLICY employee_media_insert ON storage.objects;
DROP FUNCTION public.can_access_employee_media(text, boolean);
DROP FUNCTION public.revoke_employee_media_consent(uuid);
DROP FUNCTION public.claim_employee_webhook_event(text, text, text, uuid);
DROP TABLE public.digital_employee_profiles;
DROP FUNCTION public.digital_employee_profile_guard();
DROP TABLE public.webhook_event_dedup;
DROP TABLE public.media_voice_consents;
DROP FUNCTION public.media_voice_consent_guard();
DROP INDEX public.digital_employee_bots_id_tenant_idx;
DELETE FROM storage.buckets WHERE id = 'employee-media';
COMMIT;
