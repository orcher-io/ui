/**
 * A run's model and tool calls, read from its journal for the agent view.
 *
 * A task is a call when its TaskScheduled entry carries `llm`: the task's
 * `orcher.llm` header as JSON, which an SDK or a framework adapter writes
 * ({kind, provider, model, tool_name, parent_step_id}). What an attempt used
 * comes as `usage` on its TaskCompleted or TaskFailed entry. The answer is the
 * task's result; the prompt is the task's input, on engines that journal it.
 * Time is each attempt's own duration.
 */
import type { JournalEntry } from '../../../hooks/use-orcher-api';
import type { ShownPayload } from '../../../components/payload-value';
import { journaledTaskResult, stepResult } from './task-result';

type Payload = Record<string, unknown>;

/** What an attempt reports it used. 0 or empty means not reported. */
export interface CallUsage {
  inputTokens: number;
  outputTokens: number;
  finishReason: string;
  /** Millionths of `currency` */
  costMicros: number;
  /** ISO 4217 code, such as USD */
  currency: string;
}

export interface AgentCall {
  taskId: string;
  taskType: string;
  /** `model_call`, `tool_call`, or what the header said */
  kind: string;
  provider?: string;
  model?: string;
  toolName?: string;
  /** The call this one was made for, such as the model call that asked for a tool */
  parentStepId?: string;
  status: 'scheduled' | 'running' | 'completed' | 'failed';
  scheduledAt: string;
  /** When a worker first took it, as epoch ms */
  startedMs?: number;
  /** When its last attempt ended, as epoch ms */
  endedMs?: number;
  /** The task's input, when the engine journals more than its size */
  prompt?: ShownPayload;
  answer?: ShownPayload;
  error?: string;
  attempts: number;
  /** Summed over attempts */
  durationMs: number;
  usage?: CallUsage;
  /** How deep it sits under its parents, for indenting */
  depth: number;
}

const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

function usageOf(p: Payload): CallUsage | undefined {
  const u = p.usage;
  if (!u || typeof u !== 'object') return undefined;
  const o = u as Payload;
  return {
    inputTokens: num(o.input_tokens),
    outputTokens: num(o.output_tokens),
    finishReason: str(o.finish_reason) ?? '',
    costMicros: num(o.cost_micros),
    currency: str(o.currency) ?? '',
  };
}

/** Add one attempt's usage to what the call has */
function addUsage(into: CallUsage | undefined, more: CallUsage | undefined): CallUsage | undefined {
  if (!more) return into;
  if (!into) return { ...more };
  return {
    inputTokens: into.inputTokens + more.inputTokens,
    outputTokens: into.outputTokens + more.outputTokens,
    finishReason: more.finishReason || into.finishReason,
    // Attempts of one call are billed alike; a second currency is not added in
    costMicros: !into.currency || into.currency === more.currency ? into.costMicros + more.costMicros : into.costMicros,
    currency: into.currency || more.currency,
  };
}

/**
 * The task's input as the journal keeps it (`input.value`): as the data
 * converter wrote it, sealed when encrypted. Engines before it was journaled
 * give only the size (`input.input`), and `null` means no input.
 */
function promptOf(p: Payload): ShownPayload | undefined {
  const input = p.input as Payload | undefined;
  if (!input || typeof input !== 'object' || !('value' in input) || input.value === null) return undefined;
  return { value: input.value };
}

/** The run's calls, in the order they were made; empty for a run that made none */
export function agentCalls(entries: JournalEntry[]): AgentCall[] {
  const calls = new Map<string, AgentCall>();
  for (const entry of entries) {
    const p = (entry.payload ?? {}) as Payload;
    const type = entry.eventType;
    if (type.includes('StepCompleted')) {
      const step = stepResult(p);
      const call = step && calls.get(step.taskId);
      if (step && call) call.answer = step.result;
      continue;
    }
    const taskId = str(p.task_id) ?? str(p.taskId);
    if (!taskId) continue;
    if (type.includes('TaskScheduled')) {
      const llm = p.llm;
      if (!llm || typeof llm !== 'object') continue;
      const h = llm as Payload;
      calls.set(taskId, {
        taskId,
        taskType: str(p.task_type) ?? str(p.taskType) ?? '',
        kind: str(h.kind) ?? (str(h.tool_name) ? 'tool_call' : 'model_call'),
        provider: str(h.provider),
        model: str(h.model),
        toolName: str(h.tool_name),
        parentStepId: str(h.parent_step_id),
        status: 'scheduled',
        scheduledAt: entry.timestamp,
        prompt: promptOf(p),
        attempts: 0,
        durationMs: 0,
        depth: 0,
      });
      continue;
    }
    const call = calls.get(taskId);
    if (!call) continue;
    if (type.includes('TaskStarted')) {
      call.status = 'running';
      call.startedMs ??= Date.parse(entry.timestamp);
    } else if (type.includes('TaskCompleted') || type.includes('TaskFailed')) {
      const failed = type.includes('TaskFailed');
      call.attempts = Math.max(call.attempts + 1, num(p.execution_attempt));
      call.durationMs += num(p.duration_ms);
      const ended = Date.parse(str(p.completed_at) ?? entry.timestamp);
      call.endedMs = ended;
      // Engines that journal no TaskStarted: the attempt began its duration before it ended
      call.startedMs ??= ended - num(p.duration_ms);
      call.usage = addUsage(call.usage, usageOf(p));
      if (failed) {
        // A failure that is retried leaves the call running; the last word wins
        call.status = 'failed';
        call.error = str(p.message) ?? str(p.error) ?? call.error;
      } else {
        call.status = 'completed';
        call.error = undefined;
        call.answer = journaledTaskResult(p) ?? call.answer;
      }
    }
  }

  const list = [...calls.values()];
  for (const call of list) {
    let depth = 0;
    let parent = call.parentStepId ? calls.get(call.parentStepId) : undefined;
    const seen = new Set<string>([call.taskId]);
    while (parent && !seen.has(parent.taskId) && depth < 8) {
      seen.add(parent.taskId);
      depth += 1;
      parent = parent.parentStepId ? calls.get(parent.parentStepId) : undefined;
    }
    call.depth = depth;
  }
  return list;
}

/** Totals for the summary above the calls */
export function agentTotals(calls: AgentCall[]) {
  const cost = new Map<string, number>();
  let inputTokens = 0;
  let outputTokens = 0;
  let modelMs = 0;
  let toolMs = 0;
  for (const call of calls) {
    if (call.kind === 'tool_call') toolMs += call.durationMs;
    else modelMs += call.durationMs;
    if (!call.usage) continue;
    inputTokens += call.usage.inputTokens;
    outputTokens += call.usage.outputTokens;
    if (call.usage.costMicros && call.usage.currency) {
      cost.set(call.usage.currency, (cost.get(call.usage.currency) ?? 0) + call.usage.costMicros);
    }
  }
  return {
    modelCalls: calls.filter((c) => c.kind !== 'tool_call').length,
    toolCalls: calls.filter((c) => c.kind === 'tool_call').length,
    inputTokens,
    outputTokens,
    cost: [...cost.entries()].map(([currency, micros]) => ({ currency, micros })),
    modelMs,
    toolMs,
  };
}

/** Millionths of a currency as money: $0.0041, €1.20 */
export function formatCost(micros: number, currency: string): string {
  const amount = micros / 1_000_000;
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      // Model calls cost fractions of a cent: keep them visible below one unit
      maximumFractionDigits: amount !== 0 && amount < 1 ? 4 : 2,
    }).format(amount);
  } catch {
    return `${amount.toFixed(4)} ${currency}`;
  }
}
