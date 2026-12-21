/**
 * An engine that answers from a recording of a real one.
 *
 * A pull request's preview link is these static files and no engine: its
 * pages read what `e2e/record.spec.ts` recorded while it walked the
 * dashboard against a real engine. Every request the dashboard makes still
 * goes through engine-routes.ts and gateway-client.ts, as it does against an
 * engine; only the engine's answers come from the recording.
 *
 * Times in the recording are moved forward by how long ago it was made, so a
 * run that started a minute before the recording started a minute ago now.
 * A request that would change something is refused with a message saying so:
 * there is no engine for it to reach.
 */

export interface RecordedResponse {
  status: number;
  /** The engine's response body, as text */
  body: string;
}

export interface Recording {
  /** When the recording was made (ISO 8601) */
  recordedAt: string;
  /** The engine's version, as `/system/info` gave it */
  engineVersion?: string;
  /** Keyed by method and path with its query, e.g. `GET /api/v1/executions?limit=50` */
  responses: Record<string, RecordedResponse>;
}

/** The key a request is recorded and looked up under */
export function recordingKey(method: string, url: URL): string {
  const query = [...url.searchParams.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
  return `${method.toUpperCase()} ${url.pathname}${query ? `?${query}` : ''}`;
}

const ISO_TIME = /"(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))"/g;

/** `body` with every timestamp in it moved forward by `shiftMs` */
function shiftTimes(body: string, shiftMs: number): string {
  if (shiftMs <= 0) return body;
  return body.replace(ISO_TIME, (whole, time: string) => {
    const at = Date.parse(time);
    return Number.isNaN(at) ? whole : `"${new Date(at + shiftMs).toISOString()}"`;
  });
}

/**
 * For a request asked with paging or filters that were not recorded, the
 * answer recorded for the same path with the most of its parameters and none
 * it lacks: a search that was not recorded gets the list it searches.
 */
function closest(recording: Recording, method: string, url: URL): RecordedResponse | undefined {
  const asked = new URLSearchParams(url.search);
  let best: { response: RecordedResponse; shared: number } | undefined;
  for (const [key, response] of Object.entries(recording.responses)) {
    const [path, query = ''] = key.split('?');
    if (path !== `${method} ${url.pathname}`) continue;
    const params = [...new URLSearchParams(query).entries()];
    if (!params.every(([k, v]) => asked.get(k) === v)) continue;
    if (!best || params.length > best.shared) best = { response, shared: params.length };
  }
  return best?.response;
}

interface RecordedExecution {
  executionId?: string;
  workflowId?: string;
  workflowName?: string;
  status?: string;
  namespace?: string;
  taskQueue?: string;
  submittedAt?: string;
}

/** The engine's most runs in one page, which the recording lists them all with */
const FULL_LIST = 'GET /api/v1/executions?limit=1000';

/**
 * A page of runs that was not recorded, cut from the recorded list of every
 * run with the engine's own filters: so a reviewer's search, status filter
 * or page finds what the engine would have found.
 */
function executionsPage(recording: Recording, url: URL): RecordedResponse | undefined {
  if (url.pathname !== '/api/v1/executions') return undefined;
  const all = allRuns(recording);
  if (!all) return undefined;
  const asked = url.searchParams;
  const status = asked.get('status')?.toLowerCase();
  const namespace = asked.get('namespace');
  const workflowName = asked.get('workflowName');
  const taskQueue = asked.get('taskQueue');
  const search = asked.get('search')?.toLowerCase();
  const matching = all.filter(
    (run) =>
      (!status || run.status?.toLowerCase() === status) &&
      (!namespace || run.namespace === namespace) &&
      (!workflowName || run.workflowName === workflowName) &&
      (!taskQueue || run.taskQueue === taskQueue) &&
      // As the engine searches: name, workflow id or execution id, ignoring case
      (!search ||
        [run.workflowName, run.workflowId, run.executionId].some((field) => field?.toLowerCase().includes(search))),
  );
  const offset = Number(asked.get('offset') ?? 0);
  const limit = Math.min(Number(asked.get('limit') ?? 1000), 1000);
  const executions = matching.slice(offset, offset + limit);
  return {
    status: 200,
    body: JSON.stringify({ executions, total: matching.length, count: executions.length, offset }),
  };
}

/** The recorded list of every run, or undefined when it was not recorded */
function allRuns(recording: Recording): RecordedExecution[] | undefined {
  const full = recording.responses[FULL_LIST];
  if (!full || full.status !== 200) return undefined;
  return JSON.parse(full.body).executions ?? [];
}

/** Counts by status, keyed as the engine keys them (`COMPLETED`, ...) */
function byStatus(runs: RecordedExecution[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const run of runs) {
    const status = (run.status ?? 'UNKNOWN').toUpperCase();
    counts[status] = (counts[status] ?? 0) + 1;
  }
  return counts;
}

/**
 * Run counts that were not recorded, counted from the recorded list of every
 * run with the engine's own filters. `since` is a time the page asked for
 * now, so each run's submit time is moved forward by `shiftMs` first, as the
 * page sees it.
 */
function executionCounts(recording: Recording, url: URL, shiftMs: number): RecordedResponse | undefined {
  if (url.pathname !== '/api/v1/executions/counts') return undefined;
  const all = allRuns(recording);
  if (!all) return undefined;
  const asked = url.searchParams;
  const namespace = asked.get('namespace');
  const taskQueue = asked.get('taskQueue');
  const since = asked.get('since') ? Date.parse(asked.get('since')!) : undefined;
  const matching = all.filter(
    (run) =>
      (!namespace || run.namespace === namespace) &&
      (!taskQueue || run.taskQueue === taskQueue) &&
      (since === undefined || Date.parse(run.submittedAt ?? '') + Math.max(shiftMs, 0) >= since),
  );
  const counts: {
    total: number;
    byStatus: Record<string, number>;
    byWorkflow?: Record<string, { total: number; byStatus: Record<string, number> }>;
  } = { total: matching.length, byStatus: byStatus(matching) };
  if (asked.get('groupBy') === 'workflow') {
    const groups = new Map<string, RecordedExecution[]>();
    for (const run of matching) {
      const name = run.workflowName ?? '';
      groups.set(name, [...(groups.get(name) ?? []), run]);
    }
    counts.byWorkflow = Object.fromEntries(
      [...groups].map(([name, runs]) => [name, { total: runs.length, byStatus: byStatus(runs) }]),
    );
  }
  return { status: 200, body: JSON.stringify(counts) };
}

function jsonResponse(status: number, value: unknown): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/**
 * A `fetch` for gateway-client.ts that answers from the recording at
 * `recordingUrl`, loaded on the first request.
 */
export function recordedEngine(recordingUrl: string): typeof fetch {
  let loaded: Promise<{ recording: Recording; shiftMs: number }> | null = null;
  const load = () =>
    (loaded ??= fetch(recordingUrl)
      .then((res) => {
        if (!res.ok) throw new Error(`The recording did not load (${res.status})`);
        return res.json() as Promise<Recording>;
      })
      .then((recording) => ({
        recording,
        shiftMs: Date.now() - Date.parse(recording.recordedAt),
      })));

  return async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const method = request.method.toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      return jsonResponse(405, {
        error: 'preview',
        message: 'This is a preview with recorded data: there is no engine for this action to reach.',
      });
    }
    const { recording, shiftMs } = await load();
    const recorded =
      recording.responses[recordingKey(method, url)] ??
      executionsPage(recording, url) ??
      executionCounts(recording, url, shiftMs) ??
      closest(recording, method, url);
    if (!recorded) {
      return jsonResponse(404, {
        error: 'not_recorded',
        message: 'This preview has no recorded answer for this request.',
      });
    }
    return new Response(shiftTimes(recorded.body, shiftMs), {
      status: recorded.status,
      headers: { 'Content-Type': 'application/json' },
    });
  };
}
