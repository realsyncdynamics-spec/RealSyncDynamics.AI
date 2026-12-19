-- REA-22: versionierte Voice-Produkte + isolierter Testmodus für freiwilligen Top-up.
-- Kein bestehender Grant, kein Altprodukt und kein laufender Verbrauch wird verändert.
-- Kein Stripe-Price und kein aktiver Grant wird angelegt. Keine Live-Guthaben.
-- Vor Anwendung separate Owner-Freigabe (auch Staging); niemals automatisch anwenden.
BEGIN;

INSERT INTO public.products (stripe_price_id, name) VALUES
 ('internal_voice_agent_minutes_100_v20261219', 'Voice Agent 100 Minuten'),
 ('internal_voice_agent_minutes_250_v20261219', 'Voice Agent 250 Minuten'),
 ('internal_voice_agent_minutes_500_v20261219', 'Voice Agent 500 Minuten'),
 ('internal_voice_agent_minutes_1000_v20261219', 'Voice Agent 1000 Minuten'),
 ('internal_voice_agent_minutes_2500_v20261219', 'Voice Agent 2500 Minuten'),
 ('internal_voice_agent_minutes_5000_v20261219', 'Voice Agent 5000 Minuten')
ON CONFLICT (stripe_price_id) DO NOTHING;

INSERT INTO public.product_entitlements (product_id, entitlement_id, value)
SELECT p.id, e.id, CASE WHEN e.key = 'limit.bot_voice_minutes_monthly' THEN v.minutes ELSE 1 END
FROM (VALUES
 ('internal_voice_agent_minutes_100_v20261219', 100),
 ('internal_voice_agent_minutes_250_v20261219', 250),
 ('internal_voice_agent_minutes_500_v20261219', 500),
 ('internal_voice_agent_minutes_1000_v20261219', 1000),
 ('internal_voice_agent_minutes_2500_v20261219', 2500),
 ('internal_voice_agent_minutes_5000_v20261219', 5000)
) v(price_id, minutes)
JOIN public.products p ON p.stripe_price_id = v.price_id
CROSS JOIN public.entitlements e
WHERE e.key IN ('bots.voice', 'bots.enabled', 'bots.human_handoff', 'limit.bot_voice_minutes_monthly')
ON CONFLICT (product_id, entitlement_id) DO NOTHING;

-- Ein KEINER produktiven Minutenabrechnung zugänglicher Test-Ledger.
-- Pro explizitem Nutzerauftrag höchstens eine Order; Stripe Session und PI
-- global eindeutig; Mandant gebunden. 250 Testminuten genau einmal pro Order.
CREATE TABLE public.voice_topup_test_orders (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
 request_id uuid NOT NULL,
 stripe_session_id text UNIQUE CHECK (stripe_session_id ~ '^cs_test_[a-zA-Z0-9_]+$'),
 stripe_payment_intent_id text UNIQUE CHECK (stripe_payment_intent_id ~ '^pi_[a-zA-Z0-9_]+$'),
 state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'credited', 'revoked')),
 available_test_minutes integer GENERATED ALWAYS AS (CASE WHEN state = 'credited' THEN 250 ELSE 0 END) STORED,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (tenant_id, request_id),
 CHECK (state = 'pending' OR stripe_payment_intent_id IS NOT NULL),
 CHECK (state <> 'credited' OR stripe_session_id IS NOT NULL)
);
ALTER TABLE public.voice_topup_test_orders ENABLE ROW LEVEL SECURITY;
-- No tenant/client policy: synthetic sandbox records only. Service role reads
-- via explicit order-bound RPCs, never direct write privileges.
REVOKE ALL ON TABLE public.voice_topup_test_orders FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.voice_topup_test_orders TO service_role;

CREATE FUNCTION public.voice_topup_test_prepare(p_tenant_id uuid, p_request_id uuid)
RETURNS public.voice_topup_test_orders
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v_order public.voice_topup_test_orders;
BEGIN
 INSERT INTO public.voice_topup_test_orders (tenant_id, request_id)
 VALUES (p_tenant_id, p_request_id)
 ON CONFLICT (tenant_id, request_id) DO UPDATE SET request_id = EXCLUDED.request_id
 RETURNING * INTO v_order;
 RETURN v_order;
END;
$$;

CREATE FUNCTION public.voice_topup_test_apply(
 p_order_id uuid, p_tenant_id uuid, p_session_id text, p_payment_intent_id text, p_result text
)
RETURNS public.voice_topup_test_orders
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v_order public.voice_topup_test_orders;
BEGIN
 IF p_result IS NULL OR p_result NOT IN ('bind', 'credited', 'revoked')
    OR (p_result IN ('bind', 'credited') AND (p_session_id IS NULL OR p_session_id !~ '^cs_test_[a-zA-Z0-9_]+$'))
    OR (p_result IN ('credited', 'revoked') AND (p_payment_intent_id IS NULL OR p_payment_intent_id !~ '^pi_[a-zA-Z0-9_]+$'))
    OR (p_result = 'bind' AND p_payment_intent_id IS NOT NULL)
 THEN RAISE EXCEPTION 'VOICE_TOPUP_TEST_INVALID_RESULT'; END IF;

 SELECT * INTO v_order FROM public.voice_topup_test_orders
 WHERE id = p_order_id AND tenant_id = p_tenant_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'VOICE_TOPUP_TEST_ORDER_NOT_FOUND'; END IF;
 IF (v_order.stripe_session_id IS NOT NULL AND p_session_id IS NOT NULL AND v_order.stripe_session_id <> p_session_id)
   OR (v_order.stripe_payment_intent_id IS NOT NULL AND p_payment_intent_id IS NOT NULL AND v_order.stripe_payment_intent_id <> p_payment_intent_id)
 THEN RAISE EXCEPTION 'VOICE_TOPUP_TEST_BINDING_CONFLICT'; END IF;

 UPDATE public.voice_topup_test_orders
 SET stripe_session_id = COALESCE(stripe_session_id, p_session_id),
     stripe_payment_intent_id = COALESCE(stripe_payment_intent_id, p_payment_intent_id),
     -- Sticky refund/dispute denial, including refund-before-checkout ordering.
     state = CASE WHEN state = 'revoked' OR p_result = 'revoked' THEN 'revoked'
                  WHEN p_result = 'credited' THEN 'credited' ELSE state END,
     updated_at = now()
 WHERE id = v_order.id AND tenant_id = p_tenant_id
 RETURNING * INTO v_order;
 RETURN v_order;
END;
$$;
REVOKE ALL ON FUNCTION public.voice_topup_test_prepare(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.voice_topup_test_apply(uuid, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.voice_topup_test_prepare(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.voice_topup_test_apply(uuid, uuid, text, text, text) TO service_role;
COMMIT;
