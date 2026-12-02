/**
 * A failed `/api/*` request, as something to show the reader.
 *
 * Both hosts answer a failure as `{ error: { message, code?, suggestion?,
 * action?, detail? } }`: this dashboard's routes in the browser
 * (engine-routes.ts), and the hosted console's server routes. A plain
 * `{ error: "text" }` is read too, so a route that still answers that way
 * shows its sentence rather than "[object Object]".
 *
 * The fields match what ErrorBoundary reads, so an error from here renders
 * with its suggestion and code wherever it lands.
 */
export interface ApiError extends Error {
  /** The HTTP status; 0 when no response came back */
  status: number;
  code?: string;
  suggestion?: string;
  /** A recovery step the server names, such as `login` */
  actionType?: string;
  /** The underlying cause, for a bug report rather than the headline */
  detail?: string;
}

function make(
  status: number,
  message: string,
  fields: Pick<ApiError, 'code' | 'suggestion' | 'actionType' | 'detail'> = {},
): ApiError {
  const err = new Error(message) as ApiError;
  err.name = 'ApiError';
  err.status = status;
  Object.assign(err, fields);
  return err;
}

const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

/** The error a non-ok response carries. */
export async function apiError(res: Response): Promise<ApiError> {
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    // A proxy's HTML page, or nothing at all
  }
  const e = (body as { error?: unknown } | undefined)?.error;
  const fallback = `Request failed (${res.status}${res.statusText ? ` ${res.statusText}` : ''})`;

  if (typeof e === 'string') return make(res.status, e || fallback);
  if (e && typeof e === 'object') {
    const f = e as Record<string, unknown>;
    return make(res.status, str(f.message) ?? fallback, {
      code: str(f.code),
      suggestion: str(f.suggestion),
      actionType: str(f.action),
      detail: str(f.detail),
    });
  }
  return make(res.status, fallback);
}

/** Statuses a proxy or gateway answers with when what is behind it did not */
export const UNREACHABLE_STATUSES = [502, 503, 504];

/** Whether the request failed for want of a server to ask, rather than because the server said no */
export function isUnreachable(err: ApiError): boolean {
  return (
    err.status === 0 ||
    UNREACHABLE_STATUSES.includes(err.status) ||
    err.code === 'ENGINE_UNREACHABLE' ||
    err.code === 'NETWORK'
  );
}

/** Any failure from a request, as an ApiError: what `apiError` made, or a request that never got an answer. */
export function toApiError(err: unknown): ApiError {
  if (err instanceof Error && typeof (err as ApiError).status === 'number') return err as ApiError;
  // fetch rejects with a TypeError when no response came back
  if (err instanceof TypeError) {
    return make(0, "Can't reach the server.", {
      code: 'NETWORK',
      suggestion: 'Check your connection, then try again.',
      detail: err.message,
    });
  }
  return make(0, err instanceof Error && err.message ? err.message : 'Something went wrong.');
}
