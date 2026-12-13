/**
 * SYNC-Einzelprodukte (Entwurf 07.12.2026): neun Produkte, kostenloses Konto,
 * nichts kaufbar, Kachelzustand aus Freischaltung und Testende.
 */
import { describe, expect, it } from 'vitest';
import {
  SYNC_ACCOUNT_MONTHLY_EUR,
  SYNC_PRODUCT_OFFERS,
  syncProductOfferById,
  syncProductTileState,
} from '../../shared/pricing';

describe('SYNC-Einzelprodukte (Entwurf)', () => {
  it('führt genau die neun Produkte, alle nur in Planung', () => {
    expect(SYNC_PRODUCT_OFFERS.map((o) => o.id)).toEqual([
      'pages', 'app_builder', 'voice', 'ads', 'insights', 'creatorseal', 'compliance', 'workflow', 'agent_api',
    ]);
    for (const o of SYNC_PRODUCT_OFFERS) expect(o.availability).toBe('planning');
    expect(SYNC_ACCOUNT_MONTHLY_EUR).toBe(0);
  });

  it('Voice-Kontingent bleibt offen und ist als Entscheidung markiert', () => {
    const voice = syncProductOfferById('voice')!;
    expect(voice.included).toBeNull();
    expect(voice.openDecision).toMatch(/Minutenkontingent/);
  });

  it('Kachelzustand: aktiv vor Test vor freischaltbar', () => {
    const pages = syncProductOfferById('pages')!;
    const now = new Date('2026-12-07T12:00:00Z');
    expect(syncProductTileState(pages, { entitled: true, trialEndsAt: null, now })).toEqual({ kind: 'active' });
    expect(syncProductTileState(pages, { entitled: false, trialEndsAt: new Date('2026-12-10T00:00:00Z'), now }))
      .toEqual({ kind: 'trial', daysLeft: 3 });
    expect(syncProductTileState(pages, { entitled: false, trialEndsAt: new Date('2026-12-01T00:00:00Z'), now }))
      .toEqual({ kind: 'available', monthlyEur: 29 });
  });
});
