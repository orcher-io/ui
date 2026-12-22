'use client';

import { useEffect, useMemo, useState } from 'react';
import { Badge, Box, Code, Flex, SegmentedControl, Spinner, Text } from '@radix-ui/themes';
import { Bot, Coins, Flame, Sparkles, Timer, Type, User, Wrench, type LucideIcon } from 'lucide-react';
import type { JournalEntry } from '../../../hooks/use-orcher-api';
import { IconTile } from '../../../components/icon-tile';
import { PayloadValue, hasPayload, type ShownPayload } from '../../../components/payload-value';
import { usePayloadKeys } from '../../../hooks/use-payload-keys';
import { openPayload } from '../../../lib/payload-seal';
import { agentCalls, agentTotals, formatCost, type AgentCall } from './agent-calls';
import { readAnswer, readPrompt, type ChatMessage, type MessagePart } from './agent-messages';

const tokens = new Intl.NumberFormat();

function duration(ms: number): string {
  if (!ms || ms < 0) return '—';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;
}

const isTool = (c: AgentCall) => c.kind === 'tool_call';
const isLive = (c: AgentCall) => c.status === 'running' || c.status === 'scheduled';
const nameOf = (c: AgentCall) => (isTool(c) ? c.toolName || c.taskType : c.model || c.taskType);
const costOf = (c: AgentCall) => (c.usage?.currency ? c.usage.costMicros : 0);
const startOf = (c: AgentCall) => c.startedMs ?? Date.parse(c.scheduledAt);

// ── Summary ─────────────────────────────────────────────────────────────────

function Stat({ icon, color, label, value, detail }: { icon: LucideIcon; color: string; label: string; value: string; detail?: string }) {
  return (
    <Flex gap="3" align="center" style={{ padding: '10px 14px', border: '1px solid var(--gray-a4)', minWidth: 0 }}>
      <IconTile icon={icon} color={color} size={28} />
      <Box style={{ minWidth: 0 }}>
        <Text as="div" style={{ fontSize: 11, color: 'var(--gray-9)' }}>{label}</Text>
        <Text as="div" style={{ fontSize: 18, fontWeight: 600, color: 'var(--gray-12)', lineHeight: 1.2 }}>{value}</Text>
        {detail && <Text as="div" style={{ fontSize: 11, color: 'var(--gray-9)' }}>{detail}</Text>}
      </Box>
    </Flex>
  );
}

// ── Timeline ────────────────────────────────────────────────────────────────

/** One row of the waterfall: the call, and where it sat in the run's time */
function TimelineRow({ call, span, selected, marks, share, onSelect }: {
  call: AgentCall;
  span: { start: number; end: number };
  selected: boolean;
  marks: string[];
  /** Its part of the run's tokens, 0 to 1 */
  share: number;
  onSelect: () => void;
}) {
  const tool = isTool(call);
  const live = isLive(call);
  const total = Math.max(1, span.end - span.start);
  const start = startOf(call);
  const end = call.endedMs ?? (live ? span.end : start);
  const left = Math.min(99, ((start - span.start) / total) * 100);
  const width = Math.min(100 - left, Math.max(1, ((end - start) / total) * 100));
  const color = call.status === 'failed' ? 'red' : tool ? 'amber' : 'violet';
  return (
    <Flex
      role="option"
      aria-selected={selected}
      aria-label={`${tool ? 'Tool call' : 'Model call'} ${nameOf(call)}`}
      tabIndex={0}
      align="center"
      gap="2"
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
      style={{
        padding: '6px 10px',
        paddingLeft: 10 + call.depth * 14,
        cursor: 'pointer',
        background: selected ? 'var(--gray-a3)' : undefined,
        boxShadow: selected ? 'inset 2px 0 0 var(--gray-12)' : undefined,
        borderTop: '1px solid var(--gray-a3)',
      }}
    >
      <IconTile icon={tool ? Wrench : Sparkles} color={tool ? 'amber' : 'violet'} size={20} />
      <Box style={{ width: 140, minWidth: 0, flexShrink: 0 }}>
        <Text as="div" style={{ fontSize: 12, color: 'var(--gray-12)', fontFamily: 'var(--code-font-family)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {nameOf(call)}
        </Text>
        <Flex gap="1" align="center" style={{ fontSize: 10, color: 'var(--gray-9)', whiteSpace: 'nowrap' }}>
          {call.status === 'failed' ? (
            <Text style={{ color: 'var(--red-11)' }}>failed</Text>
          ) : live ? (
            <Text>{call.status === 'running' ? 'running' : 'waiting'}</Text>
          ) : (
            <Text>{duration(call.durationMs)}</Text>
          )}
          {call.attempts > 1 && <Text>· {call.attempts} tries</Text>}
          {marks.map((m) => (
            <Flame key={m} size={10} aria-label={m} style={{ color: 'var(--orange-10)' }} />
          ))}
        </Flex>
      </Box>
      <Box style={{ position: 'relative', flex: 1, height: 16, minWidth: 60 }} aria-hidden>
        <Box style={{ position: 'absolute', left: 0, right: 0, top: 7, height: 2, background: 'var(--gray-a3)' }} />
        <Box
          style={{
            position: 'absolute', top: 3, bottom: 3, left: `${left}%`, width: `${width}%`, borderRadius: 3,
            background: `var(--${color}-9)`, opacity: live ? 0.5 : 1,
          }}
        />
      </Box>
      <Box title="Share of the run's tokens" aria-label="Share of the run's tokens" style={{ width: 36, flexShrink: 0 }} aria-hidden>
        {share > 0 && (
          <Box style={{ height: 4, background: 'var(--gray-a3)', borderRadius: 2 }}>
            <Box style={{ height: 4, width: `${Math.max(6, share * 100)}%`, background: 'var(--blue-9)', borderRadius: 2 }} />
          </Box>
        )}
      </Box>
    </Flex>
  );
}

// ── Conversation ────────────────────────────────────────────────────────────

/** A payload's value once opened with this tab's keys; null until it can be read */
function useOpened(payload?: ShownPayload): { value: unknown } | null {
  const keys = usePayloadKeys();
  const [opened, setOpened] = useState<{ value: unknown } | null>(null);
  useEffect(() => {
    setOpened(null);
    if (!payload) return;
    if ('text' in payload) {
      setOpened(payload.text ? { value: payload.text } : null);
      return;
    }
    let live = true;
    openPayload(payload.value, keys)
      .then((o) => { if (live) setOpened(o.state === 'open' && o.value !== null && o.value !== undefined ? { value: o.value } : null); })
      .catch(() => { if (live) setOpened(null); });
    return () => {
      live = false;
    };
  }, [payload, keys]);
  return opened;
}

const ROLE: Record<ChatMessage['role'], { label: string; icon: LucideIcon; color: string }> = {
  system: { label: 'System', icon: Bot, color: 'gray' },
  user: { label: 'User', icon: User, color: 'blue' },
  assistant: { label: 'Assistant', icon: Sparkles, color: 'violet' },
  tool: { label: 'Tool result', icon: Wrench, color: 'amber' },
};

const mono = { fontFamily: 'var(--code-font-family)', fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: 'var(--gray-12)' } as const;

function Json({ value }: { value: unknown }) {
  return <Box style={mono}>{typeof value === 'string' ? value : JSON.stringify(value, null, 2)}</Box>;
}

function Part({ part }: { part: MessagePart }) {
  if (part.type === 'text') {
    return <Text as="div" style={{ fontSize: 13, lineHeight: 1.55, whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: 'var(--gray-12)' }}>{part.text}</Text>;
  }
  if (part.type === 'tool_call') {
    return (
      <Box style={{ border: '1px solid var(--amber-a5)', background: 'var(--amber-a2)', padding: '6px 8px' }}>
        <Flex gap="2" align="center" mb="1">
          <Wrench size={12} style={{ color: 'var(--amber-11)' }} />
          <Text style={{ fontSize: 12, fontWeight: 500, fontFamily: 'var(--code-font-family)' }}>{part.name}</Text>
        </Flex>
        <Json value={part.args ?? {}} />
      </Box>
    );
  }
  return (
    <Box style={{ border: `1px solid var(--${part.isError ? 'red' : 'gray'}-a5)`, background: 'var(--gray-a2)', padding: '6px 8px', maxHeight: 280, overflow: 'auto' }}>
      <Json value={part.content} />
    </Box>
  );
}

function Message({ message }: { message: ChatMessage }) {
  const r = ROLE[message.role];
  return (
    <Flex gap="2" align="start" role="article" aria-label={r.label}>
      <IconTile icon={r.icon} color={r.color} size={22} />
      <Flex direction="column" gap="2" style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 11, color: 'var(--gray-9)', lineHeight: '22px' }}>{r.label}</Text>
        {message.parts.map((part, i) => (
          <Part key={i} part={part} />
        ))}
      </Flex>
    </Flex>
  );
}

function RawBlock({ label, payload, empty }: { label: string; payload?: ShownPayload; empty: string }) {
  return (
    <Box>
      <Text as="div" style={{ fontSize: 11, color: 'var(--gray-9)', marginBottom: 4 }}>{label}</Text>
      <Box style={{ ...mono, background: 'var(--gray-a2)', border: '1px solid var(--gray-a4)', padding: '8px 10px', maxHeight: 360, overflow: 'auto', color: hasPayload(payload) ? 'var(--gray-12)' : 'var(--gray-9)' }}>
        {hasPayload(payload) ? <PayloadValue payload={payload} /> : empty}
      </Box>
    </Box>
  );
}

const NO_PROMPT = "Not recorded: this run was journaled by an engine that kept only the input's size.";

/** The chosen call: what it was, what it used, and what was said */
function CallDetail({ call, marks }: { call: AgentCall; marks: string[] }) {
  const tool = isTool(call);
  const live = isLive(call);
  const [view, setView] = useState<'chat' | 'raw'>('chat');
  const prompt = useOpened(call.prompt);
  const answer = useOpened(call.answer);
  const promptMessages = !tool && prompt ? readPrompt(prompt.value) : null;
  const answerMessage = !tool && answer ? readAnswer(answer.value) : null;
  const canChat = tool ? Boolean(prompt || answer) : Boolean(promptMessages || answerMessage);
  const usage = call.usage;

  return (
    <Flex direction="column" gap="3" style={{ padding: 14, minWidth: 0 }}>
      <Flex gap="3" align="center">
        <IconTile icon={tool ? Wrench : Sparkles} color={tool ? 'amber' : 'violet'} size={28} />
        <Box style={{ flex: 1, minWidth: 0 }}>
          <Text as="div" style={{ fontSize: 14, fontWeight: 600, fontFamily: 'var(--code-font-family)', overflow: 'hidden', textOverflow: 'ellipsis' }}>{nameOf(call)}</Text>
          <Text as="div" style={{ fontSize: 11, color: 'var(--gray-9)' }}>
            {tool ? 'Tool call' : ['Model call', call.provider].filter(Boolean).join(' · ')} · task <Code size="1" variant="ghost">{call.taskId}</Code>
          </Text>
        </Box>
        {canChat && (
          <SegmentedControl.Root size="1" value={view} onValueChange={(v) => setView(v as 'chat' | 'raw')} aria-label="Show as">
            <SegmentedControl.Item value="chat">Conversation</SegmentedControl.Item>
            <SegmentedControl.Item value="raw">Raw</SegmentedControl.Item>
          </SegmentedControl.Root>
        )}
      </Flex>

      <Flex gap="2" wrap="wrap">
        {live && (
          <Badge color="blue" variant="soft"><Spinner size="1" /> {call.status === 'running' ? 'running' : 'waiting for a worker'}</Badge>
        )}
        {call.status === 'failed' && <Badge color="red" variant="soft">failed</Badge>}
        {!live && <Badge color="gray" variant="soft">{duration(call.durationMs)}</Badge>}
        {usage && (usage.inputTokens > 0 || usage.outputTokens > 0) && (
          <Badge color="gray" variant="soft">{tokens.format(usage.inputTokens)} in · {tokens.format(usage.outputTokens)} out</Badge>
        )}
        {usage && usage.costMicros > 0 && usage.currency && <Badge color="gray" variant="soft">{formatCost(usage.costMicros, usage.currency)}</Badge>}
        {usage?.finishReason && <Badge color="gray" variant="soft">stopped: {usage.finishReason}</Badge>}
        {call.attempts > 1 && <Badge color="gray" variant="soft">{call.attempts} attempts</Badge>}
        {marks.map((m) => (
          <Badge key={m} color="orange" variant="soft"><Flame size={11} /> {m}</Badge>
        ))}
      </Flex>

      {call.status === 'failed' && call.error && (
        <Box role="alert" style={{ padding: '8px 12px', background: 'var(--red-a2)', borderLeft: '3px solid var(--red-9)', fontSize: 12, color: 'var(--red-11)', wordBreak: 'break-word' }}>
          {call.error}
        </Box>
      )}

      {view === 'chat' && canChat ? (
        <Flex direction="column" gap="4" role="feed" aria-label="Conversation">
          {tool ? (
            <>
              {prompt && <Message message={{ role: 'assistant', parts: [{ type: 'tool_call', name: nameOf(call), args: prompt.value }] }} />}
              {answer && <Message message={{ role: 'tool', parts: [{ type: 'tool_result', content: answer.value }] }} />}
            </>
          ) : (
            <>
              {promptMessages ? promptMessages.map((m, i) => <Message key={i} message={m} />) : <RawBlock label="Prompt" payload={call.prompt} empty={NO_PROMPT} />}
              {answerMessage ? <Message message={answerMessage} /> : hasPayload(call.answer) && <RawBlock label="Answer" payload={call.answer} empty="" />}
            </>
          )}
          {live && (
            <Flex gap="2" align="center" style={{ fontSize: 12, color: 'var(--gray-9)' }}>
              <Spinner size="1" /> Waiting for the {tool ? 'result' : 'answer'}…
            </Flex>
          )}
        </Flex>
      ) : (
        <Flex direction="column" gap="3">
          <RawBlock label={tool ? 'Arguments' : 'Prompt'} payload={call.prompt} empty={NO_PROMPT} />
          <RawBlock label={tool ? 'Result' : 'Answer'} payload={call.answer} empty={call.status === 'completed' ? 'No result was journaled.' : 'Not answered yet.'} />
        </Flex>
      )}
    </Flex>
  );
}

// ── The section ─────────────────────────────────────────────────────────────

/** Whether a run made any model or tool call the agent view can show */
export function hasAgentCalls(entries: JournalEntry[]): boolean {
  return entries.some((e) => e.eventType.includes('TaskScheduled') && (e.payload as Record<string, unknown> | null)?.llm);
}

/** A run's model and tool calls: a timeline, and the chosen call as a conversation */
export function AgentSection({ entries, live = false }: { entries: JournalEntry[]; live?: boolean }) {
  const calls = useMemo(() => agentCalls(entries), [entries]);
  const totals = useMemo(() => agentTotals(calls), [calls]);
  // Until the reader picks a call, show the newest: while the agent runs, that follows it
  const [picked, setPicked] = useState<string | null>(null);
  const selected = calls.find((c) => c.taskId === picked) ?? calls[calls.length - 1];

  // The slowest and the costliest call, when there are calls to compare
  const marks = useMemo(() => {
    const out = new Map<string, string[]>();
    const mark = (c: AgentCall | undefined, m: string) => c && out.set(c.taskId, [...(out.get(c.taskId) ?? []), m]);
    const done = calls.filter((c) => c.durationMs > 0);
    if (done.length > 2) mark(done.reduce((a, c) => (c.durationMs > a.durationMs ? c : a)), 'slowest');
    const costly = calls.filter((c) => costOf(c) > 0);
    if (costly.length > 2) mark(costly.reduce((a, c) => (costOf(c) > costOf(a) ? c : a)), 'most expensive');
    return out;
  }, [calls]);

  // The clock moves on while a call runs, so its bar grows
  const [now, setNow] = useState(() => Date.now());
  const running = live && calls.some(isLive);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);

  if (calls.length === 0) {
    return <Text size="2" color="gray">This run made no model or tool calls.</Text>;
  }

  const start = Math.min(...calls.map(startOf));
  const end = Math.max(...calls.map((c) => c.endedMs ?? (isLive(c) && running ? now : startOf(c))));
  const span = { start, end: Math.max(end, start + 1) };
  const allTokens = totals.inputTokens + totals.outputTokens;
  const cost = totals.cost.map((c) => formatCost(c.micros, c.currency)).join(' + ');

  return (
    <Flex direction="column" gap="3">
      <Box role="list" aria-label="Agent totals" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(180px, 100%), 1fr))', gap: 8 }}>
        <Box role="listitem">
          <Stat icon={Sparkles} color="violet" label="Calls" value={`${calls.length}`} detail={`${totals.modelCalls} model · ${totals.toolCalls} tool`} />
        </Box>
        <Box role="listitem">
          <Stat icon={Type} color="blue" label="Tokens" value={tokens.format(allTokens)} detail={`${tokens.format(totals.inputTokens)} in · ${tokens.format(totals.outputTokens)} out`} />
        </Box>
        <Box role="listitem">
          <Stat icon={Coins} color="green" label="Cost" value={cost || '—'} detail={cost ? 'as the workers reported it' : 'not reported'} />
        </Box>
        <Box role="listitem">
          <Stat icon={Timer} color="amber" label="Time" value={duration(span.end - span.start)} detail={`${duration(totals.modelMs)} in models · ${duration(totals.toolMs)} in tools`} />
        </Box>
      </Box>

      <Box style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(360px, 100%), 1fr))', border: '1px solid var(--gray-a4)', alignItems: 'start' }}>
        <Box style={{ minWidth: 0, borderRight: '1px solid var(--gray-a4)' }}>
          <Flex justify="between" align="center" style={{ padding: '6px 10px', fontSize: 11, color: 'var(--gray-9)' }}>
            <Flex gap="1" align="center">
              {running && <Box style={{ width: 6, height: 6, borderRadius: 3, background: 'var(--green-9)' }} />}
              <Text>{running ? 'Live' : 'Timeline'}</Text>
            </Flex>
            <Flex gap="2" align="center">
              <Text style={{ fontVariantNumeric: 'tabular-nums' }}>0 → {duration(span.end - span.start)}</Text>
              {allTokens > 0 && <Text style={{ width: 36, textAlign: 'right', whiteSpace: 'nowrap' }}>Share</Text>}
            </Flex>
          </Flex>
          <Box role="listbox" aria-label="Agent calls">
            {calls.map((call) => (
              <TimelineRow
                key={call.taskId}
                call={call}
                span={span}
                selected={call.taskId === selected?.taskId}
                marks={marks.get(call.taskId) ?? []}
                share={allTokens ? ((call.usage?.inputTokens ?? 0) + (call.usage?.outputTokens ?? 0)) / allTokens : 0}
                onSelect={() => setPicked(call.taskId)}
              />
            ))}
          </Box>
        </Box>
        <Box role="region" aria-label="Selected call" style={{ minWidth: 0 }}>
          {selected && <CallDetail key={selected.taskId} call={selected} marks={marks.get(selected.taskId) ?? []} />}
        </Box>
      </Box>
    </Flex>
  );
}
