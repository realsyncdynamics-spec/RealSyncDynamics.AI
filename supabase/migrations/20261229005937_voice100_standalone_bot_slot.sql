-- Voice 100 standalone. One bot slot via the existing non-additive product resolver.
DO $slot$
DECLARE
  target uuid;
  slot_key uuid;
BEGIN
  SELECT id INTO STRICT target FROM public.products
    WHERE stripe_price_id='internal_voice_agent_voice_100' AND name='Sync & AI Voice 100' FOR UPDATE;
  SELECT id INTO STRICT slot_key FROM public.entitlements WHERE key='limit.bots' AND kind='limit';
  IF (SELECT count(*) FROM public.product_entitlements pe
      JOIN public.entitlements e ON e.id=pe.entitlement_id
      WHERE pe.product_id=target AND ((e.key IN ('bots.enabled','bots.voice') AND pe.value=1)
      OR (e.key='limit.bot_voice_minutes_monthly' AND pe.value=100)))<>3
  THEN RAISE EXCEPTION 'Voice 100 prerequisite missing'; END IF;
  INSERT INTO public.product_entitlements(product_id,entitlement_id,value)
    VALUES(target,slot_key,1) ON CONFLICT (product_id,entitlement_id) DO NOTHING;
  IF NOT EXISTS (SELECT 1 FROM public.product_entitlements
    WHERE product_id=target AND entitlement_id=slot_key AND value=1)
  THEN RAISE EXCEPTION 'Unexpected existing bot quota'; END IF;
END;
$slot$;
