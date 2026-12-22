'use client';

import { useMemo, useState } from 'react';
import { Badge, Box, Code, Flex, Spinner, Text } from '@radix-ui/themes';
import { ChevronDownIcon, ChevronRightIcon } from '@radix-ui/react-icons';
import { Coins, Sparkles, Timer, Type, Wrench } from 'lucide-react';
import type { JournalEntry } from '../../../hooks/use-orcher-api';
import { IconTile } from '../../../components/icon-tile';
import { PayloadValue, hasPayload, type ShownPayload } from '../../../components/payload-value';
import { agentCalls, agentTotals, formatCost, type AgentCall } from './agent-calls';

const tokens = new Intl.NumberFormat();

function duration(ms: number): string {
  if (!ms) return '—';
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;
}

/** One headline number of the summary */
function Stat({ icon, color, label, value, detail }: {
  icon: typeof Sparkles;
  color: string;
  label: string;
  value: string;
  detail?: string;
}) {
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

function Block({ label, payload, empty }: { label: string; payload?: ShownPayload; empty: string }) {
  return (
    <Box>
      <Text as="div" style={{ fontSize: 11, color: 'var(--gray-9)', marginBottom: 4 }}>{label}</Text>
      <Box
        style={{
          fontFamily: 'var(--code-font-family)',
          fontSize: 12,
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
          background: 'var(--gray-a2)',
          border: '1px solid var(--gray-a4)',
          padding: '8px 10px',
          maxHeight: 320,
          overflow: 'auto',
          color: hasPayload(payload) ? 'var(--gray-12)' : 'var(--gray-9)',
        }}
      >
        {hasPayload(payload) ? <PayloadValue payload={payload} /> : empty}
      </Box>
    </Box>
  );
}

function CallRow({ call, open, onToggle }: { call: AgentCall; open: boolean; onToggle: () => void }) {
  const tool = call.kind === 'tool_call';
  const name = tool ? call.toolName || call.taskType : call.model || call.taskType;
  const usage = call.usage;
  return (
    <Box style={{ marginLeft: call.depth * 24, borderTop: '1px solid var(--gray-a3)' }}>
      <Flex
        role="button"
        tabIndex={0}
        aria-expanded={open}
        aria-label={`${tool ? 'Tool call' : 'Model call'} ${name}`}
        gap="3"
        align="center"
        onClick={onToggle}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onToggle();
          }
        }}
        style={{ padding: '8px 12px', cursor: 'pointer' }}
      >
        <Box style={{ color: 'var(--gray-9)', display: 'flex' }}>
          {open ? <ChevronDownIcon /> : <ChevronRightIcon />}
        </Box>
        <IconTile icon={tool ? Wrench : Sparkles} color={tool ? 'amber' : 'violet'} size={24} />
        <Box style={{ flex: 1, minWidth: 0 }}>
          <Flex gap="2" align="center" wrap="wrap">
            <Text style={{ fontSize: 12, fontWeight: 500, color: 'var(--gray-12)', fontFamily: 'var(--code-font-family)' }}>
              {name}
            </Text>
            {!tool && call.provider && <Text style={{ fontSize: 11, color: 'var(--gray-9)' }}>{call.provider}</Text>}
            {usage?.finishReason && (
              <Badge size="1" variant="soft" color="gray" style={{ fontSize: 10 }}>{usage.finishReason}</Badge>
            )}
            {call.status === 'failed' && <Badge size="1" variant="soft" color="red">failed</Badge>}
            {call.attempts > 1 && (
              <Text style={{ fontSize: 11, color: 'var(--gray-9)' }}>{call.attempts} attempts</Text>
            )}
          </Flex>
        </Box>
        <Flex gap="4" align="center" style={{ fontSize: 12, color: 'var(--gray-11)', flexShrink: 0 }} className="orcher-wide-only">
          {usage && (usage.inputTokens > 0 || usage.outputTokens > 0) && (
            <Text style={{ fontVariantNumeric: 'tabular-nums' }}>
              {tokens.format(usage.inputTokens)} in · {tokens.format(usage.outputTokens)} out
            </Text>
          )}
          {usage && usage.costMicros > 0 && usage.currency && (
            <Text style={{ fontVariantNumeric: 'tabular-nums' }}>{formatCost(usage.costMicros, usage.currency)}</Text>
          )}
        </Flex>
        <Box style={{ width: 64, textAlign: 'right', fontSize: 12, color: 'var(--gray-11)', flexShrink: 0 }}>
          {call.status === 'running' || call.status === 'scheduled' ? (
            <Flex justify="end" gap="1" align="center">
              <Spinner size="1" />
              <Text style={{ fontSize: 11, color: 'var(--gray-9)' }}>{call.status === 'running' ? 'running' : 'waiting'}</Text>
            </Flex>
          ) : (
            <Text style={{ fontVariantNumeric: 'tabular-nums' }}>{duration(call.durationMs)}</Text>
          )}
        </Box>
      </Flex>
      {open && (
        <Flex direction="column" gap="3" style={{ padding: '4px 12px 12px 52px' }}>
          <Block
            label={tool ? 'Arguments' : 'Prompt'}
            payload={call.prompt}
            empty="Not recorded: this run was journaled by an engine that kept only the input's size."
          />
          {call.status === 'failed' && call.error ? (
            <Box>
              <Text as="div" style={{ fontSize: 11, color: 'var(--red-9)', marginBottom: 4 }}>Error</Text>
              <Text style={{ fontSize: 12, color: 'var(--red-11)' }}>{call.error}</Text>
            </Box>
          ) : (
            <Block
              label={tool ? 'Result' : 'Answer'}
              payload={call.answer}
              empty={call.status === 'completed' ? 'No result was journaled.' : 'Not answered yet.'}
            />
          )}
          <Text style={{ fontSize: 11, color: 'var(--gray-9)' }}>
            Task <Code size="1" variant="ghost">{call.taskId}</Code> · {call.taskType}
          </Text>
        </Flex>
      )}
    </Box>
  );
}

/** Whether a run made any model or tool call the agent view can show */
export function hasAgentCalls(entries: JournalEntry[]): boolean {
  return entries.some((e) => e.eventType.includes('TaskScheduled') && (e.payload as Record<string, unknown>)?.llm);
}

/** A run's model and tool calls as a conversation, with what each used */
export function AgentSection({ entries }: { entries: JournalEntry[] }) {
  const calls = useMemo(() => agentCalls(entries), [entries]);
  const totals = useMemo(() => agentTotals(calls), [calls]);
  const [open, setOpen] = useState<Set<string>>(new Set());

  if (calls.length === 0) {
    return <Text size="2" color="gray">This run made no model or tool calls.</Text>;
  }
  const toggle = (id: string) =>
    setOpen((was) => {
      const next = new Set(was);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const cost = totals.cost.map((c) => formatCost(c.micros, c.currency)).join(' + ');

  return (
    <Flex direction="column" gap="3">
      <Box
        role="list"
        aria-label="Agent totals"
        style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(180px, 100%), 1fr))', gap: 8 }}
      >
        <Box role="listitem">
          <Stat
            icon={Sparkles}
            color="violet"
            label="Calls"
            value={`${totals.modelCalls + totals.toolCalls}`}
            detail={`${totals.modelCalls} model · ${totals.toolCalls} tool`}
          />
        </Box>
        <Box role="listitem">
          <Stat
            icon={Type}
            color="blue"
            label="Tokens"
            value={tokens.format(totals.inputTokens + totals.outputTokens)}
            detail={`${tokens.format(totals.inputTokens)} in · ${tokens.format(totals.outputTokens)} out`}
          />
        </Box>
        <Box role="listitem">
          <Stat icon={Coins} color="green" label="Cost" value={cost || '—'} detail={cost ? 'as the workers reported it' : 'not reported'} />
        </Box>
        <Box role="listitem">
          <Stat
            icon={Timer}
            color="amber"
            label="Time"
            value={duration(totals.modelMs + totals.toolMs)}
            detail={`${duration(totals.modelMs)} model · ${duration(totals.toolMs)} tools`}
          />
        </Box>
      </Box>

      <Box role="list" aria-label="Agent calls" style={{ border: '1px solid var(--gray-a4)', borderTop: 'none' }}>
        {calls.map((call) => (
          <Box role="listitem" key={call.taskId}>
            <CallRow call={call} open={open.has(call.taskId)} onToggle={() => toggle(call.taskId)} />
          </Box>
        ))}
      </Box>
    </Flex>
  );
}
