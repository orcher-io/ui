'use client';

import { useState, useEffect, useCallback } from 'react';
import { apiFetch } from '@/lib/api-transport';
import { apiError, isUnreachable, toApiError, type ApiError } from '@/lib/api-error';
import { useRefreshOnReconnect } from '@/lib/engine-connection';
import type {
  ActivationRefusal,
  PendingTask,
  PendingTimer,
  ReleaseCheckReport as Report,
  TaskQueueInfo,
  WaitingRelease as Waiting,
  WorkerTransport,
} from '@/lib/gateway-client';

export type { ActivationRefusal, PendingTask, PendingTimer, TaskQueueInfo };

// ============================================================================
// Types
// ============================================================================

export interface WorkflowListItem {
  executionId: string;
  workflowId: string;
  workflowType: string;
  status: string;
  startedAt?: string;
  completedAt?: string;
  namespace: string;
  taskQueue: string;
  durationMs?: number;
  /** Set while workers refuse the run: it is blocked, not idle */
  refusal?: ActivationRefusal;
}

export interface WorkflowStatus {
  executionId: string;
  workflowId: string;
  status: string;
  workflowType: string;
  taskQueue: string;
  namespace: string;
  startedAt?: string;
  completedAt?: string;
  error?: string;
  /** Set while workers refuse the run: it is blocked, not idle */
  refusal?: ActivationRefusal;
  /** The release the run is bound to; `null` while any release may take it; absent from older engines */
  boundVersionId?: string | null;
}

export interface NamespaceItem {
  name: string;
  status: string;
  description: string;
  ownerEmail: string;
  /** Older field the engine still reads back; it no longer says what applies. */
  retentionPeriodDays: number;
  /** The namespace's own retention period in days; absent when the engine's applies. */
  retentionDays?: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface JournalEntry {
  eventId: number;
  eventType: string;
  timestamp: string;
  payload: Record<string, unknown>;
}

// ============================================================================
// Hooks
// ============================================================================

/**
 * Resolves the effective namespace.
 * If localFilter is set (not 'all'), use it.
 * Otherwise fall back to globalNamespace.
 * Returns undefined for 'all' (no filter).
 */
export function resolveNamespace(localFilter: string, globalNamespace: string): string | undefined {
  if (localFilter && localFilter !== 'all') return localFilter;
  if (globalNamespace && globalNamespace !== 'all') return globalNamespace;
  return undefined;
}

/**
 * The newest workflow runs, at most one page of the engine's (1,000).
 * `total` is how many the engine holds for this namespace; when it is more
 * than `workflows.length`, the list is only part of them.
 */
export function useWorkflowList(namespace?: string) {
  const [workflows, setWorkflows] = useState<WorkflowListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<ApiError | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setFailure(null);
    try {
      const params = new URLSearchParams();
      if (namespace) params.set('namespace', namespace);
      const qs = params.toString();
      const res = await apiFetch(`/api/workflows${qs ? '?' + qs : ''}`);
      if (!res.ok) {
        throw await apiError(res);
      }
      const data = await res.json();
      const list: WorkflowListItem[] = data.workflows ?? [];
      setWorkflows(list);
      // A server that does not report the total is taken to have sent everything
      setTotal(Math.max(Number(data.totalCount) || 0, list.length));
    } catch (err) {
      const f = toApiError(err);
      setFailure(f);
      // Keep what is on screen while the engine is away; anything else, it no longer stands
      if (!isUnreachable(f)) {
        setWorkflows([]);
        setTotal(0);
      }
    } finally {
      setLoading(false);
    }
  }, [namespace]);

  useEffect(() => { refresh(); }, [refresh]);
  useRefreshOnReconnect(refresh);

  return { workflows, total, loading, error: failure?.message ?? null, failure, refresh };
}

export interface WorkflowPageQuery {
  namespace?: string;
  /** A status as the dashboard spells it, or undefined for all */
  status?: string;
  /** Part of a workflow type, workflow id or execution id */
  search?: string;
  /** Only runs on this task queue */
  taskQueue?: string;
  /** Only runs of this workflow type */
  workflowType?: string;
  /** 0-based */
  page: number;
  pageSize: number;
}

/**
 * One page of workflow runs, newest first, filtered and searched by the
 * engine. `total` is how many runs match, across all pages.
 */
export function useWorkflowPage({ namespace, status, search, taskQueue, workflowType, page, pageSize }: WorkflowPageQuery) {
  const [workflows, setWorkflows] = useState<WorkflowListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<ApiError | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setFailure(null);
    try {
      const params = new URLSearchParams({
        limit: String(pageSize),
        offset: String(page * pageSize),
      });
      if (namespace) params.set('namespace', namespace);
      if (status) params.set('status', status);
      if (search) params.set('search', search);
      if (taskQueue) params.set('taskQueue', taskQueue);
      if (workflowType) params.set('workflowName', workflowType);
      const res = await apiFetch(`/api/workflows?${params}`);
      if (!res.ok) {
        throw await apiError(res);
      }
      const data = await res.json();
      const list: WorkflowListItem[] = data.workflows ?? [];
      setWorkflows(list);
      setTotal(Math.max(Number(data.totalCount) || 0, page * pageSize + list.length));
    } catch (err) {
      const f = toApiError(err);
      setFailure(f);
      // Keep what is on screen while the engine is away; anything else, it no longer stands
      if (!isUnreachable(f)) {
        setWorkflows([]);
        setTotal(0);
      }
    } finally {
      setLoading(false);
    }
  }, [namespace, status, search, taskQueue, workflowType, page, pageSize]);

  useEffect(() => { refresh(); }, [refresh]);
  useRefreshOnReconnect(refresh);

  return { workflows, total, loading, error: failure?.message ?? null, failure, refresh };
}

export function useWorkflowStatus(workflowId: string) {
  const [status, setStatus] = useState<WorkflowStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<ApiError | null>(null);

  // A quiet refresh, as a live view makes, keeps what is shown until the new answer is in
  const refresh = useCallback(async (options?: { quiet?: boolean }) => {
    if (!workflowId) return;
    if (options?.quiet !== true) setLoading(true);
    setFailure(null);
    try {
      const res = await apiFetch(`/api/workflows/${workflowId}`);
      if (!res.ok) {
        throw await apiError(res);
      }
      setStatus(await res.json());
    } catch (err) {
      setFailure(toApiError(err));
    } finally {
      setLoading(false);
    }
  }, [workflowId]);

  useEffect(() => { refresh(); }, [refresh]);
  useRefreshOnReconnect(refresh);

  return { status, loading, error: failure?.message ?? null, failure, refresh };
}

/**
 * What a run waits on: its timers that have not fired and its unfinished
 * tasks. Asked only while `active`: a finished run waits on nothing.
 */
export function usePending(workflowId: string, active: boolean) {
  const [timers, setTimers] = useState<PendingTimer[]>([]);
  const [tasks, setTasks] = useState<PendingTask[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);

  const refresh = useCallback(async () => {
    if (!workflowId || !active) return;
    try {
      const res = await apiFetch(`/api/workflows/${workflowId}/pending`);
      if (!res.ok) throw await apiError(res);
      const data = await res.json();
      setTimers(data.timers ?? []);
      setTasks(data.tasks ?? []);
      setFailure(null);
    } catch (err) {
      setFailure(toApiError(err));
    } finally {
      setLoaded(true);
    }
  }, [workflowId, active]);

  useEffect(() => { refresh(); }, [refresh]);
  useRefreshOnReconnect(refresh);

  return { timers, tasks, loaded, failure, refresh };
}

/** Who polls the task queue `name`, and what waits on it; asked only while `active` */
export function useTaskQueue(name: string, namespace: string, active: boolean) {
  const [queue, setQueue] = useState<TaskQueueInfo | null>(null);

  const refresh = useCallback(async () => {
    if (!name || !active) return;
    try {
      const query = new URLSearchParams({ namespace: namespace || 'default' });
      const res = await apiFetch(`/api/task-queues/${encodeURIComponent(name)}?${query}`);
      if (!res.ok) throw await apiError(res);
      setQueue(await res.json());
    } catch {
      // An engine without the endpoint: say nothing about the queue
      setQueue(null);
    }
  }, [name, namespace, active]);

  useEffect(() => { refresh(); }, [refresh]);
  useRefreshOnReconnect(refresh);

  return { queue, refresh };
}

/** How many runs there are, in all and per status, counted by the engine over every run */
/** Run counts per status; per workflow type too when `byWorkflow` is set */
export interface WorkflowCounts {
  total: number;
  byStatus: Record<string, number>;
  byWorkflow?: Record<string, { total: number; byStatus: Record<string, number> }>;
}

export function useWorkflowCounts(
  namespace?: string,
  options: { taskQueue?: string; since?: string; byWorkflow?: boolean; skip?: boolean } = {},
) {
  const { taskQueue, since, byWorkflow, skip } = options;
  const [counts, setCounts] = useState<WorkflowCounts | null>(null);
  const [failure, setFailure] = useState<ApiError | null>(null);

  const refresh = useCallback(async () => {
    if (skip) return;
    try {
      const params = new URLSearchParams();
      if (namespace) params.set('namespace', namespace);
      if (taskQueue) params.set('taskQueue', taskQueue);
      if (since) params.set('since', since);
      if (byWorkflow) params.set('groupBy', 'workflow');
      const query = params.toString();
      const res = await apiFetch(`/api/workflows/counts${query ? `?${query}` : ''}`);
      if (!res.ok) throw await apiError(res);
      setCounts(await res.json());
      setFailure(null);
    } catch (err) {
      setFailure(toApiError(err));
    }
  }, [namespace, taskQueue, since, byWorkflow, skip]);

  useEffect(() => { refresh(); }, [refresh]);
  useRefreshOnReconnect(refresh);

  return { counts, failure, refresh };
}

export function useJournal(workflowId: string, executionId: string) {
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<ApiError | null>(null);

  // A quiet refresh, as a live view makes, keeps what is shown until the new answer is in
  const refresh = useCallback(async (options?: { quiet?: boolean }) => {
    if (!workflowId) return;
    if (options?.quiet !== true) setLoading(true);
    setFailure(null);
    try {
      const res = await apiFetch(`/api/workflows/${workflowId}/journal`);
      if (!res.ok) {
        throw await apiError(res);
      }
      const data = await res.json();
      setEntries(data.entries ?? []);
    } catch (err) {
      setFailure(toApiError(err));
    } finally {
      setLoading(false);
    }
  }, [workflowId, executionId]);

  useEffect(() => { refresh(); }, [refresh]);
  useRefreshOnReconnect(refresh);

  return { entries, loading, error: failure?.message ?? null, failure, refresh };
}

export interface LogEntry {
  timestamp: string;
  level: string;
  message: string;
  step?: string;
  taskId?: string;
}

/** One server-sent event: its name (`message` when it gave none) and its data */
interface SentEvent {
  event: string;
  data: string;
}

/** Reads server-sent events from `body` until it ends or `signal` aborts */
async function readEvents(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: SentEvent) => void,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true }).replace(/\r\n?/g, '\n');
    let end: number;
    while ((end = buffer.indexOf('\n\n')) >= 0) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      let event = 'message';
      const data: string[] = [];
      for (const line of block.split('\n')) {
        // A line that starts with a colon is a comment, such as a keep-alive
        if (line.startsWith(':')) continue;
        const colon = line.indexOf(':');
        const field = colon < 0 ? line : line.slice(0, colon);
        const text = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '');
        if (field === 'event') event = text;
        else if (field === 'data') data.push(text);
      }
      if (data.length) onEvent({ event, data: data.join('\n') });
    }
  }
}

/**
 * A run's log. While `follow` is set (the run is still going) it follows the
 * engine's log stream, so lines appear as they are written; once the run is
 * over, or where the stream can't be opened (a preview has no engine), it
 * shows the log as listed.
 */
export function useLogs(workflowId: string, follow = false) {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<ApiError | null>(null);
  const [following, setFollowing] = useState(false);

  const refresh = useCallback(async () => {
    if (!workflowId) return;
    setLoading(true);
    setFailure(null);
    try {
      const res = await apiFetch(`/api/workflows/${workflowId}/logs`);
      if (!res.ok) {
        throw await apiError(res);
      }
      const data = await res.json();
      setLogs(data.logs ?? []);
    } catch (err) {
      setFailure(toApiError(err));
    } finally {
      setLoading(false);
    }
  }, [workflowId]);

  useEffect(() => { refresh(); }, [refresh]);
  useRefreshOnReconnect(refresh);

  useEffect(() => {
    if (!workflowId || !follow) return;
    const abort = new AbortController();
    // The stream starts with every line already written, so it replaces the
    // listed log; lines are shown in batches, not one render each
    const streamed: LogEntry[] = [];
    let flush: ReturnType<typeof setTimeout> | null = null;
    const show = () => {
      flush = null;
      setLogs([...streamed]);
    };
    (async () => {
      try {
        const res = await apiFetch(`/api/workflows/${workflowId}/logs/stream`, { signal: abort.signal });
        if (!res.ok || !res.body) return;
        setFollowing(true);
        setLoading(false);
        await readEvents(res.body, ({ event, data }) => {
          if (event !== 'message') return;
          try {
            streamed.push(JSON.parse(data) as LogEntry);
          } catch {
            return;
          }
          flush ??= setTimeout(show, 100);
        });
      } catch {
        // Aborted, or the stream broke: the listed log stays
      } finally {
        if (flush) clearTimeout(flush);
        if (!abort.signal.aborted) {
          setFollowing(false);
          // The run ended or the stream dropped: list what the engine holds
          refresh();
        }
      }
    })();
    return () => {
      abort.abort();
      setFollowing(false);
    };
  }, [workflowId, follow, refresh]);

  return { logs, loading, following, error: failure?.message ?? null, failure, refresh };
}

// ============================================================================
// Batch Operation Hooks
// ============================================================================

export interface BatchOperationItem {
  id: string;
  operationType: string;
  namespace: string;
  filterStatus?: string;
  filterWorkflowType?: string;
  status: string;
  totalCount: number;
  processedCount: number;
  successCount: number;
  failureCount: number;
  rateLimitPerSecond: number;
  error?: string;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
}

export function useBatchOperations() {
  const [operations, setOperations] = useState<BatchOperationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<ApiError | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setFailure(null);
    try {
      const res = await apiFetch('/api/batch-operations');
      if (!res.ok) {
        throw await apiError(res);
      }
      const data = await res.json();
      setOperations(data.batchOperations ?? []);
    } catch (err) {
      const f = toApiError(err);
      setFailure(f);
      // Keep what is on screen while the engine is away; anything else, it no longer stands
      if (!isUnreachable(f)) setOperations([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);
  useRefreshOnReconnect(refresh);

  return { operations, loading, error: failure?.message ?? null, failure, refresh };
}

export async function apiCreateBatchOperation(data: {
  operationType: string;
  namespace: string;
  filterStatus?: string;
  filterWorkflowType?: string;
  rateLimitPerSecond?: number;
}) {
  const res = await apiFetch('/api/batch-operations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw await apiError(res);
  return res.json();
}

export async function apiTerminateBatchOperation(id: string) {
  const res = await apiFetch(`/api/batch-operations/${encodeURIComponent(id)}/terminate`, { method: 'POST' });
  if (!res.ok) throw await apiError(res);
  return res.json();
}

// ============================================================================
// Schedule Hooks
// ============================================================================

export interface ScheduleItem {
  id: string;
  name: string;
  description?: string;
  cronExpression: string;
  timezone: string;
  enabled: boolean;
  status: string;
  workflowType?: string;
  namespace?: string;
  taskTemplate?: Record<string, unknown>;
  maxInstances?: number;
  overlapPolicy?: string;
  nextRunAt?: string;
  lastRunAt?: string;
  runCount: number;
  successCount: number;
  failureCount: number;
  tags?: string[];
  createdAt: string;
  updatedAt?: string;
}

export function useScheduleList() {
  const [schedules, setSchedules] = useState<ScheduleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<ApiError | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setFailure(null);
    try {
      const res = await apiFetch('/api/schedules');
      if (!res.ok) {
        throw await apiError(res);
      }
      const data = await res.json();
      const items = (data.schedules ?? []).map((s: any) => ({
        ...s,
        workflowType: s.workflowType || s.taskTemplate?.workflowType || s.taskTemplate?.workflow_type,
        namespace: s.namespace || s.taskTemplate?.namespace,
      }));
      setSchedules(items);
    } catch (err) {
      const f = toApiError(err);
      setFailure(f);
      // Keep what is on screen while the engine is away; anything else, it no longer stands
      if (!isUnreachable(f)) setSchedules([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);
  useRefreshOnReconnect(refresh);

  return { schedules, loading, error: failure?.message ?? null, failure, refresh };
}

export async function apiPauseSchedule(id: string) {
  const res = await apiFetch(`/api/schedules/${encodeURIComponent(id)}?action=pause`, { method: 'POST' });
  if (!res.ok) throw await apiError(res);
  return res.json();
}

export async function apiResumeSchedule(id: string) {
  const res = await apiFetch(`/api/schedules/${encodeURIComponent(id)}?action=resume`, { method: 'POST' });
  if (!res.ok) throw await apiError(res);
  return res.json();
}

export interface ScheduleExecutionItem {
  id: string;
  executionNumber: number;
  scheduledAt: string;
  startedAt?: string;
  completedAt?: string;
  status: string;
  durationMs?: number;
  triggerType: string;
  errorMessage?: string;
  workflowExecutionId?: string;
  workflowName?: string;
  workflowStatus?: string;
}

export function useScheduleExecutions(scheduleId: string) {
  const [executions, setExecutions] = useState<ScheduleExecutionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<ApiError | null>(null);

  const refresh = useCallback(async () => {
    if (!scheduleId) return;
    setLoading(true);
    setFailure(null);
    try {
      const res = await apiFetch(`/api/schedules/${encodeURIComponent(scheduleId)}/executions`);
      if (!res.ok) {
        throw await apiError(res);
      }
      const data = await res.json();
      setExecutions(data.executions ?? []);
    } catch (err) {
      const f = toApiError(err);
      setFailure(f);
      // Keep what is on screen while the engine is away; anything else, it no longer stands
      if (!isUnreachable(f)) setExecutions([]);
    } finally {
      setLoading(false);
    }
  }, [scheduleId]);

  useEffect(() => { refresh(); }, [refresh]);
  useRefreshOnReconnect(refresh);

  return { executions, loading, error: failure?.message ?? null, failure, refresh };
}

export async function apiCreateSchedule(data: {
  name: string;
  cronExpression: string;
  timezone?: string;
  workflowType: string;
  taskQueue?: string;
  namespace?: string;
  description?: string;
}) {
  const res = await apiFetch('/api/schedules', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: data.name,
      description: data.description,
      cronExpression: data.cronExpression,
      timezone: data.timezone || 'UTC',
      taskTemplate: {
        workflowType: data.workflowType,
        taskQueue: data.taskQueue || 'default',
        namespace: data.namespace || 'default',
        input: {},
      },
    }),
  });
  if (!res.ok) throw await apiError(res);
  return res.json();
}

export async function apiDeleteSchedule(id: string) {
  const res = await apiFetch(`/api/schedules/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!res.ok) throw await apiError(res);
  return res.json();
}

// ============================================================================
// Worker Hooks
// ============================================================================

export interface WorkerItem {
  id: string;
  workerId: string;
  name: string;
  workerType: string;
  status: string;
  healthStatus: string;
  maxConcurrentTasks: number;
  currentTaskCount: number;
  capabilities: string[];
  tags: string[];
  hostAddress: string;
  port: number;
  cpuCores?: number;
  memoryMb?: number;
  diskSpaceMb?: number;
  metadata?: Record<string, any>;
  /** How the worker gets its work; absent when the engine doesn't say (before it reported it) */
  transport?: WorkerTransport;
  lastHeartbeat?: string;
  createdAt: string;
}

export function useWorkerList() {
  const [workers, setWorkers] = useState<WorkerItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<ApiError | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setFailure(null);
    try {
      const res = await apiFetch('/api/workers');
      if (!res.ok) {
        throw await apiError(res);
      }
      const data = await res.json();
      setWorkers(data.workers ?? []);
    } catch (err) {
      const f = toApiError(err);
      setFailure(f);
      // Keep what is on screen while the engine is away; anything else, it no longer stands
      if (!isUnreachable(f)) setWorkers([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);
  useRefreshOnReconnect(refresh);

  return { workers, loading, error: failure?.message ?? null, failure, refresh };
}

// ============================================================================
// Namespace Hooks
// ============================================================================

export function useNamespaceList() {
  const [namespaces, setNamespaces] = useState<NamespaceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<ApiError | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setFailure(null);
    try {
      const res = await apiFetch('/api/namespaces');
      if (!res.ok) {
        throw await apiError(res);
      }
      const data = await res.json();
      setNamespaces(data.namespaces ?? []);
    } catch (err) {
      const f = toApiError(err);
      setFailure(f);
      // Keep what is on screen while the engine is away; anything else, it no longer stands
      if (!isUnreachable(f)) setNamespaces([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);
  useRefreshOnReconnect(refresh);

  return { namespaces, loading, error: failure?.message ?? null, failure, refresh };
}

export async function apiCreateNamespace(data: {
  name: string;
  description?: string;
  /** Leave out for the engine's own retention period. */
  retentionDays?: number;
  ownerEmail?: string;
}) {
  const res = await apiFetch('/api/namespaces', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    throw await apiError(res);
  }
  return res.json();
}

/**
 * Changes a namespace. `retentionDays` left out keeps the period as it is;
 * 0 returns the namespace to the engine's retention period.
 */
export async function apiUpdateNamespace(
  name: string,
  data: { description?: string; retentionDays?: number },
) {
  const res = await apiFetch(`/api/namespaces/${encodeURIComponent(name)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    throw await apiError(res);
  }
  return res.json();
}

export async function apiDeleteNamespace(name: string) {
  const res = await apiFetch(`/api/namespaces/${encodeURIComponent(name)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    throw await apiError(res);
  }
  return res.json();
}

export async function apiDeprecateNamespace(name: string) {
  const res = await apiFetch(`/api/namespaces/${encodeURIComponent(name)}`, {
    method: 'POST',
  });
  if (!res.ok) {
    throw await apiError(res);
  }
  return res.json();
}

// ============================================================================
// Actions
// ============================================================================

export async function apiResetWorkflow(
  workflowId: string,
  targetEventId: number,
  reason: string,
) {
  const res = await apiFetch(`/api/workflows/${workflowId}/reset`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ target_event_id: targetEventId, reason }),
  });
  if (!res.ok) {
    throw await apiError(res);
  }
  return res.json();
}

/** Bind a running run to `versionId`, or with `null` let any release take it */
export async function apiRebindWorkflow(workflowId: string, versionId: string | null) {
  const res = await apiFetch(`/api/workflows/${workflowId}/rebind`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ versionId }),
  });
  if (!res.ok) {
    throw await apiError(res);
  }
  return res.json() as Promise<{ executionId: string; versionId: string | null; rebound: boolean }>;
}

export async function apiCancelWorkflow(
  workflowId: string,
  reason: string = '',
  force: boolean = false,
) {
  const res = await apiFetch(`/api/workflows/${workflowId}/cancel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason, force }),
  });
  if (!res.ok) {
    throw await apiError(res);
  }
  return res.json();
}

// ============================================================================
// Release Hooks
// ============================================================================

export type {
  CurrentRelease,
  ReleaseCheckReport,
  ReleaseCheckRun,
  ReleaseDivergence,
  WaitingRelease,
} from '@/lib/gateway-client';

/** How often an unfinished check is read again */
const CHECK_POLL_MS = 3000;

function queueApiPath(taskQueue: string, rest: string, namespace: string): string {
  return `/api/task-queues/${encodeURIComponent(taskQueue)}${rest}?${new URLSearchParams({ namespace })}`;
}

/**
 * A task queue's releases: the current one, the ones runs are still bound to,
 * and, for `versionId`, its latest check, read again while it runs.
 */
export function useQueueReleases(taskQueue: string, namespace: string, versionId: string) {
  const [current, setCurrent] = useState<string | null>(null);
  const [waiting, setWaiting] = useState<Waiting[]>([]);
  const [check, setCheck] = useState<Report | null>(null);
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);

  const readCheck = useCallback(async (): Promise<Report | null> => {
    if (!taskQueue || !versionId) return null;
    const res = await apiFetch(
      queueApiPath(taskQueue, `/releases/${encodeURIComponent(versionId)}/check`, namespace),
    );
    // Never checked on this queue
    if (res.status === 404) return null;
    if (!res.ok) throw await apiError(res);
    return res.json();
  }, [taskQueue, namespace, versionId]);

  const refresh = useCallback(async () => {
    if (!taskQueue) {
      setCurrent(null);
      setWaiting([]);
      setCheck(null);
      return;
    }
    setLoading(true);
    setFailure(null);
    try {
      const [currentRes, waitingRes, latest] = await Promise.all([
        apiFetch(queueApiPath(taskQueue, '/current-release', namespace)),
        apiFetch(queueApiPath(taskQueue, '/releases', namespace)),
        readCheck(),
      ]);
      if (!currentRes.ok) throw await apiError(currentRes);
      if (!waitingRes.ok) throw await apiError(waitingRes);
      setCurrent((await currentRes.json()).currentVersionId ?? null);
      setWaiting((await waitingRes.json()).releases ?? []);
      setCheck(latest);
    } catch (err) {
      const f = toApiError(err);
      setFailure(f);
      if (!isUnreachable(f)) setCheck(null);
    } finally {
      setLoading(false);
    }
  }, [taskQueue, namespace, readCheck]);

  useEffect(() => { refresh(); }, [refresh]);
  useRefreshOnReconnect(refresh);

  // While a check runs, read its verdicts again until every run is judged
  useEffect(() => {
    if (!check || check.complete) return;
    const timer = setTimeout(() => {
      readCheck().then(setCheck).catch((err) => setFailure(toApiError(err)));
    }, CHECK_POLL_MS);
    return () => clearTimeout(timer);
  }, [check, readCheck]);

  const startCheck = useCallback(async (sample?: number) => {
    const res = await apiFetch(
      queueApiPath(taskQueue, `/releases/${encodeURIComponent(versionId)}/checks`, namespace),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sample ? { sample } : {}),
      },
    );
    if (!res.ok) throw await apiError(res);
    setCheck(await readCheck());
  }, [taskQueue, namespace, versionId, readCheck]);

  /** Make `versionId` (or none, with `null`) the release new runs bind to */
  const setCurrentRelease = useCallback(async (version: string | null) => {
    const res = await apiFetch(queueApiPath(taskQueue, '/current-release', namespace), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ versionId: version }),
    });
    if (!res.ok) throw await apiError(res);
    setCurrent((await res.json()).currentVersionId ?? null);
  }, [taskQueue, namespace]);

  return {
    current,
    waiting,
    check,
    loading,
    error: failure?.message ?? null,
    failure,
    refresh,
    startCheck,
    setCurrentRelease,
  };
}

/** Why a release should not be promoted yet, from its latest check; empty when nothing stands in the way */
export function promotionBlockers(versionId: string, check: Report | null): string[] {
  if (!check) return [`${versionId} has not been checked on this queue.`];
  const blockers: string[] = [];
  if (!check.complete) blockers.push(`${check.counts.pending} run(s) are not judged yet.`);
  if (check.counts.diverged > 0) {
    blockers.push(`${check.counts.diverged} run(s) diverge on ${versionId}: they cannot move to it.`);
  }
  if (check.counts.failed > 0) {
    blockers.push(`${check.counts.failed} run(s) could not be judged on ${versionId}.`);
  }
  return blockers;
}

// ============================================================================
// Engine: status and API keys
// ============================================================================

export interface EngineStatus {
  name?: string;
  version?: string;
  uptimeSeconds?: number;
  status?: string;
  components: { name: string; status: string }[];
}

/** The engine's version, uptime and the health of its parts */
export function useEngineStatus() {
  const [engine, setEngine] = useState<EngineStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<ApiError | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setFailure(null);
    try {
      const [infoRes, statusRes] = await Promise.all([apiFetch('/api/system/info'), apiFetch('/api/system/status')]);
      if (!infoRes.ok) throw await apiError(infoRes);
      if (!statusRes.ok) throw await apiError(statusRes);
      const info = await infoRes.json();
      const status = await statusRes.json();
      setEngine({
        name: info.name,
        version: info.version,
        uptimeSeconds: info.uptime_seconds,
        status: status.status,
        components: status.components ?? [],
      });
    } catch (err) {
      setFailure(toApiError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);
  useRefreshOnReconnect(refresh);

  return { engine, loading, failure, refresh };
}

export interface ApiKeyItem {
  id: string;
  name: string;
  description?: string | null;
  keyPrefix: string;
  scopes: string[];
  isActive: boolean;
  createdBy?: string | null;
  createdAt: string;
  expiresAt?: string | null;
  lastUsedAt?: string | null;
  revokedAt?: string | null;
}

/** The engine's API keys, newest first */
export function useApiKeys() {
  const [keys, setKeys] = useState<ApiKeyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<ApiError | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setFailure(null);
    try {
      const res = await apiFetch('/api/api-keys');
      if (!res.ok) throw await apiError(res);
      const data = await res.json();
      const listed: ApiKeyItem[] = data.keys ?? [];
      setKeys([...listed].sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
    } catch (err) {
      setFailure(toApiError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);
  useRefreshOnReconnect(refresh);

  return { keys, loading, failure, refresh };
}

/** Issue a key; the answer holds the key itself, which is shown this once */
export async function apiCreateApiKey(data: {
  name: string;
  description?: string;
  scopes: string[];
  expiresInDays?: number;
}): Promise<ApiKeyItem & { key: string }> {
  const res = await apiFetch('/api/api-keys', { method: 'POST', body: JSON.stringify(data) });
  if (!res.ok) throw await apiError(res);
  return res.json();
}

export async function apiRevokeApiKey(id: string): Promise<void> {
  const res = await apiFetch(`/api/api-keys/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!res.ok) throw await apiError(res);
}
