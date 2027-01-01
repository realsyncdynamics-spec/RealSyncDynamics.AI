import { afterEach, describe, expect, it, vi } from 'vitest';
import { allowedProvider, chatCompletion, failureCode } from '../../supabase/functions/governance-agent/chatProviders';

const tools = [{ name: 'risks', description: 'List risks', input_schema: { type: 'object', properties: {} } }];
afterEach(() => vi.unstubAllGlobals());

describe('SYNC provider isolation', () => {
  it('requires explicit workspace access and rejects arbitrary providers', () => {
    expect(allowedProvider('openai', 'org', () => 'org2')).toBeNull();
    expect(allowedProvider('mistral', 'org', () => undefined)).toBeNull();
    expect(allowedProvider('invalid', 'org', () => 'org')).toBeNull();
    expect(allowedProvider('openai', 'org', key => key === 'AGENT_OPENAI_TENANTS' ? 'a, org' : '')).toBe('openai');
  });

  it.each(['openai', 'mistral'] as const)('uses only %s for the entire tool loop', async provider => {
    const call = { id: 'tool12345', type: 'function', function: { name: 'risks', arguments: '{}' } };
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [call] } }] }))
      .mockResolvedValueOnce(Response.json({ choices: [{ finish_reason: 'stop', message: { content: 'done' } }] }));
    vi.stubGlobal('fetch', request);
    const first = await chatCompletion(provider, 'test', 'model', 'system', [{ role: 'user', content: 'list' }], tools, 100);
    const last = await chatCompletion(provider, 'test', 'model', 'system', [
      { role: 'user', content: 'list' },
      { role: 'assistant', content: first.content },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: call.id, content: '[]' }] },
    ], tools, 100);
    expect(last.content).toEqual([{ type: 'text', text: 'done' }]);
    expect(request).toHaveBeenCalledTimes(2);
    for (const [url] of request.mock.calls) expect(new URL(url).hostname).toBe(provider === 'openai' ? 'api.openai.com' : 'api.mistral.ai');
    expect(JSON.parse(request.mock.calls[1][1].body).messages.at(-1)).toEqual({ role: 'tool', tool_call_id: call.id, content: '[]' });
  });

  it('reports low balance without retrying elsewhere', async () => {
    const request = vi.fn().mockResolvedValue(Response.json({ error: { code: 'insufficient_quota' } }, { status: 429 }));
    vi.stubGlobal('fetch', request);
    await expect(chatCompletion('openai', 'test', 'model', 'system', [], tools, 100)).rejects.toThrow('PROVIDER_BALANCE');
    expect(request).toHaveBeenCalledTimes(1);
    expect(failureCode('Your credit balance is too low')).toBe('PROVIDER_BALANCE');
  });
});
