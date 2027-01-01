import { it } from 'vitest';
import assert from 'node:assert/strict';
import { createBotAiBudgetGuard, reserveVoiceCall, settleVoiceCall } from '../../supabase/functions/_shared/bot-budget';
import { applyProviderTimeLimit } from '../../supabase/functions/_shared/bot-voice-enforcement';
import { voiceTurnDecision } from '../../supabase/functions/_shared/voice-call-closing';

const args = { tenantId: 'tenant', botId: 'bot', provider: 'test' as const, callRef: 'call', planSeconds: 6000 };

it('Voice 100 uses the paid-period RPC and never retries a denial on the calendar RPC', async () => {
  const calls: string[] = [];
  const admin = { rpc: async (fn: string) => {
    calls.push(fn);
    return { data: [{ decision: 'deny', reason: 'monthly_budget' }], error: null };
  } };
  assert.equal((await reserveVoiceCall(admin, { ...args, paidVoicePack: true })).ok, false);
  assert.deepEqual(calls, ['voice_pack_reserve_paid']);
  await reserveVoiceCall(admin, args);
  assert.deepEqual(calls, ['voice_pack_reserve_paid', 'bot_voice_call_reserve']);
});

it('duplicate terminal callbacks use one stable event key and measured seconds', async () => {
  const keys: unknown[] = [];
  const admin = { rpc: async (fn: string, params: Record<string, unknown>) => {
    assert.equal(fn, 'bot_usage_settle_by_ref');
    assert.equal(params.p_amount, 75);
    keys.push(params.p_event_key);
    return { data: [{ duplicate: keys.length > 1 }], error: null };
  } };
  for (let n = 0; n < 2; n++) await settleVoiceCall(admin, { ...args, seconds: 75, status: 'completed' });
  assert.deepEqual(keys, ['test:call:terminal', 'test:call:terminal']);
});

it('provider receives only the remaining duration and the bot hangs up at the boundary', async () => {
  const clock = { createdAt: new Date(0), reservedSeconds: 100, status: 'open' };
  const forms: string[] = [];
  const result = await applyProviderTimeLimit({
    authToken: 'test', now: () => new Date(25000), sleep: async () => {},
    fetchImpl: async (_, init) => {
      forms.push(String(init?.body));
      return new Response('{}', { status: 200 });
    },
  }, { ...clock, accountSid: 'AC' + '1'.repeat(32), callSid: 'CA' + '2'.repeat(32) });
  assert.equal(result.ok, true);
  assert.equal(forms.length, 1);
  assert.equal(new URLSearchParams(forms[0]).get('TimeLimit'), '75');
  assert.equal(voiceTurnDecision(clock, new Date(100000)), 'hangup');
});

it('only Voice 100 telephone AI uses the separate euro budget', async () => {
  const calls: string[] = [];
  const admin = { rpc: async (fn: string) => {
    calls.push(fn);
    return { data: [{ decision: 'allow', reservation_id: 'r' }], error: null };
  } };
  for (const channel of ['voice', 'chat']) {
    await createBotAiBudgetGuard(admin, { tenantId: 't', botId: 'b', channel,
      paidVoicePack: true, requestRef: 'ref', metadata: { call_ref: 'call' } }).reserve(0.1);
  }
  assert.deepEqual(calls, ['voice_pack_reserve_ai', 'bot_ai_budget_reserve']);
});
