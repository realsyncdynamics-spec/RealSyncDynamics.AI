import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isTwilioGatherDisabled, twilioGatherDecision } from '../../supabase/functions/_shared/twilio-gather-switch';

describe('Twilio-Gather-Schalter', () => {
  it('nur der exakte Wert "true" schaltet ab', () => {
    expect(isTwilioGatherDisabled('true')).toBe(true);
    for (const v of [undefined, null, '', 'TRUE', '1', 'yes', 'false']) expect(isTwilioGatherDisabled(v)).toBe(false);
  });

  it('eingeschaltet: unverändert', () => {
    expect(twilioGatherDecision(false, '')).toBe('proceed');
    expect(twilioGatherDecision(false, 'Hallo')).toBe('proceed');
  });

  it('abgeschaltet: neue Anrufe abgelehnt, laufende zu Ende', () => {
    expect(twilioGatherDecision(true, '')).toBe('reject_new_call');
    expect(twilioGatherDecision(true, '   ')).toBe('reject_new_call');
    expect(twilioGatherDecision(true, 'Ich möchte einen Termin')).toBe('proceed');
  });

  it('Webhook: Schalter nach Status-Callback-Abrechnung, vor Bot und Reservierung', () => {
    const src = readFileSync(join(resolve(__dirname, '../../supabase/functions'), 'bot-voice-webhook/index.ts'), 'utf8');
    const settle = src.indexOf('settleVoiceCall(admin');
    const gate = src.indexOf("twilioGatherDecision(TWILIO_GATHER_DISABLED, speech) === 'reject_new_call'");
    const bot = src.indexOf('bot = await resolveBot(');
    const reserve = src.indexOf('reserveVoiceCall(admin');
    expect(settle).toBeGreaterThan(0);
    expect(gate).toBeGreaterThan(settle);
    expect(bot).toBeGreaterThan(gate);
    expect(reserve).toBeGreaterThan(gate);
    expect(src).toContain("Deno.env.get('VOICE_TWILIO_GATHER_DISABLED')");
  });
});
