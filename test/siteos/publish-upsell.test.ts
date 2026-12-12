import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { resolveBuilderEntitlements } from '../../src/features/siteos/builderEntitlements';
import {
  PUBLISH_CHECKOUT_RETURN_FLAG,
  PUBLISH_RETURN_MAX_AGE_MS,
  PUBLISH_RETURN_STORAGE_KEY,
  decidePublishAction,
  isBuilderReturnPath,
  isPublishEntitlementDenial,
  publishCheckoutHref,
  rememberPublishReturn,
  takePublishReturn,
  withPublishCheckoutReturnFlag,
  withoutPublishCheckoutReturnFlag,
} from '../../src/features/siteos/publishUpsell';
import { planById, planGrants } from '../../shared/pricing';

/**
 * M1 L3, Variante A: Builder-Kauf bleibt Governance Launch. Fehlt beim
 * Veröffentlichen `siteos.publish`, führt die App zum bestehenden
 * Abo-Checkout (Starter) und danach zurück in den Builder.
 */

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
    removeItem: (k: string) => { map.delete(k); },
  };
}

// Realistischer Governance-Launch-Mandant: Abo-Plan free, Grant aus dem
// Einmalkauf liefert siteos.builder, aber kein siteos.publish.
const launchOnly = resolveBuilderEntitlements('free', { 'siteos.builder': 1, 'siteos.publish': 0, 'limit.sites': 1 });
const launchPlusStarter = resolveBuilderEntitlements('starter', { 'siteos.builder': 1, 'siteos.publish': 1, 'limit.sites': 1 });

describe('decidePublishAction — Recht fehlt → Upsell, Recht da → Publish', () => {
  it('Governance Launch ohne siteos.publish führt zum Starter-Abo', () => {
    expect(planGrants('governance_launch', 'siteos.publish' as never)).toBe(false);
    const decision = decidePublishAction({ snapshot: launchOnly, entitlementsLoading: false });
    expect(decision.kind).toBe('upsell');
    if (decision.kind !== 'upsell') return;
    expect(decision.plan.id).toBe('starter');
    expect(planGrants(decision.plan.planKey, 'siteos.publish' as never)).toBe(true);
    expect(decision.href).toBe('/checkout/starter?source=builder-publish&purchase=1');
    expect(decision.deniedByServer).toBe(false);
  });

  it('auch der Plan-Snapshot governance_launch allein ergibt Starter', () => {
    const decision = decidePublishAction({
      snapshot: resolveBuilderEntitlements('governance_launch', {}),
      entitlementsLoading: false,
    });
    expect(decision.kind === 'upsell' && decision.plan.id).toBe('starter');
  });

  it('mit siteos.publish bleibt der normale Publish-Fluss', () => {
    expect(decidePublishAction({ snapshot: launchPlusStarter, entitlementsLoading: false })).toEqual({ kind: 'publish' });
  });

  it('solange Rechte laden, weder Upsell noch Publish', () => {
    expect(decidePublishAction({ snapshot: launchOnly, entitlementsLoading: true })).toEqual({ kind: 'pending' });
  });

  it('eine Absage des Publish-Gates schlägt den (evtl. veralteten) Snapshot', () => {
    const decision = decidePublishAction({ snapshot: launchPlusStarter, entitlementsLoading: true, serverDenied: true });
    expect(decision.kind).toBe('upsell');
    expect(decision.kind === 'upsell' && decision.deniedByServer).toBe(true);
  });
});

describe('publishCheckoutHref — bestehender Checkout, keine Preise, kein Pilot', () => {
  it('nutzt checkoutHrefForPlan und markiert den bewussten Kauf (Beta-Umleitung umgehen)', () => {
    const href = publishCheckoutHref(planById('starter'));
    expect(href.startsWith('/checkout/starter?')).toBe(true);
    const q = new URLSearchParams(href.split('?')[1]);
    expect(q.get('purchase')).toBe('1');
    expect(q.get('source')).toBe('builder-publish');
    expect(q.has('pilot')).toBe(false);
    expect(href).not.toMatch(/€|eur|price|amount/i);
  });

  it('lässt Anfrage-Ziele unverändert', () => {
    const href = publishCheckoutHref(planById('partner'));
    if (!href.startsWith('/checkout/')) expect(href).not.toContain('purchase=1');
  });
});

describe('isPublishEntitlementDenial — nur „siteos.publish fehlt" ist ein Upsell', () => {
  it('erkennt die Meldung aus _shared/entitlements.ts', () => {
    expect(isPublishEntitlementDenial({
      kind: 'forbidden', code: 'FORBIDDEN', message: 'feature siteos.publish is not available on this plan',
    })).toBe(true);
  });

  it('fremder Mandant, Rolle oder 403 ohne Body bleiben Zugriffsfehler', () => {
    expect(isPublishEntitlementDenial({ kind: 'forbidden', code: 'FORBIDDEN', message: 'not a member of this tenant' })).toBe(false);
    expect(isPublishEntitlementDenial({ kind: 'forbidden' })).toBe(false);
    expect(isPublishEntitlementDenial({ kind: 'forbidden', message: 'feature siteos.builder is not available on this plan' })).toBe(false);
    expect(isPublishEntitlementDenial({ kind: 'error', message: 'siteos.publish' })).toBe(false);
    expect(isPublishEntitlementDenial(null)).toBe(false);
  });
});

describe('Rücksprung in den Builder', () => {
  it('akzeptiert nur Builder-Pfade (kein Open Redirect)', () => {
    expect(isBuilderReturnPath('/builder/praxis-muster')).toBe(true);
    expect(isBuilderReturnPath('/builder/praxis-muster?source=https%3A%2F%2Fa.de')).toBe(true);
    expect(isBuilderReturnPath('/builder/praxis-muster/code')).toBe(true);
    for (const bad of ['//evil.example', 'https://evil.example/builder/x', '/app/dashboard', '/builder/', '/builder/../app', '/builder/a/b', '/builder/x y', 42, null]) {
      expect(isBuilderReturnPath(bad)).toBe(false);
    }
  });

  it('setzt und entfernt das Rückkehr-Flag, andere Parameter bleiben', () => {
    const withFlag = withPublishCheckoutReturnFlag('/builder/x?source=abc');
    expect(withFlag).toBe(`/builder/x?source=abc&${PUBLISH_CHECKOUT_RETURN_FLAG}=done`);
    expect(withoutPublishCheckoutReturnFlag(`?source=abc&${PUBLISH_CHECKOUT_RETURN_FLAG}=done`)).toBe('?source=abc');
    expect(withoutPublishCheckoutReturnFlag(`?${PUBLISH_CHECKOUT_RETURN_FLAG}=done`)).toBe('');
  });

  it('merkt den Pfad und liefert ihn nach einem Starter-Kauf genau einmal mit Flag zurück', () => {
    const storage = memoryStorage();
    expect(rememberPublishReturn('/builder/x', storage, 1000)).toBe(true);
    expect(takePublishReturn('starter', storage, 2000)).toBe(`/builder/x?${PUBLISH_CHECKOUT_RETURN_FLAG}=done`);
    expect(storage.map.has(PUBLISH_RETURN_STORAGE_KEY)).toBe(false);
    expect(takePublishReturn('starter', storage, 3000)).toBeNull();
  });

  it('kein Rücksprung, wenn der gekaufte Plan siteos.publish nicht gewährt', () => {
    const storage = memoryStorage();
    rememberPublishReturn('/builder/x', storage, 1000);
    expect(takePublishReturn('governance_launch', storage, 2000)).toBeNull();
    expect(takePublishReturn(null, storage, 2000)).toBeNull();
    expect(takePublishReturn('unbekannt', storage, 2000)).toBeNull();
  });

  it('verwirft abgelaufene, manipulierte oder fremde Einträge', () => {
    const storage = memoryStorage();
    rememberPublishReturn('/builder/x', storage, 0);
    expect(takePublishReturn('starter', storage, PUBLISH_RETURN_MAX_AGE_MS + 1)).toBeNull();

    storage.setItem(PUBLISH_RETURN_STORAGE_KEY, JSON.stringify({ path: '//evil.example', at: 1 }));
    expect(takePublishReturn('starter', storage, 2)).toBeNull();
    storage.setItem(PUBLISH_RETURN_STORAGE_KEY, 'kein json');
    expect(takePublishReturn('starter', storage, 2)).toBeNull();
    expect(rememberPublishReturn('/app/dashboard', storage, 1)).toBe(false);
  });
});

describe('Texte — sachlich, keine Preise, keine verbotenen CTAs', () => {
  const notice = readFileSync(resolve(__dirname, '../../src/features/siteos/workspace/PublishUpsellNotice.tsx'), 'utf8');
  const logic = readFileSync(resolve(__dirname, '../../src/features/siteos/publishUpsell.ts'), 'utf8');

  it('enthält keine hart kodierten Beträge', () => {
    for (const src of [notice, logic]) expect(src).not.toMatch(/\d+\s?(€|EUR)|€\s?\d/);
  });

  it('nennt keine verbotenen CTA-Begriffe', () => {
    expect(notice).not.toMatch(/Pilot|Demo|Call|Sales|Beratung|Termin/);
  });

  it('CTA-Text folgt dem Auftrag', () => {
    expect(notice).toContain('-Abo abschließen, um zu veröffentlichen');
  });
});
