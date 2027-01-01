// Narrow transport contract shared by Deno and the Node test suite.
type Turn = {
  role: 'user' | 'assistant';
  content: string | ReadonlyArray<{
    type: string;
    id?: string;
    text?: string;
    name?: string;
    input?: unknown;
    tool_use_id?: string;
    content?: unknown;
  }>;
};
type OutputBlock =
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> };

export type Alternative = 'openai' | 'mistral';
const targets = {
  openai: 'https://api.openai.com/v1/chat/completions',
  mistral: 'https://api.mistral.ai/v1/chat/completions',
};

export function allowedProvider(requested: unknown, tenant: string, env: (key: string) => string | undefined) {
  if (requested === 'anthropic') return 'anthropic' as const;
  if (requested !== 'openai' && requested !== 'mistral') return null;
  const tenants = env('AGENT_' + requested.toUpperCase() + '_TENANTS')?.split(',').map(s => s.trim());
  return tenants?.includes(tenant) ? requested : null;
}

type Tool = { name: string; description: string; input_schema: object };
type Call = { id: string; type: string; function: { name: string; arguments: string } };

function messagesFor(history: Turn[]) {
  const messages: object[] = [];
  for (const { role, content } of history) {
    if (typeof content === 'string') {
      messages.push({ role, content });
      continue;
    }
    const calls: object[] = [];
    const texts: string[] = [];
    for (const part of content) {
      if (part.type === 'text' && typeof part.text === 'string') texts.push(part.text);
      else if (part.type === 'tool_use') {
        calls.push({ type: 'function', id: part.id, function: {
          name: part.name, arguments: JSON.stringify(part.input),
        } });
      } else if (part.type === 'tool_result') {
        messages.push({ role: 'tool', tool_call_id: part.tool_use_id, content: part.content });
      } else throw new Error('UNSUPPORTED_HISTORY');
    }
    if (calls.length || texts.length) {
      messages.push({ role, content: texts.join('\n'), ...(calls.length ? { tool_calls: calls } : {}) });
    }
  }
  return messages;
}

export async function chatCompletion(provider: Alternative, key: string, model: string,
  system: string, history: Turn[], tools: Tool[], maxTokens: number) {
  const response = await fetch(targets[provider], {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(45000),
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model, messages: [{ role: 'system', content: system }, ...messagesFor(history)],
      tools: tools.map(t => ({ type: 'function', function: {
        name: t.name, description: t.description, parameters: t.input_schema,
      } })),
      ...(provider === 'openai' ? { max_completion_tokens: maxTokens } : { max_tokens: maxTokens }),
    }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 402 || result?.error?.code === 'insufficient_quota') throw new Error('PROVIDER_BALANCE');
    if (response.status === 401 || response.status === 403) throw new Error('PROVIDER_AUTH');
    if (response.status === 429) throw new Error('RATE_LIMIT');
    throw new Error('PROVIDER_HTTP_' + response.status);
  }
  const choice = result?.choices?.[0];
  const msg = choice?.message;
  const calls: Call[] = msg?.tool_calls ?? [];
  if (!Array.isArray(calls) || !['stop', 'tool_calls'].includes(choice?.finish_reason)
    || (choice.finish_reason === 'tool_calls' && !calls.length)) throw new Error('INVALID_COMPLETION');
  const content: OutputBlock[] = [];
  if (typeof msg?.content === 'string' && msg.content.trim()) content.push({ type: 'text', text: msg.content });
  for (const call of calls) {
    if (call.type !== 'function' || !call.id || !tools.some(t => t.name === call.function.name)) {
      throw new Error('INVALID_TOOL');
    }
    const input = JSON.parse(call.function.arguments);
    if (!input || Array.isArray(input) || typeof input !== 'object') throw new Error('INVALID_ARGUMENTS');
    content.push({ type: 'tool_use', id: call.id, name: call.function.name, input });
  }
  if (!content.length) throw new Error('EMPTY_COMPLETION');
  return {
    content, stop_reason: calls.length ? 'tool_use' : 'end_turn',
    usage: { input_tokens: result.usage?.prompt_tokens ?? 0, output_tokens: result.usage?.completion_tokens ?? 0,
      cached: result.usage?.prompt_tokens_details?.cached_tokens ?? 0 },
  };
}

export function failureCode(reason: string | null) {
  if (/credit balance is too low|PROVIDER_BALANCE/i.test(reason ?? '')) return 'PROVIDER_BALANCE';
  if (/authentication_error|PROVIDER_AUTH/.test(reason ?? '')) return 'PROVIDER_AUTH';
  if (/rate_limit_error|RATE_LIMIT/.test(reason ?? '')) return 'RATE_LIMIT';
  return 'MODEL_ERROR';
}
