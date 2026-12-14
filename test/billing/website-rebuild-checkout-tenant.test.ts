/**
 * checkout-website-rebuild — Mandantenzuordnung (M1 Release Readiness, Punkt 7).
 *
 * Befund: Für die öffentlichen Tarife managed/premium/enterprise landete
 * `body.tenant_id` ungeprüft in den Stripe-Metadaten (Session und
 * `subscription_data`). `stripe-webhook` übernimmt `metadata.tenant_id`
 * (u. a. `syncSubscriptionFromStripe`, Upsert `onConflict: tenant_id`) — ein
 * Aufrufer hätte so Abo-/Kaufdaten eines fremden Mandanten überschreiben können.
 *
 * Regel: `tenant_id` nur nach serverseitiger Mitgliedschaftsprüfung, für alle
 * Tarife; fehlgeschlagene Prüfung → Abbruch ohne Checkout-Session.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  resolveCheckoutTenantId,
  type MembershipCheck,
} from '../../supabase/functions/_shared/website-rebuild-tenant';

const TENANT = '11111111-1111-4111-8111-111111111111';
const FOREIGN = '22222222-2222-4222-8222-222222222222';

const member = (): Promise<MembershipCheck> => Promise.resolve({ ok: true, userId: 'user-1' });
const notMember = (): Promise<MembershipCheck> =>
  Promise.resolve({ ok: false, status: 403, code: 'FORBIDDEN', message: 'not a member of this tenant' });
const noLogin = (): Promise<MembershipCheck> =>
  Promise.resolve({ ok: false, status: 401, code: 'UNAUTHORIZED', message: 'login required' });

describe('resolveCheckoutTenantId', () => {
  it('fremde tenant_id (kein Mitglied) → 403, keine Übernahme', async () => {
    const r = await resolveCheckoutTenantId(FOREIGN, notMember);
    expect(r).toEqual({ ok: false, status: 403, code: 'FORBIDDEN', message: 'not a member of this tenant' });
  });

  it('tenant_id ohne Login → abgelehnt (401), keine stille Übernahme', async () => {
    const r = await resolveCheckoutTenantId(TENANT, noLogin);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(401);
  });

  it('ohne tenant_id → anonymer Kauf ohne Mandant, keine Mitgliedschaftsprüfung', async () => {
    const verify = vi.fn(member);
    for (const raw of [undefined, null, '', '   ']) {
      expect(await resolveCheckoutTenantId(raw, verify)).toEqual({ ok: true, tenantId: null });
    }
    expect(verify).not.toHaveBeenCalled();
  });

  it('Mitglied → getrimmte tenant_id wird übernommen', async () => {
    const verify = vi.fn(member);
    expect(await resolveCheckoutTenantId(`  ${TENANT} `, verify)).toEqual({ ok: true, tenantId: TENANT });
    expect(verify).toHaveBeenCalledWith(TENANT);
  });

  it('Nicht-String-tenant_id → 400', async () => {
    const r = await resolveCheckoutTenantId(42, member);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });

  it('Fehler in der Prüfung → fail-closed (500)', async () => {
    const r = await resolveCheckoutTenantId(TENANT, () => Promise.reject(new Error('db down')));
    expect(r).toEqual({ ok: false, status: 500, code: 'INTERNAL', message: 'db down' });
    const r2 = await resolveCheckoutTenantId(TENANT, () =>
      Promise.resolve({ ok: false, status: 500, code: 'INTERNAL', message: 'rls error' }));
    expect(r2.ok).toBe(false);
  });
});

describe('checkout-website-rebuild — Verdrahtung (Quelltext-Vertrag)', () => {
  const src = readFileSync(
    resolve(__dirname, '../../supabase/functions/checkout-website-rebuild/index.ts'),
    'utf8',
  );
  const idx = (needle: string) => {
    const i = src.indexOf(needle);
    expect(i, needle).toBeGreaterThanOrEqual(0);
    return i;
  };

  it('prüft die Mitgliedschaft für alle Tarife, nicht nur governance_launch', () => {
    const resolverCall = idx('resolveCheckoutTenantId(body.tenant_id');
    const govBlockEnd = src.indexOf('}', idx("if (tier === 'governance_launch') {"));
    // Aufruf liegt außerhalb (nach) des governance_launch-Blocks.
    expect(resolverCall).toBeGreaterThan(govBlockEnd);
    expect(src).toContain('requireTenantMember(req, id)');
  });

  it('Ablehnung erfolgt vor Produkt-Lookup und vor Session-Erstellung', () => {
    const reject = idx('if (!tenant.ok) return jsonError(tenant.status');
    expect(reject).toBeLessThan(idx("from('products')"));
    expect(reject).toBeLessThan(idx('stripe.checkout.sessions.create'));
  });

  it('Stripe-Metadaten nutzen nur die geprüfte tenant_id', () => {
    expect(src).toContain('...(verifiedTenantId ? { tenant_id: verifiedTenantId } : {})');
    expect(src).toMatch(/mode === 'subscription' && verifiedTenantId \? \{ subscription_data: \{ metadata: \{ tenant_id: verifiedTenantId/);
    // body.tenant_id darf nur noch in der Governance-Pflichtprüfung und als
    // Eingabe des Resolvers vorkommen — nie in Metadaten.
    const uses = src.match(/body\.tenant_id/g) ?? [];
    expect(uses.length).toBe(3);
    expect(src).not.toMatch(/tenant_id:\s*body\.tenant_id/);
  });

  it('governance_launch: tenant_id und Redesign-Bestätigung bleiben Pflicht', () => {
    expect(src).toContain("if (!tenantId) return jsonError(400, 'BAD_REQUEST', 'tenant_id required');");
    expect(src).toContain("if (body.redesign !== true) return jsonError(400, 'BAD_REQUEST', 'redesign confirmation required');");
    expect(src).toContain("if (tier === 'governance_launch' && mode !== 'payment')");
  });
});
