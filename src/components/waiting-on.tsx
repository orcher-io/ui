'use client';

import { useEffect, useState } from 'react';
import { Box, Flex, Text } from '@radix-ui/themes';
import type { PendingTask, PendingTimer, TaskQueueInfo } from '@/hooks/use-orcher-api';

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

/** How many distinct worker processes poll `queue` for `kind` work */
function pollers(queue: TaskQueueInfo, kind: 'workflow' | 'task'): number {
  return new Set(queue.pollers.filter((p) => p.kind === kind).map((p) => p.workerInstanceId)).size;
}

const workers = (n: number) => (n === 1 ? '1 worker polls' : `${n} workers poll`);

/** A count the engine may have stopped at its limit: "10,000+" */
function count(part: { waiting: number; capped: boolean }): string {
  return `${part.waiting.toLocaleString()}${part.capped ? '+' : ''}`;
}

/** Why a run no worker has taken yet still waits, from its queue */
export function notStartedLine(taskQueue: string, queue: TaskQueueInfo | null | undefined, now: number): string {
  const head = `Not started yet: no worker has taken it from queue ${taskQueue || 'default'}`;
  if (!queue) return `${head}.`;
  const polling = pollers(queue, 'workflow');
  if (polling === 0) return `${head}, and no worker has polled that queue in the last minute.`;
  const backlog = queue.backlog.workflowActivations;
  const oldest = backlog.oldestSubmittedAt
    ? `, the oldest submitted ${span(now - Date.parse(backlog.oldestSubmittedAt))} ago`
    : '';
  return `${head}. ${workers(polling)} it; ${count(backlog)} run${backlog.waiting === 1 && !backlog.capped ? '' : 's'} wait there${oldest}.`;
}

/** One task, in words: who has it, or which queue it waits on, and for how long */
export function taskLine(task: PendingTask, now: number, queue?: TaskQueueInfo | null): string {
  const what = `Task ${task.taskType}${task.attempt > 1 ? `, attempt ${task.attempt}` : ''}`;
  if (task.status === 'started') {
    const since = task.startedAt ? ` for ${span(now - Date.parse(task.startedAt))}` : '';
    return `${what}: running on ${task.serviceIdentity || 'a worker'}${since}`;
  }
  const since = task.scheduledAt ? ` for ${span(now - Date.parse(task.scheduledAt))}` : '';
  const line = `${what}: waiting for a worker on queue ${task.taskQueue}${since}`;
  if (!queue || queue.taskQueue !== task.taskQueue) return line;
  const polling = pollers(queue, 'task');
  return polling === 0
    ? `${line}. No worker has polled that queue in the last minute.`
    : `${line}. ${workers(polling)} it; ${count(queue.backlog.tasks)} tasks wait there.`;
}

interface WaitingOnProps {
  timers: PendingTimer[];
  tasks: PendingTask[];
  /** Whether a worker has taken the run yet */
  started: boolean;
  taskQueue: string;
  /** The queue the run or its first waiting task waits on, when the engine reports queues */
  queue?: TaskQueueInfo | null;
}

/** The queue worth asking about: the run's own before it starts, else its first waiting task's */
export function queueToAsk(started: boolean, taskQueue: string, tasks: PendingTask[]): string {
  if (!started) return taskQueue || 'default';
  return tasks.find((t) => t.status === 'scheduled')?.taskQueue ?? '';
}

/**
 * What a running run is held up by, under its header: the timers it waits
 * for and the tasks it waits on. With neither, what it is left waiting for.
 */
export function WaitingOn({ timers, tasks, started, taskQueue, queue }: WaitingOnProps) {
  // Countdowns move on their own
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const lines = [...timers.map((t) => timerLine(t, now)), ...tasks.map((t) => taskLine(t, now, queue))];
  if (lines.length === 0) {
    lines.push(
      started
        ? 'Nothing is scheduled: the run waits for a worker to take its next step, or for an event sent to it.'
        : notStartedLine(taskQueue, queue, now),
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
