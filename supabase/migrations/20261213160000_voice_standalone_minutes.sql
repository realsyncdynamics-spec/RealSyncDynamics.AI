-- Voice-Agent-Einzelabo: Minutenkontingent je Paket (Founder-Entscheidung 13.12.2026).
--
-- Hintergrund: 20261118120000_voice_agent_standalone_subscription.sql legt die
-- drei Produkte an, setzt aber bewusst kein `limit.bot_voice_minutes_monthly`.
-- Ohne diesen Wert liefert tenant_entitlements_resolve kein Kontingent, und der
-- Gateway vva-sip-webhook lehnt jeden Anruf fail-closed ab
-- (UNLIMITED_MINUTES_NOT_ENFORCEABLE).
--
-- Werte = shared/pricing.ts VOICE_STANDALONE_OFFERS = tarife.json (VVA):
--   internal_voice_agent_starter        300
--   internal_voice_agent_professional  1000
--   internal_voice_agent_kanzlei_praxis 1200
--
-- Additiv und idempotent: nur INSERT ... ON CONFLICT DO NOTHING. Bestehende
-- Zeilen, Grants und Kundendaten bleiben unverändert. Keine Wirkung auf andere
-- Produkte. Rollback: supabase/rollback/20261213160000_voice_standalone_minutes.sql
--
-- NICHT OHNE EINZEL-FREIGABE anwenden (AGENTS.md → Freigaben → Migration).

BEGIN;

INSERT INTO public.product_entitlements (product_id, entitlement_id, value)
SELECT p.id, e.id, v.minutes
FROM (VALUES
        ('internal_voice_agent_starter',        300),
        ('internal_voice_agent_professional',  1000),
        ('internal_voice_agent_kanzlei_praxis', 1200)
     ) AS v(stripe_price_id, minutes)
JOIN public.products p ON p.stripe_price_id = v.stripe_price_id
JOIN public.entitlements e ON e.key = 'limit.bot_voice_minutes_monthly'
ON CONFLICT (product_id, entitlement_id) DO NOTHING;

COMMIT;
