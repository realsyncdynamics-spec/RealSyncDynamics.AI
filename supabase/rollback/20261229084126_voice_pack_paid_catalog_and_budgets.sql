-- Separate authorization required. Restore prior webhooks before rollback.
BEGIN;
DO $guard$
BEGIN
 PERFORM id FROM public.products WHERE stripe_price_id IN ('internal_voice_agent_voice_250','internal_voice_agent_voice_500','internal_voice_agent_voice_1000','internal_voice_agent_voice_2500','internal_voice_agent_voice_5000','internal_voice_agent_voice_topup_250','internal_voice_agent_voice_avatar') FOR UPDATE;
 IF EXISTS (SELECT 1 FROM public.entitlement_grants g JOIN public.products p ON p.id=g.product_id
   WHERE p.stripe_price_id IN ('internal_voice_agent_voice_250','internal_voice_agent_voice_500','internal_voice_agent_voice_1000','internal_voice_agent_voice_2500','internal_voice_agent_voice_5000','internal_voice_agent_voice_topup_250','internal_voice_agent_voice_avatar')) OR EXISTS (SELECT 1 FROM public.bot_usage_reservations
   WHERE status='open' AND metadata->>'offer_id' IN (SELECT offer FROM public.voice_pack_catalog()))
 THEN RAISE EXCEPTION 'Reconcile existing grants and calls first'; END IF;
END;
$guard$;
DROP FUNCTION IF EXISTS public.voice_pack_reserve_ai(uuid,uuid,text,numeric,jsonb);
DROP FUNCTION IF EXISTS public.voice_pack_reserve_paid(uuid,uuid,text,text,numeric,jsonb);
DROP FUNCTION IF EXISTS public.voice_pack_budget(uuid);
DROP FUNCTION IF EXISTS public.voice_pack_periods(uuid);
DROP FUNCTION IF EXISTS public.voice_pack_catalog();
DELETE FROM public.product_entitlements pe USING public.products p, public.entitlements e
 WHERE p.id=pe.product_id AND e.id=pe.entitlement_id AND e.key IN ('bots.enabled','bots.voice','limit.bots','limit.bot_voice_minutes_monthly')
 AND p.stripe_price_id IN ('internal_voice_agent_voice_250','internal_voice_agent_voice_500','internal_voice_agent_voice_1000','internal_voice_agent_voice_2500','internal_voice_agent_voice_5000','internal_voice_agent_voice_topup_250','internal_voice_agent_voice_avatar');
DELETE FROM public.products WHERE stripe_price_id IN ('internal_voice_agent_voice_250','internal_voice_agent_voice_500','internal_voice_agent_voice_1000','internal_voice_agent_voice_2500','internal_voice_agent_voice_5000','internal_voice_agent_voice_topup_250','internal_voice_agent_voice_avatar');
COMMIT;
