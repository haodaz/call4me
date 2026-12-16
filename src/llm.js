import { config } from './config.js';

/**
 * One door to the model. Every part of Call 4 Me (call planner, live caller,
 * report writer, simulated rep) talks through here.
 *
 *   streamChat({ system, messages, signal, onToken }) -> { text, usage, model, provider, timing }
 *   complete({ system, messages, maxTokens, temperature }) -> { text, ... }
 *   completeJson({ system, messages, ... }) -> parsed object (throws on bad JSON)
 *
 * Switching brains is one line in .env.local (LLM_PROVIDER=fireworks|anthropic|openai).
 */

const EMPTY_REPLY = 'EMPTY_REPLY';

export async function streamChat({ system, messages, signal, onToken, temperature = 0.6, maxTokens = 400 }) {
  const provider = config.llm.provider;
  if (provider === 'anthropic') return anthropicChat({ system, messages, signal, onToken, temperature, maxTokens });
  if (provider === 'openai') return openaiCompatible({ which: 'openai', system, messages, signal, onToken, temperature, maxTokens });
  if (provider === 'fireworks') return openaiCompatible({ which: 'fireworks', system, messages, signal, onToken, temperature, maxTokens });
  throw new Error(`LLM_PROVIDER "${provider}" is not one of fireworks | anthropic | openai`);
}

/**
 * One step of a tool-calling conversation (OpenAI-compatible providers):
 * streams text through onText and collects tool calls.
 *   chatWithTools({ system, messages, tools, signal, onText })
 *     -> { text, toolCalls: [{ id, name, args }], finishReason, usage, model, provider, timing }
 */
export async function chatWithTools({ system, messages, tools = [], signal, onText, temperature = 0.4, maxTokens = 1400 }) {
  const provider = config.llm.provider;
  if (provider !== 'fireworks' && provider !== 'openai') {
    throw new Error(`Tool calling needs an OpenAI-compatible provider (fireworks/openai); LLM_PROVIDER is "${provider}"`);
  }
  const cfg = config.llm[provider];
  if (!cfg.apiKey) throw new Error(`${provider.toUpperCase()} key missing — fill it in .env.local`);

  const started = Date.now();
  let firstTokenAt = null;
  let text = '';
  let finishReason = null;
  let usage = {};
  const calls = new Map(); // index -> { id, name, args }

  const body = {
    model: cfg.model,
    messages: [{ role: 'system', content: system }, ...messages],
    temperature,
    max_tokens: maxTokens,
    stream: true,
    stream_options: { include_usage: true },
  };
  if (tools.length) {
    body.tools = tools;
    body.tool_choice = 'auto';
  }

  const response = await fetch(`${cfg.baseUrl}/chat/completions`, {
    method: 'POST',
    signal,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.apiKey}` },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const errBody = await response.text();
    throw new Error(`${provider} ${response.status}: ${errBody.slice(0, 300)}`);
  }

  await readSSE(response, (event) => {
    const choice = event.choices?.[0];
    const delta = choice?.delta || {};
    if (delta.content) {
      if (firstTokenAt === null) firstTokenAt = Date.now();
      text += delta.content;
      onText?.(delta.content);
    }
    if (Array.isArray(delta.tool_calls)) {
      for (const tc of delta.tool_calls) {
        const idx = tc.index ?? 0;
        const cur = calls.get(idx) || { id: '', name: '', args: '' };
        if (tc.id) cur.id = tc.id;
        if (tc.function?.name) cur.name = tc.function.name;
        if (tc.function?.arguments) cur.args += tc.function.arguments;
        calls.set(idx, cur);
      }
    }
    if (choice?.finish_reason) finishReason = choice.finish_reason;
    if (event.usage) usage = event.usage;
  });

  const toolCalls = [...calls.values()]
    .filter((c) => c.name)
    .map((c) => {
      let args = {};
      try {
        args = c.args ? JSON.parse(c.args) : {};
      } catch {
        args = { _raw: c.args };
      }
      return { id: c.id || `call_${Math.random().toString(36).slice(2, 10)}`, name: c.name, args };
    });

  if (!text.trim() && !toolCalls.length) {
    throw new Error(EMPTY_REPLY + ` (${provider}, tool step)`);
  }

  return {
    provider,
    model: cfg.model,
    text,
    toolCalls,
    finishReason,
    usage: { inputTokens: usage.prompt_tokens ?? null, outputTokens: usage.completion_tokens ?? null },
    timing: { firstTokenMs: firstTokenAt ? firstTokenAt - started : null, totalMs: Date.now() - started },
  };
}

/** Non-streaming call for planning and reporting. Retries empty replies. */
export async function complete({ system, messages, temperature = 0.3, maxTokens = 900, attempts = 3 }) {
  let lastErr;
  for (let i = 1; i <= attempts; i++) {
    try {
      const res = await streamChat({ system, messages, temperature, maxTokens });
      return res;
    } catch (err) {
      lastErr = err;
      if (err.message !== EMPTY_REPLY) throw err;
    }
  }
  throw lastErr;
}

/** Ask for JSON and get an object back. Strips code fences, retries on bad JSON. */
export async function completeJson({ system, messages, temperature = 0.2, maxTokens = 1200, attempts = 3 }) {
  let lastErr;
  let feedback = '';
  for (let i = 1; i <= attempts; i++) {
    const msgs = feedback
      ? [...messages, { role: 'assistant', content: lastRaw || '' }, { role: 'user', content: feedback }]
      : messages;
    let res;
    try {
      res = await complete({ system, messages: msgs, temperature, maxTokens, attempts: 2 });
    } catch (err) {
      lastErr = err;
      if (err.message !== EMPTY_REPLY) throw err;
      continue;
    }
    lastRaw = res.text;
    const parsed = tryParseJson(res.text);
    if (parsed && typeof parsed === 'object') return { ...res, data: parsed };
    lastErr = new Error('model did not return valid JSON');
    feedback = 'That was not valid JSON. Reply again with ONLY the JSON object, no prose, no code fences.';
  }
  throw lastErr;
}
let lastRaw = '';

function tryParseJson(text) {
  const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function readSSE(response, cb) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const payload = trimmed.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        cb(JSON.parse(payload));
      } catch {
        // keep-alives and partial frames are ignored
      }
    }
  }
}

async function openaiCompatible({ which, system, messages, signal, onToken, temperature, maxTokens }) {
  const cfg = config.llm[which];
  if (!cfg.apiKey) throw new Error(`${which.toUpperCase()} key missing — fill it in .env.local`);

  const started = Date.now();
  let firstTokenAt = null;
  let text = '';
  let reasoningChars = 0;
  let usage = {};

  const response = await fetch(`${cfg.baseUrl}/chat/completions`, {
    method: 'POST',
    signal,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.apiKey}` },
    body: JSON.stringify({
      model: cfg.model,
      messages: [{ role: 'system', content: system }, ...messages],
      temperature,
      max_tokens: maxTokens,
      stream: true,
      stream_options: { include_usage: true },
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`${which} ${response.status}: ${body.slice(0, 300)}`);
  }

  await readSSE(response, (event) => {
    const delta = event.choices?.[0]?.delta?.content;
    if (delta) {
      if (firstTokenAt === null) firstTokenAt = Date.now();
      text += delta;
      onToken?.(delta);
    }
    const reasoning = event.choices?.[0]?.delta?.reasoning_content;
    if (reasoning) reasoningChars += reasoning.length;
    if (event.usage) usage = event.usage;
  });

  if (!text.trim()) {
    // Some routed models spend the whole budget on hidden reasoning and send
    // back nothing visible. Make that a named error so callers can retry.
    throw new Error(EMPTY_REPLY + ` (${which}, reasoning chars: ${reasoningChars}, out tokens: ${usage.completion_tokens ?? '?'})`);
  }

  return {
    provider: which,
    model: cfg.model,
    text,
    usage: { inputTokens: usage.prompt_tokens ?? null, outputTokens: usage.completion_tokens ?? null },
    timing: { firstTokenMs: firstTokenAt ? firstTokenAt - started : null, totalMs: Date.now() - started },
  };
}

async function anthropicChat({ system, messages, signal, onToken, temperature, maxTokens }) {
  const cfg = config.llm.anthropic;
  if (!cfg.apiKey) throw new Error('ANTHROPIC_API_KEY missing — fill it in .env.local');

  const started = Date.now();
  let firstTokenAt = null;
  let text = '';
  let usage = {};

  const response = await fetch(`${cfg.baseUrl}/messages`, {
    method: 'POST',
    signal,
    headers: { 'content-type': 'application/json', 'x-api-key': cfg.apiKey, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: cfg.model, system, messages, temperature, max_tokens: maxTokens, stream: true }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`anthropic ${response.status}: ${body.slice(0, 300)}`);
  }

  await readSSE(response, (event) => {
    if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') {
      if (firstTokenAt === null) firstTokenAt = Date.now();
      text += event.delta.text;
      onToken?.(event.delta.text);
    }
    if (event.type === 'message_start' && event.message?.usage) usage.inputTokens = event.message.usage.input_tokens;
    if (event.type === 'message_delta' && event.usage) usage.outputTokens = event.usage.output_tokens;
  });

  if (!text.trim()) throw new Error(EMPTY_REPLY + ' (anthropic)');

  return {
    provider: 'anthropic',
    model: cfg.model,
    text,
    usage,
    timing: { firstTokenMs: firstTokenAt ? firstTokenAt - started : null, totalMs: Date.now() - started },
  };
}
