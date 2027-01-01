-- Run only after separate authorization and before any customer activation.
BEGIN;
DO $guard$
DECLARE target uuid;
BEGIN
  SELECT id INTO STRICT target FROM public.products
    WHERE stripe_price_id='internal_voice_agent_voice_100' AND name='Sync & AI Voice 100' FOR UPDATE;
  IF EXISTS(SELECT 1 FROM public.entitlement_grants WHERE product_id=target)
  THEN RAISE EXCEPTION 'Voice 100 has grants; reconcile first'; END IF;
  DELETE FROM public.product_entitlements pe USING public.entitlements e
    WHERE pe.product_id=target AND e.id=pe.entitlement_id AND e.key='limit.bots' AND pe.value=1;
END;
$guard$;
COMMIT;
