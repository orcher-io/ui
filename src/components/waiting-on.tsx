'use client';

import { useEffect, useState } from 'react';
import { Box, Flex, Text } from '@radix-ui/themes';
import type { PendingTask, PendingTimer } from '@/hooks/use-orcher-api';

/** "1h 58m", "3m 4s", "12s": how long, to the two largest units */
export function span(ms: number): string {
  const secs = Math.max(0, Math.round(ms / 1000));
  const d = Math.floor(secs / 86400);
  const h = Math.floor((secs % 86400) / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (d > 0) return h > 0 ? `${d}d ${h}h` : `${d}d`;
  if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
  if (m > 0) return s > 0 ? `${m}m ${s}s` : `${m}m`;
  return `${s}s`;
}

const TIMER_KINDS: Record<string, string> = {
  fire_timer: 'Timer',
  retry_step: 'Retry of a step',
  timeout_step: 'Step timeout',
  timeout_task: 'Task timeout',
  schedule_to_start_timeout: 'Start timeout',
};

/** One timer, in words: "Timer timer-0 fires in 1h 58m" or "… was due 5m ago" */
export function timerLine(timer: PendingTimer, now: number): string {
  const what = `${TIMER_KINDS[timer.kind] ?? timer.kind}${timer.name ? ` ${timer.name}` : ''}`;
  const left = Date.parse(timer.firesAt) - now;
  return left >= 0 ? `${what} fires in ${span(left)}` : `${what} was due ${span(-left)} ago`;
}

/** One task, in words: who has it, or which queue it waits on, and for how long */
export function taskLine(task: PendingTask, now: number): string {
  const what = `Task ${task.taskType}${task.attempt > 1 ? `, attempt ${task.attempt}` : ''}`;
  if (task.status === 'started') {
    const since = task.startedAt ? ` for ${span(now - Date.parse(task.startedAt))}` : '';
    return `${what}: running on ${task.serviceIdentity || 'a worker'}${since}`;
  }
  const since = task.scheduledAt ? ` for ${span(now - Date.parse(task.scheduledAt))}` : '';
  return `${what}: waiting for a worker on queue ${task.taskQueue}${since}`;
}

interface WaitingOnProps {
  timers: PendingTimer[];
  tasks: PendingTask[];
  /** Whether a worker has taken the run yet */
  started: boolean;
  taskQueue: string;
}

/**
 * What a running run is held up by, under its header: the timers it waits
 * for and the tasks it waits on. With neither, what it is left waiting for.
 */
export function WaitingOn({ timers, tasks, started, taskQueue }: WaitingOnProps) {
  // Countdowns move on their own
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const lines = [...timers.map((t) => timerLine(t, now)), ...tasks.map((t) => taskLine(t, now))];
  if (lines.length === 0) {
    lines.push(
      started
        ? 'Nothing is scheduled: the run waits for a worker to take its next step, or for an event sent to it.'
        : `Not started yet: no worker has taken it from queue ${taskQueue || 'default'}.`,
    );
  }

  return (
    <Box
      role="status"
      aria-label="What this run waits on"
      style={{
        width: '100%',
        padding: '8px 12px',
        background: 'var(--blue-a2)',
        borderLeft: '3px solid var(--blue-9)',
      }}
    >
      <Text style={{ fontSize: 11, color: 'var(--blue-11)', fontWeight: 500, display: 'block', marginBottom: 2 }}>
        Waiting on
      </Text>
      <Flex direction="column" gap="1">
        {lines.map((line, i) => (
          <Text key={i} style={{ fontSize: 12, color: 'var(--gray-12)', lineHeight: 1.4 }}>
            {line}
          </Text>
        ))}
      </Flex>
    </Box>
  );
}
