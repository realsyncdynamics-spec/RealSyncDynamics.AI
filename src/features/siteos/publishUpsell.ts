/**
 * Veröffentlichen ohne `siteos.publish` → Starter-Abo (M1 L3, Variante A).
 *
 * Der Builder-Kauf bleibt Governance Launch (Einmalkauf, `siteos.builder`,
 * kein `siteos.publish`). Will ein Mandant veröffentlichen und fehlt das
 * Recht, führt die App ihn zum bestehenden Abo-Checkout des günstigsten
 * angebotenen Plans, der `siteos.publish` gewährt (heute Starter) — und nach
 * dem Kauf zurück in den Builder.
 *
 * Diese Datei ist nur Führung. Die Autorisierung bleibt serverseitig
 * (`siteos/publish-gate`, `project-bind`, fail-closed). Kein Preis, kein Plan
 * und kein Betrag wird hier festgelegt: Ziel und Link kommen aus
 * `builderUpgradeTarget()` bzw. `checkoutHrefForPlan()` (shared/pricing.ts).
 */

import type { SiteOsError } from './siteOsApi';
import {
  builderUpgradeTarget,
  canPublishSite,
  SITEOS_PUBLISH_KEY,
  type BuilderEntitlementSnapshot,
} from './builderEntitlements';
import { checkoutHrefForPlan, normalizePlanKey, planGrants, type Plan } from '@/shared/pricing';

/** Quelle für Marketing-/Checkout-Auswertung — kein Pilot/Demo-Flag. */
export const PUBLISH_UPSELL_SOURCE = 'builder-publish';

/** Rückkehr-Merker im sessionStorage (nur dieser Tab, nur Pfad). */
export const PUBLISH_RETURN_STORAGE_KEY = 'rs.builder.publish-return';

/** Query-Flag, mit dem der Builder nach dem Kauf die Rechte neu lädt. */
export const PUBLISH_CHECKOUT_RETURN_FLAG = 'publish_checkout';

/** Ein gemerkter Rücksprung verfällt nach zwei Stunden. */
export const PUBLISH_RETURN_MAX_AGE_MS = 2 * 60 * 60 * 1000;

export type PublishDecision =
  /** Recht vorhanden (laut Frontend) — Publish-Fluss normal anbieten. */
  | { kind: 'publish' }
  /** Rechte werden noch geladen — weder Upsell noch Publish anbieten. */
  | { kind: 'pending' }
  /** Recht fehlt — Hinweis + Abo-Checkout statt generischem Fehler. */
  | { kind: 'upsell'; plan: Plan; href: string; deniedByServer: boolean };

/**
 * Entscheidet, was der Builder beim Veröffentlichen anbietet.
 *
 * `serverDenied` hat Vorrang vor dem Frontend-Snapshot: Sagt das
 * Publish-Gate „siteos.publish fehlt", zeigt der Builder den Upsell, auch
 * wenn der (evtl. veraltete) Snapshot das Recht noch meldet.
 */
export function decidePublishAction(args: {
  snapshot: BuilderEntitlementSnapshot;
  entitlementsLoading: boolean;
  serverDenied?: boolean;
}): PublishDecision {
  const { snapshot, entitlementsLoading, serverDenied = false } = args;
  if (!serverDenied && entitlementsLoading) return { kind: 'pending' };
  if (!serverDenied && canPublishSite(snapshot)) return { kind: 'publish' };
  const plan = builderUpgradeTarget(snapshot.planId, 'publish_locked');
  return { kind: 'upsell', plan, href: publishCheckoutHref(plan), deniedByServer: serverDenied };
}

/**
 * Link in den bestehenden Checkout des Ziel-Plans.
 *
 * `purchase=1` markiert den bewussten Kauf: Ohne das leitet `/checkout/:plan`
 * während der Beta (src/config/beta.ts) in die Beta-Registrierung um — die
 * schaltet `siteos.publish` für einen bestehenden Mandanten nicht frei. Der
 * Checkout selbst (Zustimmungen, Stripe, Konditionen) bleibt unverändert.
 * Anfrage-Pläne (`/contact-sales`) bleiben, wie sie sind.
 */
export function publishCheckoutHref(plan: Plan): string {
  const base = checkoutHrefForPlan(plan, { source: PUBLISH_UPSELL_SOURCE });
  if (!base.startsWith('/checkout/')) return base;
  return `${base}${base.includes('?') ? '&' : '?'}purchase=1`;
}

/**
 * Erkennt die serverseitige Absage „siteos.publish fehlt".
 *
 * Die Edge Functions antworten mit 403 und der Meldung
 * `feature siteos.publish is not available on this plan`
 * (`_shared/entitlements.ts` → `requireFeature`). Ein 403 aus anderem Grund
 * (fremder Mandant, Rolle) ist KEIN Upsell-Fall.
 */
export function isPublishEntitlementDenial(error: SiteOsError | null | undefined): boolean {
  if (!error || error.kind !== 'forbidden') return false;
  return typeof error.message === 'string' && error.message.includes(SITEOS_PUBLISH_KEY);
}

/** Nur Builder-Pfade sind gültige Rücksprungziele (kein Open Redirect). */
export function isBuilderReturnPath(path: unknown): path is string {
  if (typeof path !== 'string') return false;
  if (!path.startsWith('/builder/') || path.startsWith('//')) return false;
  if (/[\s\\]/.test(path)) return false;
  if (/^\/builder\/\.{1,2}(\/|\?|$)/.test(path)) return false;
  return /^\/builder\/[A-Za-z0-9._~%-]+(\/code)?(\?[^#]*)?$/.test(path);
}

/** Hängt das Rückkehr-Flag an einen Builder-Pfad (bestehende Query bleibt). */
export function withPublishCheckoutReturnFlag(path: string): string {
  const [pathname, query = ''] = path.split('?');
  const params = new URLSearchParams(query);
  params.set(PUBLISH_CHECKOUT_RETURN_FLAG, 'done');
  return `${pathname}?${params.toString()}`;
}

/** Entfernt das Rückkehr-Flag wieder aus einer Query. */
export function withoutPublishCheckoutReturnFlag(search: string): string {
  const params = new URLSearchParams(search);
  params.delete(PUBLISH_CHECKOUT_RETURN_FLAG);
  const query = params.toString();
  return query ? `?${query}` : '';
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

/** Merkt den Builder-Pfad vor dem Wechsel in den Checkout. */
export function rememberPublishReturn(
  path: string,
  storage: StorageLike | null = defaultStorage(),
  now: number = Date.now(),
): boolean {
  if (!storage || !isBuilderReturnPath(path)) return false;
  try {
    storage.setItem(PUBLISH_RETURN_STORAGE_KEY, JSON.stringify({ path, at: now }));
    return true;
  } catch {
    return false;
  }
}

/**
 * Liest und löscht den gemerkten Rücksprung — aber nur, wenn der gekaufte
 * Plan `siteos.publish` tatsächlich gewährt. Sonst bleibt alles beim
 * bisherigen Ziel (Dashboard).
 */
export function takePublishReturn(
  purchasedPlanKey: string | null | undefined,
  storage: StorageLike | null = defaultStorage(),
  now: number = Date.now(),
): string | null {
  if (!storage) return null;
  let raw: string | null = null;
  try {
    raw = storage.getItem(PUBLISH_RETURN_STORAGE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;

  const key = normalizePlanKey(purchasedPlanKey);
  if (!key || !planGrants(key, SITEOS_PUBLISH_KEY)) return null;

  try { storage.removeItem(PUBLISH_RETURN_STORAGE_KEY); } catch { /* egal */ }

  try {
    const parsed = JSON.parse(raw) as { path?: unknown; at?: unknown };
    if (typeof parsed.at !== 'number' || now - parsed.at > PUBLISH_RETURN_MAX_AGE_MS || parsed.at > now) return null;
    if (!isBuilderReturnPath(parsed.path)) return null;
    return withPublishCheckoutReturnFlag(parsed.path);
  } catch {
    return null;
  }
}
