import { describe, expect, it } from 'vitest';
import { assessWish, draftFromWish, reviseDraft } from '../../packages/siteos-core/src/creative/promptBuilder';

const SALON = 'Erstelle eine Landingpage für einen heute um 14 Uhr freigewordenen Friseurtermin. Biete 25 Prozent Rabatt an.';
const JOINER = 'Erstelle eine Website für eine Schreinerei in Freiburg.';

describe('prompt builder before the existing blueprint', () => {
  it('asks only for missing business facts and does not invent a price', () => {
    const open = assessWish(SALON, {}, 'express');
    expect(open.questions.map((item) => item.id)).toEqual([
      'locality', 'companyName', 'street', 'postalCode', 'telephone', 'openingHours', 'basePrice', 'campaignDate',
    ]);
    const answered = assessWish(SALON, { companyName: 'Salon Nord', locality: 'Sonneberg', basePrice: '80 Euro' }, 'express', '2026-12-09T01:18:00.000Z', 'Europe/Berlin');
    expect(answered.questions.map((item) => item.id)).not.toContain('companyName');
    expect(answered.questions.map((item) => item.id)).not.toContain('locality');
    expect(answered.known).toContain('Datum 2026-12-09');
  });

  it('renders two different directions and keeps a targeted edit local', async () => {
    const salon = await draftFromWish({ prompt: SALON, createdAt: '2026-12-09T00:00:00.000Z' });
    const workshop = await draftFromWish({ prompt: JOINER, createdAt: '2026-12-09T00:00:00.000Z' });
    expect(salon.artifacts.artDirection.id).toBe('salon-editorial');
    expect(workshop.artifacts.artDirection.id).toBe('workshop-daylight');
    expect(salon.artifacts.artDirection.theme.accent).not.toBe(workshop.artifacts.artDirection.theme.accent);
    expect(salon.pages[0].html).toContain(salon.artifacts.artDirection.theme.accent);
    expect(salon.pages[0].html).not.toContain('<script src');
    expect(salon.pages[0].html).not.toContain('javascript:');
    expect(salon.media.status).toBe('not_configured');
    expect(JSON.stringify(salon.artifacts)).not.toMatch(/\d+\s*Euro/);
    expect(salon.artifacts.requirements.basePriceConfirmed).toBe(false);
    expect(salon.artifacts.publishingPlan.live).toBe(false);

    const before = JSON.stringify(salon.built.blueprint.pages[0].blocks.filter((block) => block.kind !== 'hero'));
    const revised = reviseDraft(salon.built.blueprint, 'Mache den Hero größer.');
    const after = JSON.stringify(revised.blueprint.pages[0].blocks.filter((block) => block.kind !== 'hero'));
    expect(revised.understood).toBe(true);
    expect(revised.changes).toContain('content.hero-emphasis');
    expect(after).toBe(before);
  });
});
