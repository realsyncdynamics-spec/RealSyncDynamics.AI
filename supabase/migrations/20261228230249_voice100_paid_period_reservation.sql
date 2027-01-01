-- Isolated monthly telephone offer. No customer grants or changes to existing limits.
insert into public.products(stripe_price_id,name)
values ('internal_voice_agent_voice_100','Sync & AI Voice 100')
on conflict (stripe_price_id) do nothing;

insert into public.product_entitlements(product_id,entitlement_id,value)
select p.id,e.id,v.n from (values
 ('bots.enabled',1),('bots.voice',1),('limit.bot_voice_minutes_monthly',100)
) v(k,n) join public.entitlements e on e.key=v.k
join public.products p on p.stripe_price_id='internal_voice_agent_voice_100'
on conflict (product_id,entitlement_id) do nothing;

do $$
begin
 if (select count(*) from public.products p join public.product_entitlements pe on pe.product_id=p.id
 join public.entitlements e on e.id=pe.entitlement_id
 where p.stripe_price_id='internal_voice_agent_voice_100' and
 ((e.key in ('bots.enabled','bots.voice') and pe.value=1) or
 (e.key='limit.bot_voice_minutes_monthly' and pe.value=100))) <> 3 then
 raise exception 'Voice 100 product mismatch';
 end if;
end $$;

-- Only the server may reserve. Resolve a paid invoice through the standalone
-- subscription grant. Never sum invoices or mint a balance on webhook replay.
CREATE FUNCTION public.voice100_available(p_used numeric,p_cap numeric,p_call_max numeric,p_left numeric)
RETURNS numeric LANGUAGE sql IMMUTABLE STRICT SET search_path TO '' AS $calc$
 SELECT greatest(0,floor(least(least(6000,p_cap)-greatest(0,p_used),p_call_max,p_left)))
$calc$;
REVOKE ALL ON FUNCTION public.voice100_available(numeric,numeric,numeric,numeric) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.voice100_available(numeric,numeric,numeric,numeric) TO service_role;

CREATE FUNCTION public.voice100_call_reserve(p_tenant_id uuid, p_bot_id uuid, p_provider text, p_call_ref text, p_plan_seconds_monthly numeric, p_metadata jsonb DEFAULT '{}'::jsonb)
 RETURNS TABLE(decision text, reservation_id uuid, reserved_amount numeric, reason text, used_day numeric, used_month numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_start timestamptz;
  v_end timestamptz;
  v_count int;
  v_lim         public.bot_usage_limits%ROWTYPE;
  v_month       timestamptz := date_trunc('month', now());
  v_cap         numeric;
  v_amount      numeric;
  v_rate        numeric;
  v_cost_left   numeric;
  v_affordable  numeric;
  v_existing    public.bot_usage_reservations%ROWTYPE;
BEGIN
  PERFORM public.bot_usage_assert_internal();

  IF jsonb_typeof(coalesce(p_metadata,'{}'::jsonb)) <> 'object' OR p_plan_seconds_monthly IS DISTINCT FROM 6000 OR nullif(btrim(p_call_ref),'') IS NULL
     OR p_provider IS NULL OR NOT EXISTS (
       SELECT 1 FROM public.bots b WHERE b.id=p_bot_id AND b.tenant_id=p_tenant_id
     ) THEN
    RETURN QUERY SELECT 'deny'::text,NULL::uuid,NULL::numeric,'invalid'::text,NULL::numeric,NULL::numeric;
    RETURN;
  END IF;

  -- Lock-Reihenfolge wie bei der KI: erst Kosten, dann Ressource (in
  -- bot_usage_reserve).
  PERFORM pg_advisory_xact_lock(hashtextextended(p_tenant_id::text || ':' || 'cost', 0));

  PERFORM pg_advisory_xact_lock(hashtextextended(p_tenant_id::text || ':voice_seconds',0));
  SELECT count(*),min(period_start),min(period_end) INTO v_count,v_start,v_end
  FROM (
    SELECT to_timestamp((line#>>'{period,start}')::bigint) period_start,
           to_timestamp((line#>>'{period,end}')::bigint) period_end
    FROM public.entitlement_grants g
    JOIN public.products p ON p.id=g.product_id
    JOIN public.stripe_invoices i ON i.stripe_subscription_id=g.stripe_subscription_id
      AND i.stripe_customer_id=g.stripe_customer_id
    CROSS JOIN LATERAL jsonb_array_elements(i.raw#>'{lines,data}') line
    WHERE g.tenant_id=p_tenant_id AND g.source='voice_subscription'
      AND g.status='active' AND g.revoked_at IS NULL AND (g.expires_at IS NULL OR g.expires_at>now())
      AND g.quantity=1 AND p.stripe_price_id='internal_voice_agent_voice_100'
      AND (i.tenant_id IS NULL OR i.tenant_id=p_tenant_id)
      AND i.status='paid' AND i.amount_paid_cents=4900 AND i.amount_remaining_cents=0
      AND i.currency='eur' AND i.raw->>'livemode'='true'
      AND i.billing_reason IN ('subscription_create','subscription_cycle')
      AND jsonb_array_length(i.raw#>'{lines,data}')=1 AND i.raw#>>'{lines,has_more}'='false'
      AND line->>'quantity'='1'
      AND coalesce(line#>>'{pricing,price_details,price}',line#>>'{price,id}')='price_1UrmugREjTWueUcGVnxPFIEj'
  ) paid WHERE period_start<=now() AND now()<period_end
    AND period_end-period_start BETWEEN interval '27 days' AND interval '32 days';
  IF v_count<>1 THEN
    RETURN QUERY SELECT 'deny'::text,NULL::uuid,NULL::numeric,'invalid_config'::text,NULL::numeric,NULL::numeric;
    RETURN;
  END IF;
  SELECT * INTO v_existing FROM public.bot_usage_reservations r
    WHERE r.resource='voice_seconds' AND r.provider=p_provider AND r.external_ref=p_call_ref;
  IF FOUND THEN
    IF v_existing.tenant_id=p_tenant_id AND v_existing.bot_id=p_bot_id
       AND v_existing.created_at>=v_start AND v_existing.status='open'
       AND v_existing.metadata->>'offer_id'='voice_100' THEN
      RETURN QUERY SELECT 'existing'::text,v_existing.id,v_existing.reserved_amount,
        v_existing.status,NULL::numeric,NULL::numeric;
    ELSE
      RETURN QUERY SELECT 'deny'::text,NULL::uuid,NULL::numeric,'invalid'::text,NULL::numeric,NULL::numeric;
    END IF;
    RETURN;
  END IF;
  SELECT * INTO v_lim FROM public.bot_usage_limits l WHERE l.tenant_id=p_tenant_id;
  IF NOT FOUND OR coalesce(v_lim.voice_seconds_monthly,0)<=0 OR coalesce(v_lim.cost_eur_monthly,0)<=0
     OR coalesce(v_lim.voice_max_call_seconds,0)<=0 OR coalesce(v_lim.voice_max_concurrent_calls,0)<=0 THEN
    RETURN QUERY SELECT 'deny'::text,NULL::uuid,NULL::numeric,'invalid_config'::text,NULL::numeric,NULL::numeric;
    RETURN;
  END IF;
  v_cap := least(6000,v_lim.voice_seconds_monthly);
  v_amount := public.voice100_available(public.bot_usage_used(p_tenant_id,'voice_seconds',v_start),
    v_cap,v_lim.voice_max_call_seconds,extract(epoch from v_end-clock_timestamp()));
  IF v_amount IS NULL OR v_amount<1 THEN
    RETURN QUERY SELECT 'deny'::text,NULL::uuid,NULL::numeric,'monthly_budget'::text,NULL::numeric,NULL::numeric;
    RETURN;
  END IF;
  -- Euro: Dauer so begrenzen, dass Telefonie UND geschätzte KI je Minute in
  -- den Restdeckel passen. Reserviert wird nur die Telefonie (Sekunden); die
  -- KI reserviert je Schritt selbst gegen denselben Deckel.
  v_rate := v_lim.voice_cost_usd_per_minute + v_lim.ai_cost_usd_per_minute_estimate;
  v_cost_left := v_lim.cost_eur_monthly - public.bot_usage_cost_eur_used(p_tenant_id, v_month);
  IF v_rate > 0 THEN
    v_affordable := floor(greatest(v_cost_left, 0) / v_lim.eur_per_usd / v_rate * 60);
  ELSE
    -- Ohne Kostensatz begrenzt nur ein positiver Restdeckel überhaupt.
    v_affordable := CASE WHEN v_cost_left > 0 THEN v_amount ELSE 0 END;
  END IF;
  IF v_affordable < 60 THEN
    RETURN QUERY SELECT 'deny'::text, NULL::uuid, NULL::numeric, 'cost_budget'::text, NULL::numeric, NULL::numeric;
    RETURN;
  END IF;
  v_amount := least(v_amount, v_affordable);

  RETURN QUERY SELECT * FROM public.bot_usage_reserve(
    p_tenant_id, p_bot_id, 'voice_seconds', p_provider, p_call_ref, v_amount,
    v_amount::integer + 900, NULL, NULL, v_lim.voice_max_concurrent_calls,
    coalesce(p_metadata, '{}'::jsonb) || jsonb_build_object(
      'channel', 'voice', 'offer_id','voice_100','period_start',v_start,'period_end',v_end,
      -- Kostensätze zum Reservierungszeitpunkt: Grundlage der Kostensicht.
      'voice_cost_usd_per_minute', v_lim.voice_cost_usd_per_minute,
      'eur_per_usd', v_lim.eur_per_usd));
END;
$function$;
REVOKE ALL ON FUNCTION public.voice100_call_reserve(uuid,uuid,text,text,numeric,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.voice100_call_reserve(uuid,uuid,text,text,numeric,jsonb) TO service_role;
