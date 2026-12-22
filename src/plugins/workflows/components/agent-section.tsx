'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Badge, Box, Code, Flex, IconButton, SegmentedControl, Spinner, Text, TextField, Tooltip } from '@radix-ui/themes';
import {
  AlertTriangle, Bot, ChevronDown, ChevronRight, ChevronUp, Coins, Hash, PanelLeftClose, PanelLeftOpen, Search,
  Sparkles, Timer, Wrench, X, type LucideIcon,
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { JournalEntry } from '../../../hooks/use-orcher-api';
import { IconTile } from '../../../components/icon-tile';
import { PayloadValue, hasPayload, type ShownPayload } from '../../../components/payload-value';
import { usePayloadKeys } from '../../../hooks/use-payload-keys';
import { openPayload } from '../../../lib/payload-seal';
import { agentCalls, agentTotals, formatCost, type AgentCall } from './agent-calls';
import { readAnswer, readPrompt, type ChatMessage, type MessagePart } from './agent-messages';
import { buildTranscript, workOf, type OpenedCall, type Step, type Turn } from './agent-transcript';

const tokens = new Intl.NumberFormat();
const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });

function duration(ms: number): string {
  if (!ms || ms < 0) return '—';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;
}

const isTool = (c: AgentCall) => c.kind === 'tool_call';
const isLive = (c: AgentCall) => c.status === 'running' || c.status === 'scheduled';
const nameOf = (c: AgentCall) => (isTool(c) ? c.toolName || c.taskType : c.model || c.taskType);
const tokensOf = (c: AgentCall) => (c.usage ? c.usage.inputTokens + c.usage.outputTokens : 0);
const costOf = (c: AgentCall) => (c.usage?.currency ? c.usage.costMicros : 0);
const startOf = (c: AgentCall) => c.startedMs ?? Date.parse(c.scheduledAt);
const brief = (v: unknown, max = 60) => {
  const s = typeof v === 'string' ? v : JSON.stringify(v) ?? '';
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

// ── Reading payloads ────────────────────────────────────────────────────────

async function open(payload: ShownPayload | undefined, keys: ReturnType<typeof usePayloadKeys>): Promise<unknown> {
  if (!payload) return undefined;
  if ('text' in payload) return payload.text || undefined;
  try {
    const o = await openPayload(payload.value, keys);
    return o.state === 'open' && o.value !== null ? o.value : undefined;
  } catch {
    return undefined;
  }
}

/** Every call's prompt and answer, opened with this tab's keys */
function useOpenedCalls(calls: AgentCall[]): Map<string, OpenedCall> | null {
  const keys = usePayloadKeys();
  const [opened, setOpened] = useState<Map<string, OpenedCall> | null>(null);
  useEffect(() => {
    let live = true;
    Promise.all(calls.map(async (c) => [c.taskId, { prompt: await open(c.prompt, keys), answer: await open(c.answer, keys) }] as const))
      .then((pairs) => live && setOpened(new Map(pairs)));
    return () => {
      live = false;
    };
  }, [calls, keys]);
  return opened;
}

/** The width the section has, to choose its layout */
function useWidth(ref: React.RefObject<HTMLElement>): number {
  const [width, setWidth] = useState(1200);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return width;
}

// ── Text ────────────────────────────────────────────────────────────────────

/** A model's text, as the Markdown models write; raw HTML is not rendered */
function Markdown({ children }: { children: string }) {
  return (
    <Box className="orcher-md" style={{ fontSize: 13, lineHeight: 1.6, color: 'var(--gray-12)', wordBreak: 'break-word' }}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ children, href }) => <a href={href} target="_blank" rel="noreferrer noopener" style={{ color: 'var(--accent-11)' }}>{children}</a>,
        }}
      >
        {children}
      </ReactMarkdown>
    </Box>
  );
}

const mono = { fontFamily: 'var(--code-font-family)', fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: 'var(--gray-12)' } as const;

function Json({ value }: { value: unknown }) {
  return <Box style={mono}>{typeof value === 'string' ? value : JSON.stringify(value, null, 2)}</Box>;
}

function Meta({ children }: { children: ReactNode }) {
  return <Flex gap="2" align="center" wrap="wrap" style={{ fontSize: 11, color: 'var(--gray-9)', fontVariantNumeric: 'tabular-nums' }}>{children}</Flex>;
}

/** Duration, tokens and cost of one call, in one quiet line */
function callFacts(call: AgentCall, more: string[] = []): string[] {
  const u = call.usage;
  return [
    isLive(call) ? (call.status === 'running' ? 'running' : 'waiting for a worker') : duration(call.durationMs),
    ...(u && tokensOf(call) > 0 ? [`${tokens.format(tokensOf(call))} tokens`] : []),
    ...(u && u.costMicros > 0 && u.currency ? [formatCost(u.costMicros, u.currency)] : []),
    ...(call.attempts > 1 ? [`${call.attempts} attempts`] : []),
    ...more,
  ];
}

function CallMeta({ call, more }: { call: AgentCall; more?: string[] }) {
  return <Text>{callFacts(call, more).join(' · ')}</Text>;
}

// ── Transcript ──────────────────────────────────────────────────────────────

function UserMessage({ message }: { message: ChatMessage }) {
  const text = message.parts.map((p) => (p.type === 'text' ? p.text : '')).join('\n\n');
  return (
    <Flex justify="end" data-find>
      <Box style={{ maxWidth: '80%', background: 'var(--gray-a3)', padding: '8px 12px', borderRadius: 12, borderBottomRightRadius: 4 }}>
        <Markdown>{text}</Markdown>
      </Box>
    </Flex>
  );
}

function SystemPrompt({ message }: { message: ChatMessage }) {
  const [open, setOpen] = useState(false);
  const text = message.parts.map((p) => (p.type === 'text' ? p.text : '')).join('\n\n');
  return (
    <Box data-find style={{ border: '1px solid var(--gray-a4)' }}>
      <Flex
        asChild
        align="center"
        gap="2"
        style={{ width: '100%', padding: '6px 10px', background: 'none', border: 0, cursor: 'pointer', fontSize: 12, color: 'var(--gray-11)', textAlign: 'left' }}
      >
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <Bot size={14} />
          <Text weight="medium">System prompt</Text>
          {!open && <Text style={{ color: 'var(--gray-9)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>{text}</Text>}
        </button>
      </Flex>
      {open && <Box style={{ padding: '0 12px 10px 34px' }}><Markdown>{text}</Markdown></Box>}
    </Box>
  );
}

/** One step of the agent's work, as a row that opens its details */
function StepRow({ step, opened, selected, onSelect }: {
  step: Step;
  opened: Map<string, OpenedCall>;
  selected: boolean;
  onSelect: (c: AgentCall) => void;
}) {
  const call = step.call;
  const tool = step.kind === 'tool';
  const failed = call?.status === 'failed' || (tool && step.isError);
  const result = tool ? (call ? opened.get(call.taskId)?.answer : step.result) : undefined;
  const live = call ? isLive(call) : false;
  return (
    <Box
      data-find
      data-call={call?.taskId}
      role={call ? 'button' : undefined}
      tabIndex={call ? 0 : undefined}
      aria-label={call ? `${tool ? 'Tool call' : 'Model call'} ${tool ? step.name : nameOf(call)}` : undefined}
      onClick={() => call && onSelect(call)}
      onKeyDown={(e) => {
        if (call && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onSelect(call);
        }
      }}
      style={{
        position: 'relative', padding: '6px 10px 6px 30px', cursor: call ? 'pointer' : undefined,
        background: selected ? 'var(--gray-a3)' : undefined,
      }}
      className="orcher-hover-row"
    >
      <Box style={{ position: 'absolute', left: 8, top: 7 }}>
        {live ? <Spinner size="1" /> : failed ? (
          <AlertTriangle size={14} style={{ color: 'var(--red-10)' }} />
        ) : tool ? (
          <Wrench size={14} style={{ color: 'var(--amber-10)' }} />
        ) : (
          <Sparkles size={14} style={{ color: 'var(--violet-10)' }} />
        )}
      </Box>
      {tool ? (
        <Flex direction="column" gap="1">
          <Flex gap="2" align="baseline" wrap="wrap">
            <Text style={{ fontSize: 12, fontFamily: 'var(--code-font-family)', color: 'var(--gray-12)' }}>
              {step.name}
              <Text style={{ color: 'var(--gray-10)' }}>({brief(step.args ?? {}, 48)})</Text>
            </Text>
            <Meta>{call && <CallMeta call={call} />}</Meta>
          </Flex>
          {call?.status === 'failed' && call.error ? (
            <Text style={{ fontSize: 12, color: 'var(--red-11)' }}>{call.error}</Text>
          ) : result !== undefined ? (
            <Text style={{ fontSize: 12, color: 'var(--gray-10)', fontFamily: 'var(--code-font-family)' }}>→ {brief(result, 90)}</Text>
          ) : null}
        </Flex>
      ) : (
        <Flex direction="column" gap="1">
          <Flex gap="2" align="baseline" wrap="wrap">
            <Text style={{ fontSize: 12, color: 'var(--gray-12)' }}>{call ? nameOf(call) : 'model'}</Text>
            <Meta>{call && <CallMeta call={call} />}</Meta>
          </Flex>
          {call?.status === 'failed' && call.error && <Text style={{ fontSize: 12, color: 'var(--red-11)' }}>{call.error}</Text>}
          {step.text && <Box style={{ color: 'var(--gray-11)' }}><Markdown>{step.text}</Markdown></Box>}
        </Flex>
      )}
    </Box>
  );
}

/** The agent's work between a message and its reply, folded into one line */
function Worked({ turn, opened, selectedId, onSelect, open, onToggle }: {
  turn: Turn;
  opened: Map<string, OpenedCall>;
  selectedId?: string;
  onSelect: (c: AgentCall) => void;
  open: boolean;
  onToggle: () => void;
}) {
  const w = workOf(turn);
  const parts = [
    w.models && `${w.models} model ${w.models === 1 ? 'call' : 'calls'}`,
    w.tools && `${w.tools} ${w.tools === 1 ? 'tool' : 'tools'}`,
    w.retries && `${w.retries} ${w.retries === 1 ? 'retry' : 'retries'}`,
  ].filter(Boolean);
  return (
    <Box style={{ borderLeft: '2px solid var(--gray-a5)', marginLeft: 10 }}>
      <Flex
        asChild
        align="center"
        gap="2"
        style={{ padding: '4px 10px', background: 'none', border: 0, cursor: 'pointer', fontSize: 12, color: 'var(--gray-10)', textAlign: 'left' }}
      >
        <button type="button" aria-expanded={open} onClick={onToggle}>
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          {w.live && <Spinner size="1" />}
          <Text>
            {w.live ? 'Working' : 'Worked'}{w.ms ? ` for ${duration(w.ms)}` : ''}{parts.length ? ` · ${parts.join(' · ')}` : ''}
          </Text>
          {w.errors > 0 && (
            <Text style={{ color: 'var(--red-11)' }}>· {w.errors} {w.errors === 1 ? 'error' : 'errors'}</Text>
          )}
        </button>
      </Flex>
      {open && (
        <Flex direction="column" role="list" aria-label="Steps">
          {turn.steps.map((s, i) => (
            <Box role="listitem" key={i}>
              <StepRow step={s} opened={opened} selected={Boolean(s.call && s.call.taskId === selectedId)} onSelect={onSelect} />
            </Box>
          ))}
        </Flex>
      )}
    </Box>
  );
}

function Reply({ reply, selected, onSelect }: { reply: NonNullable<Turn['reply']>; selected: boolean; onSelect: (c: AgentCall) => void }) {
  const text = reply.message.parts.map((p) => (p.type === 'text' ? p.text : '')).join('\n\n');
  const call = reply.call;
  return (
    <Flex gap="3" align="start" data-find data-call={call?.taskId}>
      <IconTile icon={Sparkles} color="violet" size={24} />
      <Flex direction="column" gap="1" style={{ flex: 1, minWidth: 0 }}>
        <Markdown>{text}</Markdown>
        {call && (
          <Meta>
            <Text>{nameOf(call)}</Text>
            <CallMeta call={call} more={call.usage?.finishReason ? [`stopped: ${call.usage.finishReason}`] : []} />
            <Text
              role="button"
              tabIndex={0}
              onClick={() => onSelect(call)}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onSelect(call)}
              style={{ color: selected ? 'var(--gray-12)' : 'var(--accent-11)', cursor: 'pointer', whiteSpace: 'nowrap' }}
            >
              Details
            </Text>
          </Meta>
        )}
      </Flex>
    </Flex>
  );
}

function TranscriptView({ calls, opened, selectedId, onSelect, live }: {
  calls: AgentCall[];
  opened: Map<string, OpenedCall>;
  selectedId?: string;
  onSelect: (c: AgentCall) => void;
  live: boolean;
}) {
  const transcript = useMemo(() => buildTranscript(calls, opened), [calls, opened]);
  // A turn's work is folded once it has a reply, and open while it runs; the reader's choice wins
  const [folded, setFolded] = useState<Record<number, boolean>>({});
  const isOpen = (i: number, t: Turn) => folded[i] ?? (!t.reply || workOf(t).errors > 0);
  return (
    <Flex direction="column" gap="4" style={{ padding: 16 }} aria-label="Conversation" role="feed">
      {transcript.system && <SystemPrompt message={transcript.system} />}
      {!transcript.readable && (
        <Text size="1" color="gray">
          The prompts are in no message format this view reads, so it shows the calls. Open a call for its prompt and answer.
        </Text>
      )}
      {transcript.turns.map((t, i) => (
        <Flex direction="column" gap="3" key={i}>
          {t.user.map((m, j) => <UserMessage key={j} message={m} />)}
          {t.steps.length > 0 && (
            <Worked
              turn={t}
              opened={opened}
              selectedId={selectedId}
              onSelect={onSelect}
              open={isOpen(i, t)}
              onToggle={() => setFolded({ ...folded, [i]: !isOpen(i, t) })}
            />
          )}
          {t.reply && <Reply reply={t.reply} selected={t.reply.call?.taskId === selectedId} onSelect={onSelect} />}
        </Flex>
      ))}
      {live && !transcript.turns.some((t) => workOf(t).live) && (
        <Flex gap="2" align="center" style={{ fontSize: 12, color: 'var(--gray-9)' }}>
          <Spinner size="1" /> The run is still going
        </Flex>
      )}
    </Flex>
  );
}

// ── Outline: tree and timeline ──────────────────────────────────────────────

type Scale = 'time' | 'tokens' | 'cost';

function Outline({ calls, selectedId, onSelect, now }: { calls: AgentCall[]; selectedId?: string; onSelect: (c: AgentCall) => void; now: number }) {
  const [view, setView] = useState<'tree' | 'timeline'>('tree');
  const [scale, setScale] = useState<Scale>('time');
  const start = Math.min(...calls.map(startOf));
  const end = Math.max(start + 1, ...calls.map((c) => c.endedMs ?? (isLive(c) ? now : startOf(c))));
  const maxTokens = Math.max(1, ...calls.map(tokensOf));
  const maxCost = Math.max(1, ...calls.map(costOf));
  const hasCost = calls.some((c) => costOf(c) > 0);

  return (
    <Flex direction="column" style={{ minWidth: 0 }}>
      <Flex align="center" justify="between" gap="2" style={{ padding: '8px 10px', borderBottom: '1px solid var(--gray-a4)' }}>
        <SegmentedControl.Root size="1" value={view} onValueChange={(v) => setView(v as 'tree' | 'timeline')} aria-label="Outline">
          <SegmentedControl.Item value="tree">Tree</SegmentedControl.Item>
          <SegmentedControl.Item value="timeline">Timeline</SegmentedControl.Item>
        </SegmentedControl.Root>
        {view === 'timeline' && (
          <SegmentedControl.Root size="1" value={scale} onValueChange={(v) => setScale(v as Scale)} aria-label="Scale bars by">
            <SegmentedControl.Item value="time"><Timer size={12} aria-label="Time" /></SegmentedControl.Item>
            <SegmentedControl.Item value="tokens"><Hash size={12} aria-label="Tokens" /></SegmentedControl.Item>
            {hasCost && <SegmentedControl.Item value="cost"><Coins size={12} aria-label="Cost" /></SegmentedControl.Item>}
          </SegmentedControl.Root>
        )}
      </Flex>
      <Box role="listbox" aria-label="Agent calls">
        {calls.map((call) => {
          const tool = isTool(call);
          const selected = call.taskId === selectedId;
          const failed = call.status === 'failed';
          const color = failed ? 'red' : tool ? 'amber' : 'violet';
          let left = 0;
          let width = 0;
          if (scale === 'time') {
            const s = startOf(call);
            const e = call.endedMs ?? (isLive(call) ? now : s);
            left = Math.min(98, ((s - start) / (end - start)) * 100);
            width = Math.min(100 - left, Math.max(2, ((e - s) / (end - start)) * 100));
          } else {
            const v = scale === 'tokens' ? tokensOf(call) / maxTokens : costOf(call) / maxCost;
            width = v > 0 ? Math.max(2, v * 100) : 0;
          }
          return (
            <Flex
              key={call.taskId}
              role="option"
              aria-selected={selected}
              aria-label={`${tool ? 'Tool call' : 'Model call'} ${nameOf(call)}`}
              tabIndex={0}
              direction="column"
              gap="1"
              onClick={() => onSelect(call)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelect(call);
                }
              }}
              className="orcher-hover-row"
              style={{
                padding: '6px 10px', paddingLeft: 10 + (view === 'tree' ? call.depth * 14 : 0), cursor: 'pointer',
                background: selected ? 'var(--gray-a3)' : undefined, boxShadow: selected ? 'inset 2px 0 0 var(--gray-12)' : undefined,
              }}
            >
              <Flex align="center" gap="2" style={{ minWidth: 0 }}>
                {failed ? <AlertTriangle size={12} style={{ color: 'var(--red-10)', flexShrink: 0 }} /> : tool ? (
                  <Wrench size={12} style={{ color: 'var(--amber-10)', flexShrink: 0 }} />
                ) : (
                  <Sparkles size={12} style={{ color: 'var(--violet-10)', flexShrink: 0 }} />
                )}
                <Text style={{ fontSize: 12, fontFamily: 'var(--code-font-family)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1, color: 'var(--gray-12)' }}>
                  {nameOf(call)}
                </Text>
                {isLive(call) && <Spinner size="1" />}
                <Text style={{ fontSize: 11, color: 'var(--gray-9)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                  {view === 'tree' || scale === 'time' ? duration(call.durationMs) : scale === 'tokens' ? compact.format(tokensOf(call)) : call.usage?.currency ? formatCost(costOf(call), call.usage.currency) : '—'}
                </Text>
              </Flex>
              {view === 'tree' ? (
                (tokensOf(call) > 0 || costOf(call) > 0) && (
                  <Text style={{ fontSize: 11, color: 'var(--gray-9)', paddingLeft: 20, fontVariantNumeric: 'tabular-nums' }}>
                    {compact.format(tokensOf(call))} tokens{costOf(call) > 0 && call.usage?.currency ? ` · ${formatCost(costOf(call), call.usage.currency)}` : ''}
                  </Text>
                )
              ) : (
                <Box aria-hidden style={{ position: 'relative', height: 6, background: 'var(--gray-a3)', borderRadius: 3 }}>
                  {width > 0 && (
                    <Box style={{ position: 'absolute', top: 0, bottom: 0, left: `${left}%`, width: `${width}%`, borderRadius: 3, background: `var(--${color}-9)`, opacity: isLive(call) ? 0.5 : 1 }} />
                  )}
                </Box>
              )}
            </Flex>
          );
        })}
      </Box>
      {view === 'timeline' && scale === 'time' && (
        <Flex justify="between" style={{ padding: '6px 10px', fontSize: 11, color: 'var(--gray-9)', fontVariantNumeric: 'tabular-nums' }}>
          <Text>0</Text>
          <Text>{duration(end - start)}</Text>
        </Flex>
      )}
    </Flex>
  );
}

// ── Details of one call ─────────────────────────────────────────────────────

const ROLE: Record<ChatMessage['role'], string> = { system: 'System', user: 'User', assistant: 'Assistant', tool: 'Tool result' };

function Part({ part }: { part: MessagePart }) {
  if (part.type === 'text') return <Markdown>{part.text}</Markdown>;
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
    <Box style={{ border: `1px solid var(--${part.isError ? 'red' : 'gray'}-a5)`, background: 'var(--gray-a2)', padding: '6px 8px', maxHeight: 240, overflow: 'auto' }}>
      <Json value={part.content} />
    </Box>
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

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Box>
      <Text as="div" style={{ fontSize: 11, color: 'var(--gray-9)' }}>{label}</Text>
      <Text as="div" style={{ fontSize: 13, color: 'var(--gray-12)', fontVariantNumeric: 'tabular-nums' }}>{children}</Text>
    </Box>
  );
}

function CallDetail({ call, opened, onClose }: { call: AgentCall; opened?: OpenedCall; onClose: () => void }) {
  const tool = isTool(call);
  const [view, setView] = useState<'messages' | 'raw'>('messages');
  const prompt = !tool && opened?.prompt !== undefined ? readPrompt(opened.prompt) : null;
  const answer = !tool && opened?.answer !== undefined ? readAnswer(opened.answer) : null;
  const canRead = Boolean(prompt || answer);
  const u = call.usage;
  return (
    <Flex direction="column" gap="3" style={{ padding: 14, minWidth: 0 }} role="region" aria-label="Call details">
      <Flex gap="2" align="start">
        <IconTile icon={tool ? Wrench : Sparkles} color={tool ? 'amber' : 'violet'} size={28} />
        <Box style={{ flex: 1, minWidth: 0 }}>
          <Text as="div" style={{ fontSize: 14, fontWeight: 600, fontFamily: 'var(--code-font-family)', overflow: 'hidden', textOverflow: 'ellipsis' }}>{nameOf(call)}</Text>
          <Text as="div" style={{ fontSize: 11, color: 'var(--gray-9)' }}>
            {tool ? 'Tool call' : ['Model call', call.provider].filter(Boolean).join(' · ')} · task <Code size="1" variant="ghost">{call.taskId}</Code>
          </Text>
        </Box>
        <IconButton size="1" variant="ghost" color="gray" onClick={onClose} aria-label="Close details"><X size={14} /></IconButton>
      </Flex>

      <Box style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))', gap: 10, padding: '10px 0', borderTop: '1px solid var(--gray-a4)', borderBottom: '1px solid var(--gray-a4)' }}>
        <Stat label="Status">
          {isLive(call) ? call.status : call.status === 'failed' ? <Text color="red">failed</Text> : 'completed'}
        </Stat>
        <Stat label="Duration">{isLive(call) ? '—' : duration(call.durationMs)}</Stat>
        {u && tokensOf(call) > 0 && <Stat label="Tokens in / out">{tokens.format(u.inputTokens)} / {tokens.format(u.outputTokens)}</Stat>}
        {u && u.costMicros > 0 && u.currency && <Stat label="Cost">{formatCost(u.costMicros, u.currency)}</Stat>}
        {u?.finishReason && <Stat label="Stopped">{u.finishReason}</Stat>}
        {call.attempts > 1 && <Stat label="Attempts">{call.attempts}</Stat>}
      </Box>

      {call.status === 'failed' && call.error && (
        <Box role="alert" style={{ padding: '8px 12px', background: 'var(--red-a2)', borderLeft: '3px solid var(--red-9)', fontSize: 12, color: 'var(--red-11)', wordBreak: 'break-word' }}>
          {call.error}
        </Box>
      )}

      {canRead && (
        <SegmentedControl.Root size="1" value={view} onValueChange={(v) => setView(v as 'messages' | 'raw')} aria-label="Show as" style={{ alignSelf: 'start' }}>
          <SegmentedControl.Item value="messages">Messages</SegmentedControl.Item>
          <SegmentedControl.Item value="raw">Raw</SegmentedControl.Item>
        </SegmentedControl.Root>
      )}
      {canRead && view === 'messages' ? (
        <Flex direction="column" gap="3">
          {[...(prompt ?? []), ...(answer ? [answer] : [])].map((m, i, all) => (
            <Box key={i}>
              <Text as="div" style={{ fontSize: 11, color: 'var(--gray-9)', marginBottom: 4 }}>
                {ROLE[m.role]}{answer && i === all.length - 1 ? ' · answer' : ''}
              </Text>
              <Flex direction="column" gap="2">{m.parts.map((p, j) => <Part key={j} part={p} />)}</Flex>
            </Box>
          ))}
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

// ── Find in run ─────────────────────────────────────────────────────────────

function useFind(root: React.RefObject<HTMLElement>, query: string, deps: unknown[]) {
  const [matches, setMatches] = useState<HTMLElement[]>([]);
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const q = query.trim().toLowerCase();
    const all = [...el.querySelectorAll<HTMLElement>('[data-find]')];
    for (const n of all) n.removeAttribute('data-found');
    const hits = q ? all.filter((n) => n.textContent?.toLowerCase().includes(q)) : [];
    for (const n of hits) n.setAttribute('data-found', '');
    setMatches(hits);
    setIndex(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, ...deps]);
  useEffect(() => {
    const el = matches[index];
    for (const m of matches) m.removeAttribute('data-found-current');
    if (el) {
      el.setAttribute('data-found-current', '');
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [matches, index]);
  return {
    count: matches.length,
    index,
    next: () => matches.length && setIndex((index + 1) % matches.length),
    prev: () => matches.length && setIndex((index - 1 + matches.length) % matches.length),
  };
}

// ── The section ─────────────────────────────────────────────────────────────

/** Whether a run made any model or tool call the agent view can show */
export function hasAgentCalls(entries: JournalEntry[]): boolean {
  return entries.some((e) => e.eventType.includes('TaskScheduled') && (e.payload as Record<string, unknown> | null)?.llm);
}

function Summary({ icon: Icon, children, label }: { icon: LucideIcon; children: ReactNode; label: string }) {
  return (
    <Tooltip content={label}>
      <Flex role="listitem" aria-label={label} align="center" gap="1" style={{ fontSize: 12, color: 'var(--gray-11)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
        <Icon size={13} style={{ color: 'var(--gray-9)' }} />
        {children}
      </Flex>
    </Tooltip>
  );
}

/** A run's model and tool calls: the conversation, an outline of the calls, and one call's details */
export function AgentSection({ entries, live = false }: { entries: JournalEntry[]; live?: boolean }) {
  const calls = useMemo(() => agentCalls(entries), [entries]);
  const totals = useMemo(() => agentTotals(calls), [calls]);
  const opened = useOpenedCalls(calls);
  const root = useRef<HTMLDivElement>(null);
  const width = useWidth(root);
  const wide = width >= 860;
  const [railOpen, setRailOpen] = useState<boolean | null>(null);
  const showRail = railOpen ?? wide;
  const [selectedId, setSelectedId] = useState<string | undefined>();
  const selected = calls.find((c) => c.taskId === selectedId);
  const [query, setQuery] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const find = useFind(root, query, [opened, calls.length]);

  // Ctrl/Cmd+F finds in the run while it is on screen
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && root.current?.offsetParent) {
        e.preventDefault();
        search.current?.focus();
        search.current?.select();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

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
  const cost = totals.cost.map((c) => formatCost(c.micros, c.currency)).join(' + ');
  const select = (c: AgentCall) => setSelectedId(c.taskId === selectedId ? undefined : c.taskId);
  const detail = selected && <CallDetail key={selected.taskId} call={selected} opened={opened?.get(selected.taskId)} onClose={() => setSelectedId(undefined)} />;

  return (
    <Flex ref={root} direction="column" style={{ border: '1px solid var(--gray-a4)', minWidth: 0 }} className="orcher-agent">
      <Flex align="center" gap="3" wrap="wrap" style={{ padding: '6px 10px', borderBottom: '1px solid var(--gray-a4)' }}>
        <Tooltip content={showRail ? 'Hide calls' : 'Show calls'}>
          <IconButton size="1" variant="ghost" color="gray" onClick={() => setRailOpen(!showRail)} aria-label={showRail ? 'Hide calls' : 'Show calls'} aria-pressed={showRail}>
            {showRail ? <PanelLeftClose size={15} /> : <PanelLeftOpen size={15} />}
          </IconButton>
        </Tooltip>
        <Flex role="list" aria-label="Agent totals" gap="3" align="center" wrap="wrap" style={{ flex: 1 }}>
          {running && (
            <Badge color="green" variant="soft" radius="full"><Box style={{ width: 6, height: 6, borderRadius: 3, background: 'var(--green-9)' }} /> Live</Badge>
          )}
          <Summary icon={Sparkles} label={`${totals.modelCalls} model calls and ${totals.toolCalls} tool calls`}>
            {totals.modelCalls} model · {totals.toolCalls} tool
          </Summary>
          <Summary icon={Hash} label={`${tokens.format(totals.inputTokens)} tokens in, ${tokens.format(totals.outputTokens)} out`}>
            {tokens.format(totals.inputTokens + totals.outputTokens)} tokens
          </Summary>
          {cost && <Summary icon={Coins} label="Cost, as the workers reported it">{cost}</Summary>}
          <Summary icon={Timer} label={`${duration(totals.modelMs)} in models, ${duration(totals.toolMs)} in tools`}>{duration(end - start)}</Summary>
        </Flex>
        <Flex align="center" gap="1">
          <TextField.Root
            ref={search}
            size="1"
            placeholder="Find in run"
            aria-label="Find in run"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.shiftKey ? find.prev : find.next)();
              if (e.key === 'Escape') setQuery('');
            }}
            style={{ width: wide ? 160 : 120 }}
          >
            <TextField.Slot><Search size={12} /></TextField.Slot>
            {query && (
              <TextField.Slot>
                <Text style={{ fontSize: 11, color: 'var(--gray-9)', fontVariantNumeric: 'tabular-nums' }}>
                  {find.count ? `${find.index + 1}/${find.count}` : '0'}
                </Text>
              </TextField.Slot>
            )}
          </TextField.Root>
          {query && (
            <>
              <IconButton size="1" variant="ghost" color="gray" onClick={find.prev} aria-label="Previous match"><ChevronUp size={14} /></IconButton>
              <IconButton size="1" variant="ghost" color="gray" onClick={find.next} aria-label="Next match"><ChevronDown size={14} /></IconButton>
            </>
          )}
        </Flex>
      </Flex>

      <Box
        style={{
          display: 'grid',
          gridTemplateColumns: [showRail ? 'minmax(200px, 260px)' : '', 'minmax(0, 1fr)', selected && wide ? 'minmax(300px, 400px)' : ''].filter(Boolean).join(' '),
          minHeight: 320,
          position: 'relative',
        }}
      >
        {showRail && (
          <Box style={{ borderRight: '1px solid var(--gray-a4)', minWidth: 0 }}>
            <Outline calls={calls} selectedId={selectedId} onSelect={select} now={now} />
          </Box>
        )}
        <Box style={{ minWidth: 0 }}>
          {opened ? (
            <TranscriptView calls={calls} opened={opened} selectedId={selectedId} onSelect={select} live={live} />
          ) : (
            <Flex p="4"><Spinner /></Flex>
          )}
        </Box>
        {selected && wide && <Box style={{ borderLeft: '1px solid var(--gray-a4)', minWidth: 0 }}>{detail}</Box>}
        {selected && !wide && (
          <Box style={{ position: 'absolute', inset: 0, background: 'var(--color-panel-solid)', overflow: 'auto', zIndex: 1 }}>{detail}</Box>
        )}
      </Box>
    </Flex>
  );
}
