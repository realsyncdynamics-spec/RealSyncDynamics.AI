-- Only after restoring the previous Edge code and reconciling all calls.
BEGIN;
DO $guard$
BEGIN
 IF EXISTS (SELECT 1 FROM public.bot_usage_reservations WHERE metadata->>'offer_id'='voice_100' AND status='open') THEN
   RAISE EXCEPTION 'Voice 100 reservations still open';
 END IF;
END;
$guard$;
DROP FUNCTION IF EXISTS public.voice100_reserve_ai(uuid,uuid,text,numeric,jsonb);
DROP FUNCTION IF EXISTS public.voice100_reserve_paid(uuid,uuid,text,text,numeric,jsonb);
DROP FUNCTION IF EXISTS public.voice100_budget(uuid);
COMMIT;
