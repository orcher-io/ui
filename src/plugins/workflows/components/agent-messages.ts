/**
 * A model call's prompt and answer as chat messages, for the agent view.
 *
 * Reads the shapes the common model APIs use, as a worker passes them through
 * as a task's input and result: Anthropic Messages (`system`, `messages` with
 * text, tool_use and tool_result blocks; a response's `content`), OpenAI Chat
 * Completions (`messages` with `tool_calls` and `tool` messages; a response's
 * `choices[0].message`), and plain text. Anything else is not guessed at:
 * `readMessages` answers null and the view shows the JSON.
 */

export type MessageRole = 'system' | 'user' | 'assistant' | 'tool';

export type MessagePart =
  | { type: 'text'; text: string }
  | { type: 'tool_call'; name: string; args: unknown; id?: string }
  | { type: 'tool_result'; content: unknown; id?: string; isError?: boolean };

export interface ChatMessage {
  role: MessageRole;
  parts: MessagePart[];
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === 'string' ? v : undefined);

/** JSON text as its value, other text as it is */
function parsedArgs(v: unknown): unknown {
  if (typeof v !== 'string') return v;
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
}

function role(v: unknown): MessageRole | undefined {
  if (v === 'system' || v === 'developer') return 'system';
  if (v === 'user' || v === 'human') return 'user';
  if (v === 'assistant' || v === 'model' || v === 'ai') return 'assistant';
  if (v === 'tool' || v === 'function') return 'tool';
  return undefined;
}

/** A message's content: a string, or a list of typed blocks */
function parts(content: unknown): MessagePart[] | null {
  if (typeof content === 'string') return content ? [{ type: 'text', text: content }] : [];
  if (content === null || content === undefined) return [];
  if (!Array.isArray(content)) return null;
  const out: MessagePart[] = [];
  for (const block of content) {
    if (typeof block === 'string') {
      out.push({ type: 'text', text: block });
      continue;
    }
    if (!isObj(block)) return null;
    const type = str(block.type);
    if ((type === 'text' || type === 'input_text' || type === 'output_text') && typeof block.text === 'string') {
      out.push({ type: 'text', text: block.text });
    } else if (type === 'tool_use') {
      out.push({ type: 'tool_call', name: str(block.name) ?? 'tool', args: block.input, id: str(block.id) });
    } else if (type === 'tool_result') {
      const inner = parts(block.content);
      const content = inner && inner.every((p) => p.type === 'text') ? inner.map((p) => (p as { text: string }).text).join('\n') : block.content;
      out.push({ type: 'tool_result', content, id: str(block.tool_use_id), isError: block.is_error === true });
    } else if (type === 'thinking' || type === 'redacted_thinking' || type === 'image' || type === 'document') {
      // Not shown as text; noted so the reader knows it was there
      out.push({ type: 'text', text: `[${type.replace('_', ' ')}]` });
    } else {
      return null;
    }
  }
  return out;
}

/** One message in either API's shape */
function message(m: unknown): ChatMessage | null {
  if (!isObj(m)) return null;
  const r = role(m.role);
  if (!r) return null;
  const p = parts(m.content);
  if (!p) return null;
  // OpenAI: an assistant's tool calls, and a tool message answering one
  if (Array.isArray(m.tool_calls)) {
    for (const call of m.tool_calls) {
      if (!isObj(call)) continue;
      const fn = isObj(call.function) ? call.function : call;
      p.push({ type: 'tool_call', name: str(fn.name) ?? 'tool', args: parsedArgs(fn.arguments ?? fn.args), id: str(call.id) });
    }
  }
  if (r === 'tool') {
    const text = p.map((x) => (x.type === 'text' ? x.text : '')).join('\n');
    return { role: 'tool', parts: [{ type: 'tool_result', content: parsedArgs(text), id: str(m.tool_call_id) }] };
  }
  // Anthropic puts tool results in a user message: show them as the tool's
  if (r === 'user' && p.length > 0 && p.every((x) => x.type === 'tool_result')) return { role: 'tool', parts: p };
  return { role: r, parts: p };
}

/** A prompt's messages, or null when it is in no shape this knows */
export function readPrompt(value: unknown): ChatMessage[] | null {
  if (typeof value === 'string') return value ? [{ role: 'user', parts: [{ type: 'text', text: value }] }] : null;
  if (!isObj(value)) return null;
  const out: ChatMessage[] = [];
  const system = value.system ?? value.instructions;
  if (system !== undefined) {
    const p = parts(system);
    if (p && p.length) out.push({ role: 'system', parts: p });
  }
  const list = value.messages ?? value.input;
  if (Array.isArray(list)) {
    for (const m of list) {
      const read = message(m);
      if (!read) return null;
      out.push(read);
    }
  } else if (typeof value.prompt === 'string') {
    out.push({ role: 'user', parts: [{ type: 'text', text: value.prompt }] });
  }
  return out.length ? out : null;
}

/** An answer as the assistant's message, or null when it is in no shape this knows */
export function readAnswer(value: unknown): ChatMessage | null {
  if (typeof value === 'string') return { role: 'assistant', parts: [{ type: 'text', text: value }] };
  if (!isObj(value)) return null;
  // OpenAI: the first choice's message
  if (Array.isArray(value.choices) && isObj(value.choices[0]) && isObj(value.choices[0].message)) {
    return message({ role: 'assistant', ...value.choices[0].message });
  }
  // Anthropic: a response, or a message
  if (value.content !== undefined && (value.role === undefined || value.role === 'assistant')) {
    const p = parts(value.content);
    if (p) return { role: 'assistant', parts: p };
  }
  if (value.role !== undefined) return message(value);
  // Plain shapes a worker may return
  const p: MessagePart[] = [];
  if (typeof value.text === 'string') p.push({ type: 'text', text: value.text });
  if (Array.isArray(value.tool_calls)) {
    for (const call of value.tool_calls) {
      if (!isObj(call)) continue;
      const fn = isObj(call.function) ? call.function : call;
      p.push({ type: 'tool_call', name: str(fn.name) ?? 'tool', args: parsedArgs(fn.arguments ?? fn.args ?? fn.input), id: str(call.id) });
    }
  }
  return p.length ? { role: 'assistant', parts: p } : null;
}
