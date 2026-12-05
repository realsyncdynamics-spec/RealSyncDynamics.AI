import { initialState, promptMakerReducer, type PromptMakerAction } from '@/src/features/prompt-maker/engine';
import type { PromptFormat, PromptMakerState } from '@/src/features/prompt-maker/types';

export function run(state: PromptMakerState, ...actions: PromptMakerAction[]): PromptMakerState {
  return actions.reduce(promptMakerReducer, state);
}

const set = (fieldId: string, value: string | string[]): PromptMakerAction => ({ type: 'setValue', fieldId, value });

export const ANSWERS: Record<PromptFormat, PromptMakerAction[]> = {
  video: [
    set('video.placement', 'reels'),
    set('shared.audience', 'Hausbesitzer in Franken'),
    set('video.goal', 'sell'),
    set('shared.offer', 'Wärmepumpe inklusive Montage'),
    set('shared.brandName', 'Muster Heiztechnik'),
    set('video.style', 'photoreal-ad'),
    set('video.duration', '30'),
    set('video.pace', 'dynamic'),
    { type: 'toggleMulti', fieldId: 'video.delivery', value: 'voiceover' },
    { type: 'toggleMulti', fieldId: 'video.delivery', value: 'overlays' },
    set('video.music', 'uplifting'),
    set('video.ending', 'booking'),
    set('video.booking', 'muster-heiztechnik.de/termin'),
  ],
  image: [
    set('image.purpose', 'ad'),
    set('image.subject', 'product'),
    set('image.description', 'matte weiße Keramiktasse mit Holzdeckel'),
    set('image.style', 'studio'),
    set('image.environment', 'studio'),
    set('image.light', 'soft'),
    set('image.composition', 'space'),
    set('image.copySpace', 'right'),
    { type: 'toggleMulti', fieldId: 'image.preserve', value: 'product' },
    set('image.exclusions', 'kein Text, keine Hände'),
  ],
  landing: [
    set('landing.offerType', 'service'),
    set('shared.brandName', 'Bad & Raum GmbH'),
    set('shared.offer', 'Badsanierung aus einer Hand'),
    set('landing.action', 'book'),
    set('shared.audience', 'Eigentümer älterer Häuser'),
    set('landing.look', 'personal'),
    set('landing.hero', 'person'),
    set('landing.palette', 'warm'),
    set('landing.type', 'modern'),
    set('landing.depth', 'some'),
    set('landing.booking', 'Calendly-Link auf der bestehenden Website'),
  ],
  website: [
    set('website.type', 'company'),
    set('website.visitorGoal', 'contact'),
    set('shared.audience', 'Gewerbekunden im Umkreis'),
    set('shared.brandName', 'Elektro Beispiel'),
    set('website.design', 'minimal'),
    set('website.palette', 'suggest'),
    { type: 'toggleMulti', fieldId: 'website.content', value: 'photos' },
    { type: 'toggleMulti', fieldId: 'website.features', value: 'contact-form' },
    { type: 'toggleMulti', fieldId: 'website.contactFields', value: 'name' },
    { type: 'toggleMulti', fieldId: 'website.contactFields', value: 'email' },
  ],
};

export function complete(format: PromptFormat, base: PromptMakerState = initialState()): PromptMakerState {
  return run(base, { type: 'selectFormat', format }, ...ANSWERS[format]);
}
