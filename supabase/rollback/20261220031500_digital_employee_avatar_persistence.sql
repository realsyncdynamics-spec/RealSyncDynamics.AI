-- Rollback fuer 20261220031500_digital_employee_avatar_persistence.sql
-- NUR nach ausdruecklicher Einzel-Freigabe des Eigentuemers und nur solange keine
-- produktiven Kundendaten in den neuen Tabellen liegen (AGENTS.md).

BEGIN;

DROP POLICY IF EXISTS avatar_studio_media_objects_delete ON storage.objects;
DROP POLICY IF EXISTS avatar_studio_media_objects_update ON storage.objects;
DROP POLICY IF EXISTS avatar_studio_media_objects_insert ON storage.objects;
DROP POLICY IF EXISTS avatar_studio_media_objects_select ON storage.objects;

DROP FUNCTION IF EXISTS public.avatar_storage_path_tenant_id(text);
DROP FUNCTION IF EXISTS public.claim_webhook_event(text, text, text, uuid, uuid);

DROP TABLE IF EXISTS public.webhook_event_dedup;
DROP TABLE IF EXISTS public.digital_employee_profiles;
DROP TABLE IF EXISTS public.avatar_studio_media;
DROP TABLE IF EXISTS public.avatar_studio_projects;
DROP TABLE IF EXISTS public.avatar_studio_avatars;
DROP TABLE IF EXISTS public.media_voice_consents;

DROP FUNCTION IF EXISTS public.digital_employee_enforce_tenant_consistency();
DROP FUNCTION IF EXISTS public.media_voice_consents_guard();

-- Hinweis: Der leere private Bucket `avatar-studio-media` in `storage.buckets`
-- bleibt analog zu `20260907120000_storage_revoke_open_bucket_policy.sql` ohne
-- Policies gesperrt bestehen (kein destruktives Storage-Bucket-DROP).

COMMIT;
