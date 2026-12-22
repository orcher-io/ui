'use client';

import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Badge, Box, Flex, Spinner, Table, Text } from '@radix-ui/themes';
import { ChevronDownIcon, ChevronRightIcon } from '@radix-ui/react-icons';
import { Sparkles, Wrench } from 'lucide-react';
import type { JournalEntry } from '../../../hooks/use-orcher-api';
import { IconTile } from '../../../components/icon-tile';
import { PayloadValue, hasPayload, type ShownPayload } from '../../../components/payload-value';
import { usePayloadKeys } from '../../../hooks/use-payload-keys';
import { openPayload } from '../../../lib/payload-seal';
import { agentCalls, agentTotals, formatCost, type AgentCall } from './agent-calls';
import { readAnswer, readPrompt, type ChatMessage, type MessagePart } from './agent-messages';

/**
 * A run's model and tool calls as a list of steps, in the order they were
 * made, like the Tasks tab: one row per step with its time, tokens and cost,
 * opening to what went in and what came out.
 */

const tokens = new Intl.NumberFormat();

function duration(ms: number): string {
  if (!ms || ms < 0) return '—';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;
}

const isTool = (c: AgentCall) => c.kind === 'tool_call';
const isLive = (c: AgentCall) => c.status === 'running' || c.status === 'scheduled';
const tokensOf = (c: AgentCall) => (c.usage ? c.usage.inputTokens + c.usage.outputTokens : 0);
const brief = (v: unknown, max = 60) => {
  const s = typeof v === 'string' ? v : (JSON.stringify(v) ?? '');
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

const STATUS_COLORS: Record<AgentCall['status'], 'green' | 'red' | 'blue' | 'gray'> = {
  completed: 'green',
  failed: 'red',
  running: 'blue',
  scheduled: 'gray',
};

/** Whether a run made any model or tool call the agent view can show */
export function hasAgentCalls(entries: JournalEntry[]): boolean {
  return entries.some((e) => e.eventType.includes('TaskScheduled') && (e.payload as Record<string, unknown> | null)?.llm);
}

// ── Reading prompts and answers ─────────────────────────────────────────────

interface Opened {
  prompt?: unknown;
  answer?: unknown;
}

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
function useOpened(calls: AgentCall[]): Map<string, Opened> {
  const keys = usePayloadKeys();
  const [opened, setOpened] = useState<Map<string, Opened>>(new Map());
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

/** A message as plain text: its words, and each tool call as name(args) */
function plain(parts: MessagePart[]): string {
  return parts
    .map((p) => {
      if (p.type === 'text') return p.text;
      if (p.type === 'tool_call') return `→ ${p.name}(${brief(p.args ?? {}, 200)})`;
      return typeof p.content === 'string' ? p.content : JSON.stringify(p.content, null, 2);
    })
    .join('\n');
}

const ROLE: Record<ChatMessage['role'], string> = { system: 'System', user: 'User', assistant: 'Assistant', tool: 'Tool result' };

/** A prompt as "Role: text" lines, or null when it is in no shape this reads */
function promptText(value: unknown): string | null {
  const messages = value === undefined ? null : readPrompt(value);
  return messages ? messages.map((m) => `${ROLE[m.role]}: ${plain(m.parts)}`).join('\n\n') : null;
}

/** An answer as its text and tool calls, or null when it is in no shape this reads */
function answerText(value: unknown): string | null {
  const message = value === undefined ? null : readAnswer(value);
  return message ? plain(message.parts) : null;
}

/** Whether a model call's answer asked for tools; such a call is a step, not the answer */
function askedTools(value: unknown): boolean {
  const message = value === undefined ? null : readAnswer(value);
  return Boolean(message?.parts.some((p) => p.type === 'tool_call'));
}

// ── The list ────────────────────────────────────────────────────────────────

const box = {
  fontFamily: 'var(--code-font-family)', fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-word',
  background: 'var(--gray-a2)', border: '1px solid var(--gray-a4)', padding: '8px 10px', maxHeight: 320, overflow: 'auto',
} as const;

function Block({ label, text, payload, empty }: { label: string; text: string | null; payload?: ShownPayload; empty: string }) {
  return (
    <Box style={{ minWidth: 0 }}>
      <Text as="div" style={{ fontSize: 11, color: 'var(--gray-9)', marginBottom: 4 }}>{label}</Text>
      <Box style={{ ...box, color: text || hasPayload(payload) ? 'var(--gray-12)' : 'var(--gray-9)' }}>
        {text ?? (hasPayload(payload) ? <PayloadValue payload={payload} /> : empty)}
      </Box>
    </Box>
  );
}

const NO_PROMPT = "Not recorded: this run was journaled by an engine that kept only the input's size.";

function Num({ children }: { children: ReactNode }) {
  return <Text color="gray" style={{ fontSize: 'inherit', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{children}</Text>;
}

export function AgentSection({ entries }: { entries: JournalEntry[]; live?: boolean }) {
  const calls = useMemo(() => agentCalls(entries), [entries]);
  const totals = useMemo(() => agentTotals(calls), [calls]);
  const opened = useOpened(calls);

  // The answer is the last model call that finished without asking for tools
  const answerId = useMemo(() => {
    for (let i = calls.length - 1; i >= 0; i--) {
      const c = calls[i];
      if (!isTool(c) && c.status === 'completed' && !askedTools(opened.get(c.taskId)?.answer)) return c.taskId;
      if (!isTool(c)) return undefined;
    }
    return undefined;
  }, [calls, opened]);

  // The answer opens on its own until the reader opens or closes a row
  const [expanded, setExpanded] = useState<string | null | undefined>(undefined);
  const openId = expanded === undefined ? answerId : expanded;

  if (calls.length === 0) {
    return <Text size="2" color="gray">This run made no model or tool calls.</Text>;
  }

  const failed = calls.filter((c) => c.status === 'failed').length;
  const running = calls.filter(isLive).length;
  const start = Math.min(...calls.map((c) => c.startedMs ?? Date.parse(c.scheduledAt)));
  const end = Math.max(...calls.map((c) => c.endedMs ?? c.startedMs ?? Date.parse(c.scheduledAt)));
  const cost = totals.cost.map((c) => formatCost(c.micros, c.currency)).join(' + ');

  return (
    <Flex direction="column" gap="2">
      <Flex gap="3" align="center" wrap="wrap">
        <Text weight="medium">Steps ({calls.length})</Text>
        {failed > 0 && <Badge color="red" size="1" variant="soft">{failed} failed</Badge>}
        {running > 0 && <Badge color="blue" size="1" variant="soft">{running} running</Badge>}
        <Flex role="list" aria-label="Agent totals" gap="3" ml="auto" style={{ fontSize: 12, color: 'var(--gray-11)', fontVariantNumeric: 'tabular-nums' }}>
          <Text role="listitem">{tokens.format(totals.inputTokens + totals.outputTokens)} tokens</Text>
          {cost && <Text role="listitem">{cost}</Text>}
          <Text role="listitem">{duration(end - start)}</Text>
        </Flex>
      </Flex>

      <Table.Root variant="surface" size="1" className="orcher-compact-table" aria-label="Agent steps">
        <Table.Header>
          <Table.Row>
            <Table.ColumnHeaderCell style={{ width: 30 }} />
            <Table.ColumnHeaderCell>Step</Table.ColumnHeaderCell>
            <Table.ColumnHeaderCell>Status</Table.ColumnHeaderCell>
            <Table.ColumnHeaderCell justify="end">Time</Table.ColumnHeaderCell>
            <Table.ColumnHeaderCell justify="end">Tokens</Table.ColumnHeaderCell>
            <Table.ColumnHeaderCell justify="end">Cost</Table.ColumnHeaderCell>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {calls.map((call) => {
            const tool = isTool(call);
            const isAnswer = call.taskId === answerId;
            const isOpen = call.taskId === openId;
            const o = opened.get(call.taskId);
            const name = tool ? call.toolName || call.taskType : isAnswer ? 'Answer' : 'Model call';
            const sub = tool
              ? o?.prompt !== undefined ? brief(o.prompt, 70) : 'tool'
              : [call.model || call.taskType, call.provider].filter(Boolean).join(' · ');
            const toggle = () => setExpanded(isOpen ? null : call.taskId);
            return (
              <Fragment key={call.taskId}>
                <Table.Row
                  style={{ cursor: 'pointer', background: isAnswer ? 'var(--violet-a2)' : undefined }}
                  onClick={toggle}
                  tabIndex={0}
                  aria-expanded={isOpen}
                  aria-label={`${tool ? 'Tool call' : isAnswer ? 'Answer' : 'Model call'} ${tool ? name : call.model ?? ''}`.trim()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      toggle();
                    }
                  }}
                >
                  <Table.Cell>
                    {isOpen ? <ChevronDownIcon width={14} height={14} /> : <ChevronRightIcon width={14} height={14} />}
                  </Table.Cell>
                  <Table.Cell>
                    <Flex gap="2" align="start" style={{ paddingLeft: call.depth * 16 }}>
                      <IconTile icon={tool ? Wrench : Sparkles} color={tool ? 'amber' : 'violet'} size={18} />
                      <Box style={{ minWidth: 0 }}>
                        <Text as="div" weight="medium" style={tool ? { fontFamily: 'var(--code-font-family)' } : undefined}>
                          {name}
                          {call.attempts > 1 && <Text weight="regular" style={{ color: 'var(--amber-11)' }}> · {call.attempts} attempts</Text>}
                        </Text>
                        <Text as="div" style={{ fontSize: 11, color: 'var(--gray-9)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 420 }}>
                          {sub}
                        </Text>
                      </Box>
                    </Flex>
                  </Table.Cell>
                  <Table.Cell>
                    <Badge color={STATUS_COLORS[call.status]} size="1" variant="soft">
                      {call.status === 'running' && <Spinner size="1" />}
                      {call.status}
                    </Badge>
                  </Table.Cell>
                  <Table.Cell justify="end"><Num>{isLive(call) ? '—' : duration(call.durationMs)}</Num></Table.Cell>
                  <Table.Cell justify="end"><Num>{tokensOf(call) > 0 ? tokens.format(tokensOf(call)) : '—'}</Num></Table.Cell>
                  <Table.Cell justify="end">
                    <Num>{call.usage && call.usage.costMicros > 0 && call.usage.currency ? formatCost(call.usage.costMicros, call.usage.currency) : '—'}</Num>
                  </Table.Cell>
                </Table.Row>

                {isOpen && (
                  <Table.Row>
                    <Table.Cell colSpan={6} style={{ background: 'var(--gray-a2)' }}>
                      <Flex direction="column" gap="2" style={{ padding: '4px 0 6px 30px' }}>
                        {call.status === 'failed' && call.error && (
                          <Text role="alert" style={{ fontSize: 12, color: 'var(--red-11)' }}>{call.error}</Text>
                        )}
                        {call.status !== 'failed' && call.attempts > 1 && (
                          <Text style={{ fontSize: 12, color: 'var(--amber-11)' }}>
                            Took {call.attempts} attempts; the earlier {call.attempts === 2 ? 'one' : 'ones'} failed.
                          </Text>
                        )}
                        <Box style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(280px, 100%), 1fr))', gap: 12 }}>
                          <Block
                            label={tool ? 'Arguments' : 'Prompt'}
                            text={tool ? null : promptText(o?.prompt)}
                            payload={call.prompt}
                            empty={NO_PROMPT}
                          />
                          <Block
                            label={tool ? 'Result' : 'Answer'}
                            text={tool ? null : answerText(o?.answer)}
                            payload={call.answer}
                            empty={call.status === 'completed' ? 'No result was journaled.' : isLive(call) ? 'Not answered yet.' : '—'}
                          />
                        </Box>
                        {!tool && call.usage && tokensOf(call) > 0 && (
                          <Text style={{ fontSize: 11, color: 'var(--gray-9)' }}>
                            {tokens.format(call.usage.inputTokens)} tokens in · {tokens.format(call.usage.outputTokens)} out
                            {call.usage.finishReason ? ` · stopped: ${call.usage.finishReason}` : ''}
                          </Text>
                        )}
                      </Flex>
                    </Table.Cell>
                  </Table.Row>
                )}
              </Fragment>
            );
          })}
        </Table.Body>
      </Table.Root>
    </Flex>
  );
}
