-- Voice 100, nur nach separater Freigabe und Rücknahme der Edge-Version.
-- Kein automatischer Rollback bei vorhandener Nutzung oder veränderten Produktwerten.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $check$
DECLARE
  target uuid;
BEGIN
  SELECT id INTO target FROM public.products
    WHERE stripe_price_id='internal_voice_agent_voice_100' FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.entitlement_grants WHERE product_id=target
    OR plan_key='voice_agent_voice_100') OR EXISTS (
    SELECT 1 FROM public.bot_usage_reservations WHERE metadata->>'offer_id'='voice_100'
  ) THEN
    RAISE EXCEPTION 'Voice 100 has grants or usage. Manual reconciliation required.';
  END IF;
  IF target IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.products WHERE id=target
        AND name='Sync & AI Voice 100' AND default_for_plan_key IS NULL)
       OR (SELECT count(*) FROM public.product_entitlements WHERE product_id=target)<>3
       OR (SELECT count(*) FROM public.product_entitlements pe
         JOIN public.entitlements e ON e.id=pe.entitlement_id WHERE pe.product_id=target
         AND ((e.key IN ('bots.enabled','bots.voice') AND pe.value=1)
           OR (e.key='limit.bot_voice_minutes_monthly' AND pe.value=100)))<>3 THEN
      RAISE EXCEPTION 'Unexpected Voice 100 configuration';
    END IF;
    DELETE FROM public.product_entitlements WHERE product_id=target;
    DELETE FROM public.products WHERE id=target;
  END IF;
END;
$check$;
DROP FUNCTION IF EXISTS public.voice100_call_reserve(uuid,uuid,text,text,numeric,jsonb);
DROP FUNCTION IF EXISTS public.voice100_available(numeric,numeric,numeric,numeric);
COMMIT;
