// checkout-website-rebuild — Mandantenzuordnung des Checkouts.
//
// Ohne Supabase-/Deno-/npm-Import, damit Vitest die Regel prüfen kann.
//
// Regel (AGENTS.md: „Mandant nie aus dem Request-Body“):
//   - Eine `tenant_id` aus dem Request wird nur dann in die Stripe-Metadaten
//     (Session und `subscription_data`) übernommen, wenn der Aufrufer per
//     verifiziertem JWT Mitglied dieses Mandanten ist — für ALLE Tarife.
//   - Wird eine `tenant_id` mitgeschickt und die Prüfung schlägt fehl
//     (kein Login, ungültiges Token, kein Mitglied, DB-Fehler), wird der
//     Checkout abgelehnt (fail-closed). Keine stille Übernahme, kein stilles
//     Verwerfen.
//   - Ohne `tenant_id` bleibt der öffentliche Dienstleistungskauf
//     (managed/premium/enterprise) möglich — dann ohne Mandanten-Metadaten.
//   - Governance Launch verlangt weiterhin `tenant_id` plus Mitgliedschaft;
//     die Pflichtprüfung (400) erfolgt vorher in der Function selbst.
//
// Hintergrund: `stripe-webhook` liest `metadata.tenant_id` u. a. für
// `syncSubscriptionFromStripe` (Upsert `onConflict: tenant_id`),
// `recordOneTimePurchase` und `website_rebuilds.tenant_id`. Eine ungeprüfte
// `tenant_id` könnte so Abo-/Kaufdaten eines fremden Mandanten überschreiben.

export type MembershipCheck =
  | { ok: true; userId: string }
  | { ok: false; status: 401 | 403 | 500; code: string; message: string };

export type CheckoutTenantResolution =
  | { ok: true; tenantId: string | null }
  | { ok: false; status: 400 | 401 | 403 | 500; code: string; message: string };

/**
 * Entscheidet, welche `tenant_id` in den Checkout darf.
 *
 * @param requestedTenantId Rohwert aus dem Request-Body (unvertrauenswürdig).
 * @param verifyMembership  Serverseitige Prüfung (verifizierter JWT + memberships).
 */
export async function resolveCheckoutTenantId(
  requestedTenantId: unknown,
  verifyMembership: (tenantId: string) => Promise<MembershipCheck>,
): Promise<CheckoutTenantResolution> {
  if (requestedTenantId === undefined || requestedTenantId === null) return { ok: true, tenantId: null };
  if (typeof requestedTenantId !== 'string') {
    return { ok: false, status: 400, code: 'BAD_REQUEST', message: 'tenant_id must be a string' };
  }
  const tenantId = requestedTenantId.trim();
  if (!tenantId) return { ok: true, tenantId: null };

  let check: MembershipCheck;
  try {
    check = await verifyMembership(tenantId);
  } catch (e) {
    return { ok: false, status: 500, code: 'INTERNAL', message: (e as Error).message || 'membership check failed' };
  }
  if (!check.ok) return { ok: false, status: check.status, code: check.code, message: check.message };
  return { ok: true, tenantId };
}
