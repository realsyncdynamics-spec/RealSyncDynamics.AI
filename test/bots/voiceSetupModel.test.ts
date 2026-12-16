import { describe, expect, it } from 'vitest';
import { appendContextSection, voiceSetupState, type VoiceSetupConfig, type VoiceSetupNumber, type VoiceSetupSnapshot } from '../../src/features/bots/voiceSetupModel';

const config: VoiceSetupConfig = { tenant_id: 'a', bot_id: 'b', provider: 'grok', model: 'test', voice: null, language: 'de-DE', disclosure_text: 'KI', policy_ref: 'test', status: 'draft' };
const number: VoiceSetupNumber = { id: '1', tenant_id: 'a', bot_id: 'b', phone_number_e164: '+499999000001', telephony_provider: 'twilio', status: 'active' };
const snapshot: VoiceSetupSnapshot = { tenantId: 'a', botId: 'b', config, numbers: [number], configError: false, numbersError: false, truncated: false };

describe('Voice setup evidence', () => {
  it('requires matching tenant and bot scope', () => {
    expect(voiceSetupState(snapshot, 'other', 'b')).toBeNull();
    expect(voiceSetupState(snapshot, 'a', 'other')).toBeNull();
    expect(voiceSetupState(snapshot, '', 'b')).toBeNull();
  });
  it('discards mismatched rows', () => {
    const state = voiceSetupState({ ...snapshot, config: { ...config, tenant_id: 'other' }, numbers: [{ ...number, bot_id: 'other' }] }, 'a', 'b');
    expect(state?.config).toBeNull();
    expect(state?.numbers).toEqual([]);
    expect(state?.activeBinding).toBe(false);
  });
  it('excludes test, pending and released bindings from active binding evidence', () => {
    for (const row of [{ ...number, telephony_provider: 'test' }, { ...number, status: 'pending' }, { ...number, status: 'released' }]) {
      expect(voiceSetupState({ ...snapshot, numbers: [row] }, 'a', 'b')?.activeBinding).toBe(false);
    }
    expect(voiceSetupState(snapshot, 'a', 'b')?.activeBinding).toBe(true);
  });
  it('suppresses evidence on failed reads', () => {
    const state = voiceSetupState({ ...snapshot, configError: true, numbersError: true }, 'a', 'b');
    expect(state?.config).toBeNull();
    expect(state?.numbers).toEqual([]);
    expect(state?.activeBinding).toBe(false);
  });
  it('keeps existing context and avoids duplicate headings', () => {
    const persona = appendContextSection('Vorhandener Text', 'Öffnungszeiten');
    expect(persona).toBe('Vorhandener Text\n\nÖffnungszeiten:\n');
    expect(appendContextSection(persona, 'Öffnungszeiten')).toBe(persona);
  });
  it('supports empty context and rejects unknown headings', () => {
    expect(appendContextSection(null, 'Menschliche Übernahme')).toBe('Menschliche Übernahme:\n');
    expect(appendContextSection('Text', 'Unbekannt')).toBe('Text');
  });
});
