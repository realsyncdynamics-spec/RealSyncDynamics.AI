-- Rollback 20261213160000_voice_standalone_minutes.sql.
-- NICHT OHNE FREIGABE ausführen (AGENTS.md → Freigaben).
--
-- Wirkung:
--   * Entfernt `limit.bot_voice_minutes_monthly` nur bei den drei
--     Voice-Agent-Produkten (internal_voice_agent_*). Danach lehnt der Gateway
--     Anrufe dieser Abos wieder fail-closed ab (UNLIMITED_MINUTES_NOT_ENFORCEABLE).
--   * Andere Produkte, Grants und Kundendaten bleiben unverändert.
--   * Vorher prüfen, dass die Pakete in shared/pricing.ts nicht mehr als
--     freigegeben gelten (bullets leer), sonst verkauft der Checkout Abos ohne
--     nutzbares Kontingent.
-- Idempotent.

BEGIN;

DELETE FROM public.product_entitlements pe
USING public.products p, public.entitlements e
WHERE pe.product_id = p.id
  AND pe.entitlement_id = e.id
  AND e.key = 'limit.bot_voice_minutes_monthly'
  AND p.stripe_price_id IN (
        'internal_voice_agent_starter',
        'internal_voice_agent_professional',
        'internal_voice_agent_kanzlei_praxis'
      );

COMMIT;
