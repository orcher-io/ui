/**
 * The dashboard's `/api/*` routes, answered in the browser.
 *
 * The data hooks speak to `/api/*` (see api-transport.ts). Hosted next to a
 * server, those paths are server routes; the standalone dashboard is static
 * files the engine serves, so the same routes run here instead, calling the
 * engine's REST API directly. Each keeps the response shape its server
 * counterpart had, which is what the hooks and components read.
 */
import {
  EngineError,
  EngineUnreachableError,
  cancelExecution,
  createBatchOperation,
  createNamespace,
  createSchedule,
  deleteNamespace,
  deleteSchedule,
  deprecateNamespace,
  countExecutions,
  getExecutionJournal,
  getExecutionPending,
  getTaskQueue,
  getExecutionLogs,
  streamExecutionLogs,
  getCurrentRelease,
  getExecutionStatus,
  getNamespace,
  getReleaseCheck,
  getSchedule,
  getSystemInfo,
  getSystemStatus,
  listApiKeys,
  createApiKey,
  revokeApiKey,
  listBatchOperations,
  listExecutions,
  listNamespaces,
  listScheduleExecutions,
  listSchedules,
  listWaitingReleases,
  listWorkers,
  pauseSchedule,
  rebindExecution,
  resetExecution,
  resumeSchedule,
  setCurrentRelease,
  startReleaseCheck,
  terminateBatchOperation,
  updateNamespace,
  engineAddress,
} from './gateway-client';

type Params = Record<string, string>;
type Handler = (request: Request, params: Params, url: URL) => Promise<Response>;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/**
 * A failure, answered as the hosted console's routes answer one:
 *
 *   { error: { message, code?, suggestion?, action?, detail? } }
 *
 * so the same hooks read both. What the engine said, it said with its own
 * status (a 404 is a 404, a 403 a 403). A 502 means the engine was not reached:
 * no response came back, or what came back was a proxy speaking for it, such
 * as `pnpm dev`'s answer while the engine is stopped. Anything else went wrong
 * here, in the dashboard, and says so rather than blaming the engine.
 */
function failure(err: unknown, fallback: string): Response {
  if (err instanceof EngineUnreachableError || (err instanceof EngineError && notTheEngine(err))) {
    return json(
      {
        error: {
          message: "Can't reach the engine.",
          code: 'ENGINE_UNREACHABLE',
          suggestion: 'It may be stopped or restarting. The dashboard keeps trying.',
          detail: err.message,
        },
      },
      502,
    );
  }
  if (err instanceof EngineError) {
    return json(
      {
        error: {
          message: err.message,
          code: err.code,
          suggestion: err.suggestion,
          action: err.actionType ?? (err.status === 401 ? 'login' : undefined),
        },
      },
      err.status,
    );
  }
  return json(
    { error: { message: fallback, detail: err instanceof Error ? err.message : String(err) } },
    500,
  );
}

/** A gateway status, or a server error the engine did not write itself */
function notTheEngine(err: EngineError): boolean {
  return [502, 503, 504].includes(err.status) || (err.status >= 500 && !err.structured);
}

function attempt(fallback: string, run: () => Promise<Response>): Promise<Response> {
  return run().catch((err) => failure(err, fallback));
}

const num = (url: URL, name: string, fallback: number) =>
  Number(url.searchParams.get(name) ?? String(fallback));

interface Route {
  method: string;
  pattern: RegExp;
  names: string[];
  handler: Handler;
}

const routes: Route[] = [];

function route(method: string, path: string, handler: Handler): void {
  const names: string[] = [];
  const pattern = new RegExp(
    '^' +
      path.replace(/:(\w+)/g, (_, name: string) => {
        names.push(name);
        return '([^/]+)';
      }) +
      '$',
  );
  routes.push({ method, pattern, names, handler });
}

// ── Workflows ────────────────────────────────────────────────────────────────

route('GET', '/api/workflows', (_req, _p, url) =>
  attempt('Failed to list workflows', async () => {
    const status = url.searchParams.get('status') ?? undefined;
    const result = await listExecutions({
      // The dashboard says "canceled"; the engine takes "cancelled"
      status: status === 'canceled' ? 'cancelled' : status,
      search: url.searchParams.get('search') ?? undefined,
      workflowName: url.searchParams.get('workflowName') ?? undefined,
      namespace: url.searchParams.get('namespace') ?? undefined,
      taskQueue: url.searchParams.get('taskQueue') ?? undefined,
      // The most the engine returns in one page; it lowers anything higher to this
      limit: num(url, 'limit', 1000),
      offset: num(url, 'offset', 0),
    });
    return json({
      workflows: (result.executions ?? []).map((exec) => ({
        executionId: exec.executionId,
        // The id the client chose; an engine that does not report it leaves it empty
        workflowId: exec.workflowId ?? '',
        workflowType: exec.workflowName,
        status: exec.status.toLowerCase(),
        startedAt: exec.submittedAt,
        completedAt: exec.completedAt,
        namespace: exec.namespace ?? '',
        taskQueue: exec.taskQueue ?? '',
        durationMs: exec.durationMs,
        refusal: exec.refusal,
      })),
      totalCount: result.total ?? 0,
    });
  }),
);

route('GET', '/api/workflows/counts', (_req, _p, url) =>
  attempt('Failed to count workflows', async () => {
    const counts = await countExecutions({
      namespace: url.searchParams.get('namespace') ?? undefined,
      taskQueue: url.searchParams.get('taskQueue') ?? undefined,
      since: url.searchParams.get('since') ?? undefined,
      byWorkflow: url.searchParams.get('groupBy') === 'workflow',
    });
    // As the dashboard names statuses: lower case, and "canceled"
    const dashboardStatuses = (stored: Record<string, number> = {}) => {
      const byStatus: Record<string, number> = {};
      for (const [status, n] of Object.entries(stored)) {
        const name = status.toLowerCase() === 'cancelled' ? 'canceled' : status.toLowerCase();
        byStatus[name] = (byStatus[name] ?? 0) + n;
      }
      return byStatus;
    };
    return json({
      total: counts.total ?? 0,
      byStatus: dashboardStatuses(counts.byStatus),
      ...(counts.byWorkflow
        ? {
            byWorkflow: Object.fromEntries(
              Object.entries(counts.byWorkflow).map(([type, c]) => [
                type,
                { total: c.total, byStatus: dashboardStatuses(c.byStatus) },
              ]),
            ),
          }
        : {}),
    });
  }),
);

route('GET', '/api/workflows/:id', (_req, { id }) =>
  attempt('Failed to get workflow status', async () => {
    const result = await getExecutionStatus(id);
    return json({
      executionId: result.executionId,
      workflowId: result.workflowId ?? '',
      status: result.status.toLowerCase(),
      workflowType: result.workflowName,
      // Older engines leave these out of the status
      taskQueue: result.taskQueue ?? '',
      namespace: result.namespace ?? '',
      startedAt: result.startedAt,
      completedAt: result.completedAt,
      error: result.error,
      refusal: result.refusal,
      boundVersionId: result.boundVersionId,
    });
  }),
);

// A finished run (404) and a bad release name (400) pass through as the engine said them
route('POST', '/api/workflows/:id/rebind', (req, { id }) =>
  attempt('Failed to move the run to another release', async () => {
    const body = await req.json().catch(() => ({}));
    return json(await rebindExecution(id, body.versionId ?? null));
  }),
);

route('GET', '/api/workflows/:id/pending', (_req, { id }) =>
  attempt('Failed to get what the run waits on', async () => {
    const pending = await getExecutionPending(id);
    return json({ timers: pending.timers ?? [], tasks: pending.tasks ?? [] });
  }),
);

route('GET', '/api/task-queues/:name', (_req, { name }, url) =>
  attempt('Failed to get the task queue', async () =>
    json(await getTaskQueue(decodeURIComponent(name), url.searchParams.get('namespace') || 'default')),
  ),
);

route('GET', '/api/workflows/:id/journal', (_req, { id }) =>
  attempt('Failed to get execution journal', async () =>
    json({ entries: await getExecutionJournal(id) }),
  ),
);

route('GET', '/api/workflows/:id/logs', (_req, { id }) =>
  attempt('Failed to get execution logs', async () => json({ logs: await getExecutionLogs(id) })),
);

// Passed through as the engine sends it: a stream of events, not one answer
route('GET', '/api/workflows/:id/logs/stream', (req, { id }) =>
  attempt('Failed to follow execution logs', async () => {
    const res = await streamExecutionLogs(id, req.signal);
    return new Response(res.body, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
    });
  }),
);

route('POST', '/api/workflows/:id/cancel', (req, { id }) =>
  attempt('Failed to cancel workflow', async () => {
    const body = await req.json().catch(() => ({}));
    return json(await cancelExecution(id, body.reason ?? ''));
  }),
);

// What the engine refuses, and why, passes through: a bad entry (400), an
// unknown execution (404), a run that may not be reset now (409)
route('POST', '/api/workflows/:id/reset', (req, { id }) =>
  attempt('Failed to reset workflow', async () => {
    const body = await req.json().catch(() => ({}));
    return json(await resetExecution(id, Number(body.target_event_id), body.reason ?? ''));
  }),
);

// ── Namespaces ───────────────────────────────────────────────────────────────

route('GET', '/api/namespaces', (_req, _p, url) =>
  attempt('Failed to list namespaces', async () =>
    json({ namespaces: await listNamespaces(num(url, 'limit', 100), num(url, 'offset', 0)) }),
  ),
);

route('POST', '/api/namespaces', (req) =>
  attempt('Failed to create namespace', async () => json(await createNamespace(await req.json()))),
);

route('GET', '/api/namespaces/:name', (_req, { name }) =>
  attempt('Failed to get namespace', async () => json(await getNamespace(name))),
);

route('PUT', '/api/namespaces/:name', (req, { name }) =>
  attempt('Failed to update namespace', async () => json(await updateNamespace(name, await req.json()))),
);

route('DELETE', '/api/namespaces/:name', (_req, { name }) =>
  attempt('Failed to delete namespace', async () => {
    await deleteNamespace(name);
    return json({ ok: true });
  }),
);

// POST on a namespace deprecates it
route('POST', '/api/namespaces/:name', (_req, { name }) =>
  attempt('Failed to deprecate namespace', async () => {
    await deprecateNamespace(name);
    return json({ ok: true });
  }),
);

// ── Schedules ────────────────────────────────────────────────────────────────

route('GET', '/api/schedules', (_req, _p, url) =>
  attempt('Failed to list schedules', async () =>
    json(await listSchedules(num(url, 'limit', 100), num(url, 'offset', 0))),
  ),
);

route('POST', '/api/schedules', (req) =>
  attempt('Failed to create schedule', async () => json(await createSchedule(await req.json()))),
);

route('GET', '/api/schedules/:id', (_req, { id }) =>
  attempt('Failed to get schedule', async () => json(await getSchedule(id))),
);

route('DELETE', '/api/schedules/:id', (_req, { id }) =>
  attempt('Failed to delete schedule', async () => {
    await deleteSchedule(id);
    return json({ ok: true });
  }),
);

// POST ?action=pause|resume
route('POST', '/api/schedules/:id', async (_req, { id }, url) => {
  const action = url.searchParams.get('action');
  if (action !== 'pause' && action !== 'resume') {
    return json({ error: 'Unknown action' }, 400);
  }
  return attempt(`Failed to ${action} schedule`, async () => {
    await (action === 'pause' ? pauseSchedule(id) : resumeSchedule(id));
    return json({ ok: true });
  });
});

route('GET', '/api/schedules/:id/executions', (_req, { id }, url) =>
  attempt('Failed to list schedule executions', async () =>
    json(await listScheduleExecutions(id, num(url, 'limit', 20), num(url, 'offset', 0))),
  ),
);

// ── Workers ──────────────────────────────────────────────────────────────────

route('GET', '/api/workers', (_req, _p, url) =>
  attempt('Failed to list workers', async () =>
    json(await listWorkers(num(url, 'limit', 500), num(url, 'offset', 0))),
  ),
);

// ── Batch operations ─────────────────────────────────────────────────────────

route('GET', '/api/batch-operations', (_req, _p, url) =>
  attempt('Failed to list batch operations', async () =>
    json(
      await listBatchOperations(
        num(url, 'limit', 50),
        num(url, 'offset', 0),
        url.searchParams.get('status') ?? undefined,
      ),
    ),
  ),
);

route('POST', '/api/batch-operations', (req) =>
  attempt('Failed to create batch operation', async () =>
    json(await createBatchOperation(await req.json())),
  ),
);

route('POST', '/api/batch-operations/:id/terminate', (_req, { id }) =>
  attempt('Failed to terminate batch operation', async () => json(await terminateBatchOperation(id))),
);

// ── Releases ─────────────────────────────────────────────────────────────────

const namespaceOf = (url: URL) => url.searchParams.get('namespace') || 'default';

route('GET', '/api/task-queues/:queue/current-release', (_req, { queue }, url) =>
  attempt('Failed to read the current release', async () =>
    json(await getCurrentRelease(queue, namespaceOf(url))),
  ),
);

route('PUT', '/api/task-queues/:queue/current-release', (req, { queue }, url) =>
  attempt('Failed to set the current release', async () => {
    const body = await req.json().catch(() => ({}));
    return json(await setCurrentRelease(queue, namespaceOf(url), body.versionId ?? null));
  }),
);

route('GET', '/api/task-queues/:queue/releases', (_req, { queue }, url) =>
  attempt('Failed to list releases', async () =>
    json(await listWaitingReleases(queue, namespaceOf(url))),
  ),
);

route('POST', '/api/task-queues/:queue/releases/:version/checks', (req, { queue, version }, url) =>
  attempt('Failed to start a release check', async () => {
    const body = await req.json().catch(() => ({}));
    return json(await startReleaseCheck(queue, namespaceOf(url), version, body.sample));
  }),
);

route('GET', '/api/task-queues/:queue/releases/:version/check', (_req, { queue, version }, url) =>
  attempt('Failed to read the release check', async () =>
    json(await getReleaseCheck(queue, namespaceOf(url), version)),
  ),
);

// ── Dashboard ────────────────────────────────────────────────────────────────

// Where the dashboard's engine is: the origin that served it
route('GET', '/api/config', async () =>
  json({ gatewayUrl: engineAddress() ?? (typeof window === 'undefined' ? '' : window.location.origin) }),
);

// The engine itself: its name and version
route('GET', '/api/system/info', () =>
  attempt('Failed to read the engine version', async () => json(await getSystemInfo())),
);

// How the engine's parts are: its API, database and orchestrator
route('GET', '/api/system/status', () =>
  attempt('Failed to read the engine status', async () => json(await getSystemStatus())),
);

// The engine's own API keys
route('GET', '/api/api-keys', () =>
  attempt('Failed to list API keys', async () => json(await listApiKeys())),
);

route('POST', '/api/api-keys', (req) =>
  attempt('Failed to create the API key', async () => json(await createApiKey(await req.json()), 201)),
);

route('DELETE', '/api/api-keys/:id', (_req, { id }) =>
  attempt('Failed to revoke the API key', async () => {
    await revokeApiKey(id);
    return json({ revoked: id });
  }),
);

/** Answer a dashboard `/api/*` request; 404 for a path no route claims. */
export async function handleApiRequest(request: Request): Promise<Response> {
  const url = new URL(request.url);
  for (const { method, pattern, names, handler } of routes) {
    if (method !== request.method) continue;
    const match = pattern.exec(url.pathname);
    if (!match) continue;
    const params: Params = {};
    names.forEach((name, i) => {
      params[name] = decodeURIComponent(match[i + 1]);
    });
    return handler(request, params, url);
  }
  return json({ error: `No route for ${request.method} ${url.pathname}` }, 404);
}
