/**
 * An engine that answers from a recording of a real one.
 *
 * A pull request's preview link is these static files and no engine: its
 * pages read what `scripts/preview/record.mjs` recorded while it walked the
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
    const recorded = recording.responses[recordingKey(method, url)] ?? closest(recording, method, url);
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
