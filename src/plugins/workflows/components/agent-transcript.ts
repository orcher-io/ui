/**
 * A run's model and tool calls as one conversation: each message once, in the
 * order it was first said, with the agent's work between a user's message and
 * its reply gathered into steps.
 *
 * Every model call's prompt carries the conversation so far, so reading the
 * prompts in order and keeping only messages not yet seen gives the run's
 * transcript. The tool calls a model asked for are matched to the tool tasks
 * the run made for them (by the parent step and the tool's name), so a step
 * shows the task's own result, timing and error.
 */
import type { AgentCall } from './agent-calls';
import { readAnswer, readPrompt, type ChatMessage, type MessagePart } from './agent-messages';

/** What a call's prompt and answer hold once opened; undefined when not readable */
export interface OpenedCall {
  prompt?: unknown;
  answer?: unknown;
}

export type Step =
  /** A model call on the way to the reply: what it said alongside its tool calls */
  | { kind: 'model'; call: AgentCall; text: string; tools: number }
  /** A tool the agent ran */
  | {
      kind: 'tool';
      name: string;
      args: unknown;
      call?: AgentCall;
      /** The result as the next prompt reported it, when there is no tool task to read */
      result?: unknown;
      isError?: boolean;
    };

export interface Turn {
  /** What the user said to start this turn; empty when the run began without a user message */
  user: ChatMessage[];
  steps: Step[];
  /** The assistant's answer to the user, once there is one */
  reply?: { message: ChatMessage; call?: AgentCall };
}

export interface Transcript {
  system?: ChatMessage;
  turns: Turn[];
  /** Whether any prompt could be read as messages; false means the view shows calls only */
  readable: boolean;
}

const key = (m: ChatMessage) => JSON.stringify(m);
const textOf = (parts: MessagePart[]) =>
  parts
    .filter((p): p is { type: 'text'; text: string } => p.type === 'text')
    .map((p) => p.text)
    .join('\n\n')
    .trim();
const toolCallsOf = (m: ChatMessage) =>
  m.parts.filter((p): p is Extract<MessagePart, { type: 'tool_call' }> => p.type === 'tool_call');

export function buildTranscript(calls: AgentCall[], opened: Map<string, OpenedCall>): Transcript {
  const seen = new Set<string>();
  const turns: Turn[] = [];
  let system: ChatMessage | undefined;
  let readable = false;
  // Tool steps waiting for a result from a later prompt, by the model's tool call id
  const byToolId = new Map<string, Extract<Step, { kind: 'tool' }>>();
  const used = new Set<string>();

  const turn = (): Turn => {
    if (turns.length === 0) turns.push({ user: [], steps: [] });
    return turns[turns.length - 1];
  };
  // A reply followed by more work was a step after all
  const demoteReply = (t: Turn) => {
    if (!t.reply) return;
    const { message, call } = t.reply;
    if (call) t.steps.push({ kind: 'model', call, text: textOf(message.parts), tools: 0 });
    t.reply = undefined;
  };
  const toolStep = (call: AgentCall, name?: string, args?: unknown): Extract<Step, { kind: 'tool' }> => {
    used.add(call.taskId);
    const o = opened.get(call.taskId);
    return { kind: 'tool', name: name ?? call.toolName ?? call.taskType, args: args ?? o?.prompt, call };
  };

  for (const call of calls) {
    if (used.has(call.taskId)) continue;
    if (call.kind === 'tool_call') {
      // A tool the run called without a model asking for it
      const t = turn();
      demoteReply(t);
      t.steps.push(toolStep(call));
      continue;
    }
    used.add(call.taskId);
    const o = opened.get(call.taskId);
    const prompt = o?.prompt !== undefined ? readPrompt(o.prompt) : null;
    if (prompt) readable = true;
    for (const m of prompt ?? []) {
      const k = key(m);
      if (seen.has(k)) continue;
      seen.add(k);
      if (m.role === 'system') {
        system ??= m;
      } else if (m.role === 'user') {
        const last = turns[turns.length - 1];
        if (last && last.steps.length === 0 && !last.reply) last.user.push(m);
        else turns.push({ user: [m], steps: [] });
      } else if (m.role === 'tool') {
        for (const p of m.parts) {
          if (p.type !== 'tool_result') continue;
          const step = p.id ? byToolId.get(p.id) : undefined;
          if (step && !step.call) {
            step.result = p.content;
            step.isError = p.isError;
          }
        }
      } else {
        // Earlier conversation the run was given, not said by its own calls
        const t = turn();
        demoteReply(t);
        if (toolCallsOf(m).length === 0) t.reply = { message: m };
        else t.steps.push({ kind: 'tool', name: toolCallsOf(m)[0].name, args: toolCallsOf(m)[0].args });
      }
    }

    const t = turn();
    demoteReply(t);
    const answer = o?.answer !== undefined ? readAnswer(o.answer) : null;
    if (answer) seen.add(key(answer));
    const asked = answer ? toolCallsOf(answer) : [];
    const children = calls.filter((c) => c.kind === 'tool_call' && c.parentStepId === call.taskId && !used.has(c.taskId));
    const live = call.status === 'running' || call.status === 'scheduled';

    if (answer && asked.length === 0 && children.length === 0 && call.status !== 'failed') {
      t.reply = { message: answer, call };
      continue;
    }
    t.steps.push({ kind: 'model', call, text: answer ? textOf(answer.parts) : '', tools: asked.length || children.length });
    if (live && !answer) continue;
    for (const ask of asked) {
      const task = children.find((c) => !used.has(c.taskId) && (c.toolName ?? c.taskType) === ask.name);
      const step: Extract<Step, { kind: 'tool' }> = task ? toolStep(task, ask.name, ask.args) : { kind: 'tool', name: ask.name, args: ask.args };
      if (ask.id) byToolId.set(ask.id, step);
      t.steps.push(step);
    }
    for (const c of children) if (!used.has(c.taskId)) t.steps.push(toolStep(c));
  }
  return { system, turns, readable };
}

/** Counts for a turn's "worked" line */
export function workOf(t: Turn) {
  const calls = t.steps.flatMap((s) => (s.call ? [s.call] : []));
  const start = Math.min(...calls.map((c) => c.startedMs ?? Date.parse(c.scheduledAt)));
  const end = Math.max(...calls.map((c) => c.endedMs ?? c.startedMs ?? Date.parse(c.scheduledAt)));
  return {
    models: t.steps.filter((s) => s.kind === 'model').length,
    tools: t.steps.filter((s) => s.kind === 'tool').length,
    errors: calls.filter((c) => c.status === 'failed').length + t.steps.filter((s) => s.kind === 'tool' && s.isError).length,
    retries: calls.reduce((n, c) => n + Math.max(0, c.attempts - 1), 0),
    live: calls.some((c) => c.status === 'running' || c.status === 'scheduled'),
    ms: calls.length ? Math.max(0, end - start) : 0,
  };
}
