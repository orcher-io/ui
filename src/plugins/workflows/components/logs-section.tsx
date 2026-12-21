'use client';

import { useEffect, useRef } from 'react';
import { Box, Text, Flex, Badge, Spinner } from '@radix-ui/themes';
import type { LogEntry } from '../../../hooks/use-orcher-api';

const LEVEL_COLORS: Record<string, 'green' | 'red' | 'orange' | 'blue' | 'gray'> = {
  error: 'red',
  warn: 'orange',
  warning: 'orange',
  info: 'blue',
  debug: 'gray',
};

interface LogsSectionProps {
  logs: LogEntry[];
  loading: boolean;
  /** Lines arrive as the run writes them */
  live?: boolean;
}

/** How near the bottom, in pixels, still counts as reading the newest lines */
const AT_END = 24;

export function LogsSection({ logs, loading, live = false }: LogsSectionProps) {
  const scroller = useRef<HTMLDivElement>(null);
  // Follows new lines while the reader is at the end, and leaves them be
  // when they have scrolled up to read something
  const atEnd = useRef(true);
  useEffect(() => {
    const el = scroller.current;
    if (el && atEnd.current) el.scrollTop = el.scrollHeight;
  }, [logs]);

  const liveNote = live && (
    <Flex align="center" gap="2" px="3" py="1" style={{ borderBottom: '1px solid var(--gray-a3)', flexShrink: 0 }}>
      <Box
        aria-hidden
        className="orcher-live-dot"
        style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--green-9)' }}
      />
      <Text size="1" color="gray">Live: new lines appear as the run writes them</Text>
    </Flex>
  );

  if (loading) {
    return (
      <Flex align="center" gap="2" p="4">
        <Spinner size="1" />
        <Text size="2" color="gray">Loading logs...</Text>
      </Flex>
    );
  }

  if (logs.length === 0) {
    return (
      <Flex direction="column">
        {liveNote}
        <Flex justify="center" p="6">
          <Text size="2" color="gray">{live ? 'No logs yet' : 'No logs available'}</Text>
        </Flex>
      </Flex>
    );
  }

  return (
    <Flex direction="column" style={{ flex: 1, minHeight: 0 }}>
    {liveNote}
    <Box
      ref={scroller}
      role="log"
      aria-label="Run log"
      aria-live={live ? 'polite' : undefined}
      onScroll={(e) => {
        const el = e.currentTarget;
        atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight <= AT_END;
      }}
      style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}
    >
      <Box
        style={{
          fontFamily: 'monospace',
          fontSize: 12,
          lineHeight: 1.6,
          padding: 12,
        }}
      >
        {/* An entry has no id of its own: the engine's list is its order */}
        {logs.map((log, i) => (
          <Flex
            key={i}
            gap="2"
            align="baseline"
            style={{
              borderBottom: '1px solid var(--gray-3)',
              padding: '2px 0',
            }}
          >
            <Text
              size="1"
              color="gray"
              style={{ minWidth: 75, flexShrink: 0, fontFamily: 'monospace' }}
            >
              {log.timestamp
                ? new Date(log.timestamp).toLocaleTimeString()
                : '—'}
            </Text>
            <Badge
              color={LEVEL_COLORS[log.level?.toLowerCase()] ?? 'gray'}
              size="1"
              variant="soft"
              style={{ minWidth: 40, textAlign: 'center', flexShrink: 0 }}
            >
              {log.level?.toUpperCase() ?? 'LOG'}
            </Badge>
            {log.step && (
              <Text
                size="1"
                color="gray"
                style={{ minWidth: 80, flexShrink: 0 }}
              >
                [{log.step}]
              </Text>
            )}
            <Text size="1" style={{ wordBreak: 'break-word' }}>
              {log.message}
            </Text>
          </Flex>
        ))}
      </Box>
    </Box>
    </Flex>
  );
}
