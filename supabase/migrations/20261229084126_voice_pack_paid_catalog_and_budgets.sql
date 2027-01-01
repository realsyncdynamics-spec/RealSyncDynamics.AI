-- Separate catalogue for prepaid voice periods. No changes to existing product rows.
CREATE FUNCTION public.voice_pack_catalog()
RETURNS TABLE(offer text,kind text,minutes int,cents int,price text,product text)
LANGUAGE sql IMMUTABLE SET search_path='' AS $catalog$
VALUES
 ('voice_100','base',100,4900,'price_1UrmugREjTWueUcGVnxPFIEj','prod_Vta4RTCzdBcT9A'),
 ('voice_250','base',250,10900,'price_1UrvwZREjTWueUcGZfwZJqIP','prod_VtjPxOCEnOhAhj'),
 ('voice_500','base',500,19900,'price_1UrvwaREjTWueUcGZ23aFIOu','prod_VtjPsRgOyPiibY'),
 ('voice_1000','base',1000,36900,'price_1UrvwbREjTWueUcGsiOmSkEy','prod_VtjPuiw0BUPJha'),
 ('voice_2500','base',2500,84900,'price_1UrvwcREjTWueUcGcYtCibVk','prod_VtjP0WOlgo5wRo'),
 ('voice_5000','base',5000,159900,'price_1UrvwdREjTWueUcGrz4Qur47','prod_VtjPARXt0Mt3UY'),
 ('voice_topup_250','topup',250,11900,'price_1UrvwdREjTWueUcGNlusArex','prod_VtjPN0r7SVFPas'),
 ('voice_avatar','avatar',0,4900,'price_1UrvweREjTWueUcGkvIMZFqs','prod_VtjPfkR89gOQbf');
$catalog$;

INSERT INTO public.products(stripe_price_id,name)
SELECT 'internal_voice_agent_'||offer,'Sync & AI '||
 CASE kind WHEN 'base' THEN 'Voice '||minutes WHEN 'topup' THEN 'Voice – 250 Zusatzminuten' ELSE 'Voice – Avatar-Erweiterung' END
FROM public.voice_pack_catalog() WHERE offer<>'voice_100'
ON CONFLICT(stripe_price_id) DO NOTHING;

-- Add-ons never confer standalone access. Their effects are calculated only for paid periods.
INSERT INTO public.product_entitlements(product_id,entitlement_id,value)
SELECT p.id,e.id,CASE WHEN e.key='limit.bot_voice_minutes_monthly' THEN c.minutes ELSE 1 END
FROM public.voice_pack_catalog() c
JOIN public.products p ON p.stripe_price_id='internal_voice_agent_'||c.offer
CROSS JOIN public.entitlements e
WHERE c.kind='base' AND c.offer<>'voice_100'
 AND e.key IN ('bots.enabled','bots.voice','limit.bots','limit.bot_voice_minutes_monthly')
ON CONFLICT(product_id,entitlement_id) DO NOTHING;

DO $check$
BEGIN
 IF (SELECT count(*) FROM public.voice_pack_catalog() c
 JOIN public.products p ON p.stripe_price_id='internal_voice_agent_'||c.offer
 JOIN public.product_entitlements pe ON pe.product_id=p.id
 JOIN public.entitlements e ON e.id=pe.entitlement_id
 WHERE c.kind='base' AND ((e.key='limit.bot_voice_minutes_monthly' AND pe.value=c.minutes)
 OR (e.key IN ('bots.enabled','bots.voice','limit.bots') AND pe.value=1)))<>24
 THEN RAISE EXCEPTION 'Voice catalogue mismatch'; END IF;
END;
$check$;

CREATE FUNCTION public.voice_pack_periods(p_tenant_id uuid)
RETURNS TABLE(offer text,kind text,minutes int,customer text,subscription text,starts timestamptz,ends timestamptz)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $period$
SELECT c.offer,c.kind,c.minutes,g.stripe_customer_id,g.stripe_subscription_id,
 to_timestamp((line#>>'{period,start}')::bigint),to_timestamp((line#>>'{period,end}')::bigint)
FROM public.entitlement_grants g
JOIN public.products p ON p.id=g.product_id
JOIN public.voice_pack_catalog() c ON p.stripe_price_id='internal_voice_agent_'||c.offer
JOIN public.stripe_invoices i ON i.stripe_subscription_id=g.stripe_subscription_id
 AND i.stripe_customer_id=g.stripe_customer_id
CROSS JOIN LATERAL jsonb_array_elements(i.raw#>'{lines,data}') line
WHERE g.tenant_id=p_tenant_id AND g.source='voice_subscription'
 AND g.plan_key='voice_agent_'||c.offer AND c.kind IN ('base','avatar')
 AND g.status='active' AND g.revoked_at IS NULL AND (g.expires_at IS NULL OR g.expires_at>now())
 AND g.quantity=1 AND (i.tenant_id IS NULL OR i.tenant_id=p_tenant_id)
 AND i.status='paid' AND i.amount_paid_cents=c.cents AND i.amount_remaining_cents=0
 AND i.currency='eur' AND i.raw->>'livemode'='true'
 AND i.billing_reason IN ('subscription_create','subscription_cycle')
 AND jsonb_array_length(i.raw#>'{lines,data}')=1 AND i.raw#>>'{lines,has_more}'='false'
 AND line->>'quantity'='1'
 AND coalesce(line#>>'{pricing,price_details,price}',line#>>'{price,id}')=c.price
 AND (line#>>'{period,start}')::bigint<=extract(epoch from now())
 AND (line#>>'{period,end}')::bigint>extract(epoch from now())
 AND (line#>>'{period,end}')::bigint-(line#>>'{period,start}')::bigint BETWEEN 2332800 AND 2764800;
$period$;

CREATE FUNCTION public.voice_pack_budget(p_tenant_id uuid)
 RETURNS TABLE(period_from timestamp with time zone, period_until timestamp with time zone, seconds_left numeric, euros_left numeric, fx numeric, phone_rate numeric, ai_rate numeric, max_call integer, max_parallel integer,offer_id text,base_seconds numeric,bonus_seconds numeric,avatar_active boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_count int; v_customer text; v_subscription text;
  lim public.bot_usage_limits%ROWTYPE;
  used_seconds numeric;
  used_ai numeric;
BEGIN
  PERFORM public.bot_usage_assert_internal();
  PERFORM pg_advisory_xact_lock(hashtextextended(p_tenant_id::text || ':cost',0));
  SELECT count(*),min(starts),min(ends),min(customer),min(subscription),min(offer),min(minutes)*60
    INTO v_count,period_from,period_until,v_customer,v_subscription,offer_id,base_seconds
    FROM public.voice_pack_periods(p_tenant_id) WHERE kind='base';
  IF v_count<>1 THEN RETURN; END IF;
  SELECT EXISTS (SELECT 1 FROM public.voice_pack_periods(p_tenant_id) a
    WHERE a.kind='avatar' AND a.customer=v_customer) INTO avatar_active;
  SELECT count(DISTINCT g.stripe_payment_intent_id)*15000::numeric INTO bonus_seconds
  FROM public.entitlement_grants g JOIN public.products p ON p.id=g.product_id
  WHERE g.tenant_id=p_tenant_id AND g.source='one_time_purchase' AND g.plan_key='voice_topup_250'
    AND p.stripe_price_id='internal_voice_agent_voice_topup_250'
    AND g.stripe_customer_id=v_customer AND g.stripe_subscription_id=v_subscription
    AND g.stripe_checkout_session_id=g.purchase_reference AND g.stripe_payment_intent_id LIKE 'pi_%'
    AND g.status='active' AND g.revoked_at IS NULL AND g.currency='eur'
    AND g.amount_total_cents=11900 AND g.quantity=1 AND g.expires_at=period_until
    AND g.granted_at>=period_from AND g.granted_at<period_until;
  SELECT * INTO lim FROM public.bot_usage_limits WHERE tenant_id=p_tenant_id;
  -- No implicit opt-in for missing or manually restricted configurations.
  IF NOT FOUND OR NOT coalesce(lim.config_source LIKE 'seed:%' OR lim.config_source LIKE 'backfill:%',false)
     OR coalesce(lim.voice_max_concurrent_calls,0)<1 OR coalesce(lim.voice_max_call_seconds,0)<1
     OR coalesce(lim.eur_per_usd,0)<=0 OR coalesce(lim.voice_cost_usd_per_minute,0)<=0
     OR coalesce(lim.ai_cost_usd_per_minute_estimate,0)<=0 THEN RETURN; END IF;
  -- Explicit channel limits need a separate decision before enabling this profile.
  IF EXISTS (SELECT 1 FROM public.bot_usage_channel_limits c WHERE c.tenant_id=p_tenant_id AND c.channel='voice') THEN RETURN; END IF;
  fx:=lim.eur_per_usd;
  phone_rate:=lim.voice_cost_usd_per_minute;
  ai_rate:=lim.ai_cost_usd_per_minute_estimate;
  max_call:=lim.voice_max_call_seconds;
  max_parallel:=lim.voice_max_concurrent_calls;
  -- A single snapshot includes both open reservations and settled ledger entries.
  WITH spending AS (
    SELECT r.resource, CASE WHEN r.status='open' THEN r.reserved_amount
        ELSE coalesce((SELECT sum(l.amount) FROM public.bot_usage_ledger l
                       WHERE l.tenant_id=p_tenant_id AND l.reservation_id=r.id
                         AND l.resource=r.resource),0) END AS amount
    FROM public.bot_usage_reservations r
    WHERE r.tenant_id=p_tenant_id AND r.metadata->>'offer_id' IN (SELECT c.offer FROM public.voice_pack_catalog() c WHERE c.kind='base')
      AND r.created_at>=period_from AND r.created_at<period_until
  )
  SELECT greatest(0,coalesce(sum(amount) FILTER (WHERE resource='voice_seconds'),0)),
         greatest(0,coalesce(sum(amount) FILTER (WHERE resource='ai_usd'),0))
    INTO used_seconds,used_ai FROM spending;
  seconds_left:=greatest(0,base_seconds+bonus_seconds-used_seconds);
  euros_left:=greatest(0,(base_seconds+bonus_seconds)/300-fx*(used_seconds*phone_rate/60+used_ai));
  RETURN NEXT;
END;
$function$;
CREATE FUNCTION public.voice_pack_reserve_paid(p_tenant_id uuid, p_bot_id uuid, p_provider text, p_call_ref text, p_plan_seconds_monthly numeric, p_metadata jsonb DEFAULT '{}'::jsonb)
 RETURNS TABLE(decision text, reservation_id uuid, reserved_amount numeric, reason text, used_day numeric, used_month numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  b record;
  allowance numeric;
  prev public.bot_usage_reservations%ROWTYPE;
BEGIN
  PERFORM public.bot_usage_assert_internal();
  decision:='deny'; reason:='invalid';
  IF coalesce(p_plan_seconds_monthly,0)<=0 OR nullif(btrim(p_call_ref),'') IS NULL
    OR p_provider IS NULL OR p_provider NOT IN ('twilio','test')
    OR jsonb_typeof(p_metadata) IS DISTINCT FROM 'object'
    OR NOT EXISTS (SELECT 1 FROM public.bots WHERE id=p_bot_id AND tenant_id=p_tenant_id)
    THEN RETURN NEXT; RETURN; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_tenant_id::text || ':cost',0));
  PERFORM pg_advisory_xact_lock(hashtextextended(p_tenant_id::text || ':voice_seconds',0));
  SELECT * INTO b FROM public.voice_pack_budget(p_tenant_id);
  IF NOT FOUND OR b.base_seconds IS DISTINCT FROM p_plan_seconds_monthly THEN reason:='invalid_config'; RETURN NEXT; RETURN; END IF;
  SELECT * INTO prev FROM public.bot_usage_reservations r
    WHERE r.resource='voice_seconds' AND r.provider=p_provider AND r.external_ref=p_call_ref;
  IF FOUND THEN
    IF prev.tenant_id=p_tenant_id AND prev.bot_id=p_bot_id AND prev.status='open'
       AND prev.created_at>=b.period_from AND prev.metadata->>'offer_id'=b.offer_id THEN
      decision:='existing'; reservation_id:=prev.id; reserved_amount:=prev.reserved_amount; reason:='open';
    END IF;
    RETURN NEXT; RETURN;
  END IF;
  allowance:=floor(least(b.seconds_left,b.max_call,extract(epoch from b.period_until-clock_timestamp()),
                         b.euros_left*60/(b.fx*(b.phone_rate+b.ai_rate))));
  IF allowance<1 THEN
    reason:=CASE WHEN b.seconds_left<1 THEN 'monthly_budget' ELSE 'cost_budget' END;
    RETURN NEXT; RETURN;
  END IF;
  RETURN QUERY SELECT * FROM public.bot_usage_reserve(p_tenant_id,p_bot_id,'voice_seconds',
    p_provider,p_call_ref,allowance,allowance::integer+900,NULL,NULL,b.max_parallel,
    p_metadata || jsonb_build_object('channel','voice','offer_id',b.offer_id,
      'period_start',b.period_from,'period_end',b.period_until,
      'voice_cost_usd_per_minute',b.phone_rate,'eur_per_usd',b.fx));
END;
$function$;
CREATE FUNCTION public.voice_pack_reserve_ai(p_tenant_id uuid, p_bot_id uuid, p_request_ref text, p_max_usd numeric, p_metadata jsonb)
 RETURNS TABLE(decision text, reservation_id uuid, reserved_amount numeric, reason text, used_day numeric, used_month numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE b record;
BEGIN
  PERFORM public.bot_usage_assert_internal();
  decision:='deny'; reason:='invalid';
  IF p_metadata->>'channel' IS DISTINCT FROM 'voice' OR coalesce(p_max_usd,0)<=0
     OR nullif(btrim(p_request_ref),'') IS NULL THEN RETURN NEXT; RETURN; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_tenant_id::text || ':cost',0));
  PERFORM pg_advisory_xact_lock(hashtextextended(p_tenant_id::text || ':ai_usd',0));
  SELECT * INTO b FROM public.voice_pack_budget(p_tenant_id);
  IF NOT FOUND THEN reason:='invalid_config'; RETURN NEXT; RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.bot_usage_reservations r
    WHERE r.tenant_id=p_tenant_id AND r.bot_id=p_bot_id AND r.resource='voice_seconds'
      AND r.provider='twilio' AND r.external_ref=p_metadata->>'call_ref'
      AND r.metadata->>'offer_id'=b.offer_id AND r.status='open' AND r.created_at>=b.period_from
      AND clock_timestamp()<least(b.period_until,r.created_at+r.reserved_amount::double precision*interval '1 second'))
    THEN RETURN NEXT; RETURN; END IF;
  IF p_max_usd*b.fx>b.euros_left THEN reason:='cost_budget'; RETURN NEXT; RETURN; END IF;
  RETURN QUERY SELECT * FROM public.bot_usage_reserve(p_tenant_id,p_bot_id,'ai_usd','llm',
    p_request_ref,p_max_usd,600,NULL,NULL,NULL,p_metadata || jsonb_build_object(
      'offer_id',b.offer_id,'period_start',b.period_from,'period_end',b.period_until));
END;
$function$;
REVOKE ALL ON FUNCTION public.voice_pack_catalog() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.voice_pack_catalog() TO service_role;
REVOKE ALL ON FUNCTION public.voice_pack_periods(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.voice_pack_periods(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.voice_pack_budget(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.voice_pack_budget(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.voice_pack_reserve_paid(uuid,uuid,text,text,numeric,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.voice_pack_reserve_paid(uuid,uuid,text,text,numeric,jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.voice_pack_reserve_ai(uuid,uuid,text,numeric,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.voice_pack_reserve_ai(uuid,uuid,text,numeric,jsonb) TO service_role;
