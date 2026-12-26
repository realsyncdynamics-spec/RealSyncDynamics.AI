-- Geprüfte Kündigung: eigene befristete Rechte statt Änderung der Stripe-Zeile.
-- Keine Rückwirkung auf alte Beta-Nachweise ohne ausdrückliche Zuordnung.
BEGIN;
ALTER TABLE public.beta_enrollments
  ADD COLUMN IF NOT EXISTS overlay_subscription_id uuid,
  ADD COLUMN IF NOT EXISTS overlay_version timestamptz;

-- Gleiche Signatur und ACL wie 20260928160000. Kein aktives Abo vortäuschen:
-- abgelaufene Add-ons bleiben auch bei laufender Beta inaktiv.
CREATE OR REPLACE FUNCTION public.tenant_entitlements_resolve(p_tenant_id uuid)
 RETURNS TABLE(key text, kind text, value integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
  WITH active_sub AS (
    SELECT *
    FROM public.subscriptions
    WHERE tenant_id = p_tenant_id
    ORDER BY updated_at DESC
    LIMIT 1
  ),
  abo_wirksam AS (
    SELECT CASE
      -- Regulär zahlend.
      WHEN s.status = 'active' THEN true

      -- Testphase: nur bis zu ihrem Ende. Kartenlose Testphasen
      -- (`create-trial-subscription`) schreiben `trial_end` ohne
      -- Stripe-Subscription; kein Webhook und kein Job beendet sie — deshalb
      -- prüft der Auflöser das Ende selbst. `trial_end IS NULL` gilt bewusst
      -- als laufend: eine Stripe-Testphase ohne gespeichertes Ende beendet
      -- Stripe über den Statuswechsel (trialing → active/past_due/canceled).
      WHEN s.status = 'trialing'
       AND (COALESCE(s.trial_end, s.trial_ends_at) IS NULL
            OR COALESCE(s.trial_end, s.trial_ends_at) > now()) THEN true

      -- Zahlungsverzug innerhalb der Grace Period: alles bleibt aktiv.
      -- `past_due_since IS NULL` gilt bewusst als „innerhalb" — eine fehlende
      -- Information ist kein Zahlungsverzug.
      WHEN s.status = 'past_due'
       AND (s.past_due_since IS NULL
            OR s.past_due_since > now() - interval '7 days') THEN true

      ELSE false
    END AS ok
    FROM active_sub s
  ),
  beta_overlay AS (
    SELECT p.id
    FROM active_sub s
    JOIN public.beta_enrollments b ON b.tenant_id = s.tenant_id
      AND b.overlay_subscription_id = s.id AND b.overlay_version = s.updated_at
    JOIN public.products p ON p.default_for_plan_key = b.plan_key
    WHERE b.plan_key = 'growth' AND b.previous_status = 'canceled'
      AND b.enrolled_at <= now() AND b.ends_at > now()
      AND now() < timestamptz '2027-01-31 23:00:00+00'
      AND s.status = 'canceled' AND nullif(trim(s.stripe_subscription_id), '') IS NOT NULL
      AND s.canceled_at <= now()
      AND (s.current_period_end IS NULL OR s.current_period_end <= now())
      AND (s.trial_end IS NULL OR s.trial_end <= now())
      AND (s.trial_ends_at IS NULL OR s.trial_ends_at <= now())
      AND EXISTS (SELECT 1 FROM public.product_entitlements pe WHERE pe.product_id = p.id)
    ORDER BY p.id LIMIT 1
  ),
  subscription_product AS (
    SELECT CASE
      WHEN EXISTS (SELECT 1 FROM beta_overlay) THEN (SELECT id FROM beta_overlay)
      -- Kein wirksames Abo — auch der Fall „gar keine Subscription", weil
      -- `abo_wirksam` dann keine Zeile liefert und der Ausdruck NULL wird.
      WHEN (SELECT ok FROM abo_wirksam) IS NOT TRUE THEN
        COALESCE(
          (SELECT p.id FROM public.products p
            WHERE p.default_for_plan_key = 'free_audit'
              AND EXISTS (SELECT 1 FROM public.product_entitlements pe WHERE pe.product_id = p.id)
            LIMIT 1),
          (SELECT p.id FROM public.products p WHERE p.default_for_plan_key = 'free_tier' LIMIT 1),
          (SELECT p.id FROM public.products p WHERE p.default_for_plan_key = 'free' LIMIT 1)
        )

      ELSE
        COALESCE(
          (SELECT p.id FROM public.products p
            WHERE p.stripe_price_id = (SELECT stripe_price_id FROM active_sub)
              AND EXISTS (SELECT 1 FROM public.product_entitlements pe WHERE pe.product_id = p.id)
            LIMIT 1),
          (SELECT p.id FROM public.products p
            WHERE p.default_for_plan_key = (SELECT plan_key FROM active_sub)
              AND EXISTS (SELECT 1 FROM public.product_entitlements pe WHERE pe.product_id = p.id)
            LIMIT 1),
          -- Variantenschlüssel auf den Basisplan zurückführen, damit eine
          -- Jahresvariante ohne eigenes Produkt nicht ins Leere fällt.
          (SELECT p.id FROM public.products p
            WHERE p.default_for_plan_key = regexp_replace(
                    COALESCE((SELECT plan_key FROM active_sub), ''), '_yearly$', '')
              AND EXISTS (SELECT 1 FROM public.product_entitlements pe WHERE pe.product_id = p.id)
            LIMIT 1),
          (SELECT p.id FROM public.products p WHERE p.default_for_plan_key = 'free_tier' LIMIT 1),
          (SELECT p.id FROM public.products p WHERE p.default_for_plan_key = 'free' LIMIT 1)
        )
    END AS id
  ),
  grant_products AS (
    -- Einmal-Grants bleiben von der Grace Period unberührt.
    SELECT DISTINCT g.product_id AS id
    FROM public.entitlement_grants g
    WHERE g.tenant_id = p_tenant_id
      AND g.status = 'active'
      AND g.source <> 'addon_subscription'
      AND (g.expires_at IS NULL OR g.expires_at > now())
  ),
  contributing_products AS (
    SELECT id FROM subscription_product WHERE id IS NOT NULL
    UNION
    SELECT id FROM grant_products
  ),
  basis AS (
    SELECT
      e.key,
      e.kind,
      CASE WHEN bool_or(pe.value = -1) THEN -1 ELSE MAX(pe.value) END AS value
    FROM contributing_products cp
    JOIN public.product_entitlements pe ON pe.product_id = cp.id
    JOIN public.entitlements e ON e.id = pe.entitlement_id
    GROUP BY e.key, e.kind
  ),
  addon_grants AS (
    -- Positionen des Abos: wirksam genau dann, wenn das Abo wirksam ist.
    SELECT g.product_id, GREATEST(COALESCE(g.quantity, 1), 1) AS quantity
    FROM public.entitlement_grants g
    WHERE g.tenant_id = p_tenant_id
      AND g.status = 'active'
      AND g.source = 'addon_subscription'
      AND (g.expires_at IS NULL OR g.expires_at > now())
      AND (SELECT ok FROM abo_wirksam) IS TRUE
  ),
  zusatz AS (
    SELECT
      e.key,
      e.kind,
      CASE
        WHEN bool_or(pe.value = -1) THEN -1
        WHEN e.kind = 'limit' THEN SUM(pe.value * ag.quantity)::integer
        ELSE MAX(pe.value)
      END AS value
    FROM addon_grants ag
    JOIN public.product_entitlements pe ON pe.product_id = ag.product_id
    JOIN public.entitlements e ON e.id = pe.entitlement_id
    GROUP BY e.key, e.kind
  )
  SELECT
    COALESCE(b.key, z.key) AS key,
    COALESCE(b.kind, z.kind) AS kind,
    CASE
      WHEN b.value = -1 OR z.value = -1 THEN -1
      WHEN COALESCE(b.kind, z.kind) = 'limit'
        THEN (COALESCE(b.value, 0) + COALESCE(z.value, 0))::integer
      ELSE GREATEST(COALESCE(b.value, 0), COALESCE(z.value, 0))
    END AS value
  FROM basis b
  FULL OUTER JOIN zusatz z ON z.key = b.key
  UNION ALL
  -- Eigenes Vorschau-Recht. bots.voice würde Provider-Provisionierung erlauben.
  SELECT 'beta.voice_preview'::text, 'boolean'::text, 1
  WHERE EXISTS (SELECT 1 FROM beta_overlay);
$function$;

COMMIT;
