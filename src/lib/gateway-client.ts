/**
 * Client for the Orcher engine's REST API (`/api/v1`).
 *
 * The standalone dashboard runs it in the browser against the engine that
 * serves the page, so requests are same-origin and carry the API key the user
 * signed in with, if the engine asks for one. `configureEngine` points it
 * elsewhere (a development proxy, a test).
 */

/**
 * A response from the engine that was not a success.
 *
 * The engine answers a failure as `{ error: { code, message, details? } }`;
 * its fields are kept, so the dashboard can show the engine's sentence rather
 * than the JSON around it. A body the engine did not write that way (a proxy's
 * error page, a plain-text rejection) leaves `structured` false.
 */
export class EngineError extends Error {
  readonly code?: string;
  readonly suggestion?: string;
  /** A recovery step the engine names, such as `login` */
  readonly actionType?: string;
  /** Whether the body was the engine's JSON error */
  readonly structured: boolean;

  constructor(
    readonly status: number,
    body: string,
    statusText: string,
  ) {
    const parsed = parseEngineError(body);
    super(parsed?.message ?? plainText(body) ?? `Engine request failed (${status} ${statusText})`);
    this.name = 'EngineError';
    this.structured = parsed !== null;
    this.code = parsed?.code;
    this.suggestion = parsed?.suggestion;
    this.actionType = parsed?.actionType;
  }
}

/** The engine could not be asked at all: refused, unresolvable, or cut off. */
export class EngineUnreachableError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = 'EngineUnreachableError';
  }
}

function parseEngineError(
  body: string,
): { message?: string; code?: string; suggestion?: string; actionType?: string } | null {
  try {
    const e = JSON.parse(body)?.error;
    if (!e || typeof e !== 'object') return null;
    return {
      message: typeof e.message === 'string' && e.message ? e.message : undefined,
      code: typeof e.code === 'string' ? e.code : undefined,
      suggestion: typeof e.details?.suggestion === 'string' ? e.details.suggestion : undefined,
      actionType: typeof e.details?.action?.type === 'string' ? e.details.action.type : undefined,
    };
  } catch {
    return null;
  }
}

/** A short plain-text body, as a message; not an HTML page */
function plainText(body: string): string | undefined {
  const text = body.trim();
  if (!text || text.length > 300 || text.startsWith('<')) return undefined;
  return text;
}

export interface EngineConnection {
  /** Origin of the engine; empty for the origin that served the page */
  baseUrl: string;
  /** The API key to send, if any */
  apiKey: () => string | null;
  /** Called whenever the engine refuses a request as unauthenticated */
  onUnauthorized?: () => void;
  /**
   * How requests reach the engine: `fetch`, unless something answers for it,
   * such as a recording of an engine's responses (recorded-engine.ts).
   */
  fetch?: typeof fetch;
  /** What the dashboard names as its engine; the page's origin by default */
  address?: string;
}

let connection: EngineConnection = { baseUrl: '', apiKey: () => null };

/** What the dashboard names as its engine, if it was told one */
export function engineAddress(): string | undefined {
  return connection.address;
}

export function configureEngine(update: Partial<EngineConnection>): void {
  connection = { ...connection, ...update };
}

async function engineRequest(path: string, init: RequestInit | undefined, apiKey: string | null): Promise<Response> {
  return (connection.fetch ?? fetch)(`${connection.baseUrl}/api/v1${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      ...init?.headers,
    },
  });
}

async function gatewayFetch<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await engineRequest(path, init, connection.apiKey());
  } catch (err) {
    // fetch rejects only when no response came back at all
    throw new EngineUnreachableError(err);
  }

  if (!res.ok) {
    if (res.status === 401) connection.onUnauthorized?.();
    const body = await res.text().catch(() => '');
    throw new EngineError(res.status, body, res.statusText);
  }

  // DELETE and some actions answer with no body
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/**
 * Whether the engine accepts requests with `apiKey` (or with none, when
 * `apiKey` is null): 'ok', 'unauthorized', or 'unreachable'.
 */
export async function checkEngineAccess(apiKey: string | null): Promise<'ok' | 'unauthorized' | 'unreachable'> {
  try {
    const res = await engineRequest('/namespaces?limit=1', undefined, apiKey);
    // Only the status matters, but read the body to its end: until the page
    // does, the browser keeps the request, and its connection, open.
    await res.text().catch(() => '');
    if (res.status === 401) return 'unauthorized';
    // 403: the key is accepted but may not list namespaces (a scoped key)
    return res.ok || res.status === 403 ? 'ok' : 'unreachable';
  } catch {
    return 'unreachable';
  }
}

// ============================================================================
// Types (matching gateway REST response models)
// ============================================================================

/**
 * Workers are refusing a run's activations: their code does not replay its
 * history, so each hands the activation back instead of failing the run. The
 * run is blocked, not idle. Engines before issue #3 leave it out.
 */
export interface ActivationRefusal {
  /** Where the code first disagrees with the history */
  divergence: {
    /** "task type", "order of steps", ...; "non-determinism" when the SDK reported it */
    kind: string;
    stepId?: string;
    entryId?: number;
    description: string;
    /** What the history recorded */
    expected?: string;
    /** What the code issued */
    actual?: string;
  };
  /** Refusals since the run last moved */
  attempts: number;
  firstRefusedAt: string;
  lastRefusedAt: string;
  /** The worker that refused last */
  workerIdentity: string;
  /** The release it declared */
  versionId?: string;
}

export interface ExecutionSummary {
  executionId: string;
  /** The id the client chose. Engines before 0.7.6 leave it out */
  workflowId?: string;
  workflowName: string;
  workflowVersion: string;
  status: string;
  submittedAt: string;
  completedAt?: string;
  durationMs?: number;
  namespace?: string;
  taskQueue?: string;
  /** Set while workers refuse the run */
  refusal?: ActivationRefusal;
  tags?: Record<string, string>;
}

export interface ExecutionStatusResponse {
  executionId: string;
  /** The id the client chose. Engines before 0.7.6 leave it out */
  workflowId?: string;
  workflowName: string;
  workflowVersion: string;
  /** Newer engines name these; older ones leave them out */
  namespace?: string;
  taskQueue?: string;
  /**
   * The release whose workers take the run's next steps; `null` while unbound,
   * when any release may. Engines before it was added leave it out.
   */
  boundVersionId?: string | null;
  status: string;
  submittedAt: string;
  startedAt?: string;
  completedAt?: string;
  progress?: {
    currentStep: string;
    totalSteps: number;
    completedSteps: number;
    progressPercent: number;
    message?: string;
  };
  error?: string;
  /** Set while workers refuse the run */
  refusal?: ActivationRefusal;
  tags?: Record<string, string>;
}

/** One line of a run's log. The engine sends no id or execution id with it. */
export interface LogEntry {
  timestamp: string;
  level: string;
  message: string;
  step?: string;
  taskId?: string;
  workerId?: string;
  metadata?: Record<string, unknown>;
  source?: string;
}

// ============================================================================
// Workflow / Execution API
// ============================================================================

export async function listExecutions(options: {
  workflowName?: string;
  status?: string;
  namespace?: string;
  /** Part of a workflow name, workflow id or execution id (engine 0.7.10 and later) */
  search?: string;
  /** Only runs on this task queue (engine 0.7.13 and later) */
  taskQueue?: string;
  limit?: number;
  offset?: number;
} = {}): Promise<{ executions: ExecutionSummary[]; total: number }> {
  const params = new URLSearchParams();
  if (options.workflowName) params.set('workflowName', options.workflowName);
  if (options.status) params.set('status', options.status);
  if (options.namespace) params.set('namespace', options.namespace);
  if (options.search) params.set('search', options.search);
  if (options.taskQueue) params.set('taskQueue', options.taskQueue);
  if (options.limit) params.set('limit', String(options.limit));
  if (options.offset) params.set('offset', String(options.offset));

  const qs = params.toString();
  return gatewayFetch(`/executions${qs ? '?' + qs : ''}`);
}

/** How many runs there are, in all and per status (`RUNNING`, `COMPLETED`, ...) */
export interface ExecutionCounts {
  total: number;
  byStatus: Record<string, number>;
  /** The same counts per workflow type, when asked for */
  byWorkflow?: Record<string, { total: number; byStatus: Record<string, number> }>;
}

export async function countExecutions(options: {
  namespace?: string;
  /** Only runs on this task queue (engine 0.7.14 and later) */
  taskQueue?: string;
  /** Only runs submitted at or after this time (ISO 8601) */
  since?: string;
  /** Also count per workflow type, as `byWorkflow` (engine 0.7.14 and later) */
  byWorkflow?: boolean;
} = {}): Promise<ExecutionCounts> {
  const params = new URLSearchParams();
  if (options.namespace) params.set('namespace', options.namespace);
  if (options.taskQueue) params.set('taskQueue', options.taskQueue);
  if (options.since) params.set('since', options.since);
  if (options.byWorkflow) params.set('groupBy', 'workflow');
  const qs = params.toString();
  return gatewayFetch(`/executions/counts${qs ? '?' + qs : ''}`);
}

export async function getExecutionStatus(
  executionId: string,
): Promise<ExecutionStatusResponse> {
  return gatewayFetch(`/executions/${executionId}/status`);
}

/** A timer of a run that has not fired yet */
export interface PendingTimer {
  /** fire_timer (one the workflow started), timeout_step, timeout_task, retry_step or schedule_to_start_timeout */
  kind: string;
  /** The name the workflow gave it */
  name?: string;
  firesAt: string;
}

/** A task of a run that has not finished */
export interface PendingTask {
  taskId: string;
  taskType: string;
  taskQueue: string;
  /** scheduled (waiting for a worker) or started (a worker has it) */
  status: string;
  attempt: number;
  scheduledAt?: string;
  startedAt?: string;
  /** The worker that has it */
  serviceIdentity?: string;
}

/** What a run waits on: both lists are empty once it has finished */
export interface ExecutionPending {
  executionId: string;
  status: string;
  timers: PendingTimer[];
  tasks: PendingTask[];
}

/** A worker process that polled a task queue lately */
export interface QueuePoller {
  /** workflow (takes runs' next steps) or task (takes tasks) */
  kind: 'workflow' | 'task' | string;
  workerInstanceId: string;
  identity: string;
  lastSeen: string;
}

/** How much of a queue waits to be taken; `capped` when the count stopped at its limit */
export interface QueueBacklogPart {
  waiting: number;
  capped: boolean;
}

/** Who polls a task queue, and what waits on it */
export interface TaskQueueInfo {
  taskQueue: string;
  namespace: string;
  /** Worker processes that polled it in the last minute */
  pollers: QueuePoller[];
  backlog: {
    workflowActivations: QueueBacklogPart & { oldestSubmittedAt: string | null };
    tasks: QueueBacklogPart & { oldestCreatedAt: string | null };
  };
}

export async function getTaskQueue(name: string, namespace: string): Promise<TaskQueueInfo> {
  const query = new URLSearchParams({ namespace });
  return gatewayFetch(`/task-queues/${encodeURIComponent(name)}?${query}`);
}

export async function getExecutionPending(executionId: string): Promise<ExecutionPending> {
  return gatewayFetch(`/executions/${executionId}/pending`);
}

/**
 * Reset an execution to a journal entry: the engine keeps the entries up to
 * and including it and runs the workflow again from there, as a new execution.
 */
export async function resetExecution(
  executionId: string,
  targetEventId: number,
  reason: string,
): Promise<{ executionId: string; newExecutionId: string }> {
  return gatewayFetch(`/executions/${encodeURIComponent(executionId)}/reset`, {
    method: 'POST',
    body: JSON.stringify({ targetEventId, reason }),
  });
}

export async function getExecutionResult(executionId: string): Promise<any> {
  return gatewayFetch(`/executions/${executionId}/result`);
}

export async function cancelExecution(
  executionId: string,
  reason?: string,
): Promise<any> {
  const params = reason ? `?reason=${encodeURIComponent(reason)}` : '';
  return gatewayFetch(`/executions/${executionId}/cancel${params}`, {
    method: 'POST',
  });
}

export async function getExecutionLogs(
  executionId: string,
): Promise<LogEntry[]> {
  // Gateway returns a plain array, not wrapped in { logs: [...] }
  return gatewayFetch<LogEntry[]>(`/executions/${executionId}/logs`);
}

/**
 * A run's log as the engine writes it, as server-sent events: first the lines
 * already written, then each new one, then a `complete` event once the run
 * has finished. The response is returned as it arrives, for the caller to
 * read; aborting `signal` closes it.
 */
export async function streamExecutionLogs(executionId: string, signal?: AbortSignal): Promise<Response> {
  let res: Response;
  try {
    res = await engineRequest(
      `/executions/${executionId}/logs/stream`,
      { signal, headers: { Accept: 'text/event-stream' } },
      connection.apiKey(),
    );
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new EngineUnreachableError(err);
  }
  if (!res.ok) {
    if (res.status === 401) connection.onUnauthorized?.();
    const body = await res.text().catch(() => '');
    throw new EngineError(res.status, body, res.statusText);
  }
  return res;
}

export interface JournalEntry {
  eventId: number;
  eventType: string;
  timestamp: string;
  payload: Record<string, unknown>;
  taskId: number;
}

export async function getExecutionJournal(
  executionId: string,
): Promise<JournalEntry[]> {
  const response = await gatewayFetch<{ entries: JournalEntry[]; total: number }>(
    `/executions/${executionId}/journal`,
  );
  return response.entries ?? [];
}

// ============================================================================
// Namespace API
// ============================================================================

export interface NamespaceInfo {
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

export async function listNamespaces(limit = 100, offset = 0): Promise<NamespaceInfo[]> {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  const response = await gatewayFetch<{ namespaces: NamespaceInfo[] }>(
    `/namespaces?${params}`,
  );
  return response.namespaces ?? [];
}

export async function getNamespace(name: string): Promise<NamespaceInfo> {
  return gatewayFetch(`/namespaces/${encodeURIComponent(name)}`);
}

export async function createNamespace(data: {
  name: string;
  description?: string;
  /** Leave out for the engine's own retention period. */
  retentionDays?: number;
  ownerEmail?: string;
}): Promise<NamespaceInfo> {
  return gatewayFetch('/namespaces', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function updateNamespace(
  name: string,
  /** retentionDays: left out keeps it; 0 returns to the engine's period. */
  data: { description?: string; retentionDays?: number },
): Promise<NamespaceInfo> {
  return gatewayFetch(`/namespaces/${encodeURIComponent(name)}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export async function deleteNamespace(name: string): Promise<void> {
  await gatewayFetch(`/namespaces/${encodeURIComponent(name)}`, {
    method: 'DELETE',
  });
}

export async function deprecateNamespace(name: string): Promise<void> {
  await gatewayFetch(`/namespaces/${encodeURIComponent(name)}/deprecate`, {
    method: 'POST',
  });
}

// ============================================================================
// Schedule API
// ============================================================================

export interface Schedule {
  id: string;
  name: string;
  description?: string;
  cronExpression: string;
  timezone: string;
  enabled: boolean;
  taskTemplate: Record<string, unknown>;
  maxInstances: number;
  overlapPolicy: string;
  timeoutSeconds?: number;
  startDate?: string;
  endDate?: string;
  maxRuns?: number;
  status: string;
  nextRunAt?: string;
  lastRunAt?: string;
  runCount: number;
  successCount: number;
  failureCount: number;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export async function listSchedules(limit = 100, offset = 0): Promise<{ schedules: Schedule[]; total: number }> {
  return gatewayFetch(`/schedules?limit=${limit}&offset=${offset}`);
}

export async function getSchedule(id: string): Promise<Schedule> {
  return gatewayFetch(`/schedules/${encodeURIComponent(id)}`);
}

export async function createSchedule(data: {
  name: string;
  description?: string;
  cronExpression: string;
  timezone?: string;
  taskTemplate: { workflowType: string; taskQueue?: string; namespace?: string; input?: unknown };
  maxInstances?: number;
  overlapPolicy?: string;
}): Promise<Schedule> {
  return gatewayFetch('/schedules', { method: 'POST', body: JSON.stringify(data) });
}

export async function pauseSchedule(id: string): Promise<void> {
  await gatewayFetch(`/schedules/${encodeURIComponent(id)}/pause`, { method: 'POST' });
}

export async function resumeSchedule(id: string): Promise<void> {
  await gatewayFetch(`/schedules/${encodeURIComponent(id)}/resume`, { method: 'POST' });
}

export async function deleteSchedule(id: string): Promise<void> {
  await gatewayFetch(`/schedules/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export interface ScheduleExecution {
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

export async function listScheduleExecutions(
  scheduleId: string,
  limit = 20,
  offset = 0,
): Promise<{ executions: ScheduleExecution[]; count: number }> {
  return gatewayFetch(`/schedules/${encodeURIComponent(scheduleId)}/executions?limit=${limit}&offset=${offset}`);
}

// ============================================================================
// Batch Operations API
// ============================================================================

export interface BatchOperation {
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
  eventName?: string;
  resetEventId?: number;
  resetReason?: string;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
}

export async function listBatchOperations(limit = 50, offset = 0, status?: string): Promise<{ batchOperations: BatchOperation[]; total: number }> {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  if (status) params.set('status', status);
  return gatewayFetch(`/batch-operations?${params}`);
}

export async function createBatchOperation(data: {
  operationType: string;
  namespace: string;
  filterStatus?: string;
  filterWorkflowType?: string;
  rateLimitPerSecond?: number;
  eventName?: string;
  eventPayload?: unknown;
  resetEventId?: number;
  resetReason?: string;
}): Promise<BatchOperation> {
  return gatewayFetch('/batch-operations', { method: 'POST', body: JSON.stringify(data) });
}

export async function terminateBatchOperation(id: string): Promise<BatchOperation> {
  return gatewayFetch(`/batch-operations/${encodeURIComponent(id)}/terminate`, { method: 'POST' });
}

// ============================================================================
// Workers API
// ============================================================================

export interface WorkerInfo {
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

/** Polling is the supported transport; the stream is experimental */
export type WorkerTransport = 'poll' | 'stream';

export interface SystemInfo {
  name: string;
  /** The engine's own version, e.g. "0.7.5" */
  version: string;
  uptime_seconds: number;
}

export async function getSystemInfo(): Promise<SystemInfo> {
  return gatewayFetch('/system/info');
}

/** One part of the engine and how it is, as /system/status reports it */
export interface SystemComponent {
  name: string;
  /** e.g. healthy, connected, degraded, unhealthy */
  status: string;
}

export interface SystemStatus {
  status: string;
  components: SystemComponent[];
}

export async function getSystemStatus(): Promise<SystemStatus> {
  return gatewayFetch('/system/status');
}

// ============================================================================
// API keys
// ============================================================================

/** What a key may do, as the engine names it (orcher_core::auth::Scope) */
export const API_KEY_SCOPES = [
  'workflows:read',
  'workflows:write',
  'workers:run',
  'namespaces:manage',
  'api-keys:manage',
] as const;

/** A key as the engine lists it: never the key itself, only its prefix */
export interface ApiKeyInfo {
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

export async function listApiKeys(): Promise<{ keys: ApiKeyInfo[]; total: number }> {
  return gatewayFetch('/api-keys');
}

/** Issue a key. The answer is the only time the engine gives out the key itself. */
export async function createApiKey(data: {
  name: string;
  description?: string;
  scopes: string[];
  expiresInDays?: number;
}): Promise<ApiKeyInfo & { key: string }> {
  return gatewayFetch('/api-keys', { method: 'POST', body: JSON.stringify(data) });
}

export async function revokeApiKey(id: string): Promise<void> {
  await gatewayFetch(`/api-keys/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function listWorkers(limit = 100, offset = 0): Promise<{ workers: WorkerInfo[]; total: number }> {
  return gatewayFetch(`/workers?limit=${limit}&offset=${offset}`);
}

// ── Releases ─────────────────────────────────────────────────────────────────

/** The release new runs on a task queue bind to */
export interface CurrentRelease {
  taskQueue: string;
  namespace: string;
  /** `null`: no policy, any release may take new work */
  currentVersionId: string | null;
}

/** A release with runs bound to it still open */
export interface WaitingRelease {
  versionId: string;
  waiting: number;
}

/** Where and why a run's history and a release's code disagree */
export interface ReleaseDivergence {
  kind: string;
  stepId: string;
  entryId: number;
  description: string;
  expected: string;
  actual: string;
}

/** One run a release check covers */
export interface ReleaseCheckRun {
  executionId: string;
  workflowId: string;
  workflowType: string;
  boundVersionId: string | null;
  /** `replays`, `diverged`, `failed`, `ended`, or `null` while not judged */
  verdict: string | null;
  oldBranchPatches: string[];
  /** For diverged: the divergence. For failed: `{ message }`. */
  detail: (Partial<ReleaseDivergence> & { message?: string }) | null;
  checkedEntryId: number | null;
  judgedAt: string | null;
}

/** What a release check found */
export interface ReleaseCheckReport {
  checkId: string;
  taskQueue: string;
  namespace: string;
  versionId: string;
  createdAt: string;
  /** Every run is judged */
  complete: boolean;
  /** Complete, and no run diverged or failed */
  safe: boolean;
  counts: { replays: number; diverged: number; failed: number; ended: number; pending: number };
  divergences: {
    workflowType: string;
    divergence: ReleaseDivergence;
    runs: number;
    exampleExecutionIds: string[];
  }[];
  oldBranches: { patchId: string; runs: number }[];
  runs: ReleaseCheckRun[];
}

function queuePath(taskQueue: string, rest: string, namespace: string): string {
  const params = new URLSearchParams({ namespace });
  return `/task-queues/${encodeURIComponent(taskQueue)}${rest}?${params}`;
}

export async function getCurrentRelease(taskQueue: string, namespace: string): Promise<CurrentRelease> {
  return gatewayFetch(queuePath(taskQueue, '/current-release', namespace));
}

export async function setCurrentRelease(
  taskQueue: string,
  namespace: string,
  versionId: string | null,
): Promise<CurrentRelease> {
  return gatewayFetch(queuePath(taskQueue, '/current-release', namespace), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ versionId }),
  });
}

/** What a rebind did */
export interface RebindResult {
  executionId: string;
  versionId: string | null;
  rebound: boolean;
}

/**
 * Bind a running execution to another release, or with `null` unbind it so any
 * release may take it. The engine answers 404 for a run that has finished.
 */
export async function rebindExecution(executionId: string, versionId: string | null): Promise<RebindResult> {
  return gatewayFetch(`/executions/${encodeURIComponent(executionId)}/rebind`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ versionId }),
  });
}

export async function listWaitingReleases(
  taskQueue: string,
  namespace: string,
): Promise<{ releases: WaitingRelease[] }> {
  return gatewayFetch(queuePath(taskQueue, '/releases', namespace));
}

export async function startReleaseCheck(
  taskQueue: string,
  namespace: string,
  versionId: string,
  sample?: number,
): Promise<{ checkId: string; runs: number }> {
  return gatewayFetch(
    queuePath(taskQueue, `/releases/${encodeURIComponent(versionId)}/checks`, namespace),
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sample ? { sample } : {}),
    },
  );
}

export async function getReleaseCheck(
  taskQueue: string,
  namespace: string,
  versionId: string,
): Promise<ReleaseCheckReport> {
  return gatewayFetch(
    queuePath(taskQueue, `/releases/${encodeURIComponent(versionId)}/check`, namespace),
  );
}
