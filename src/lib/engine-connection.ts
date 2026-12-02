'use client';

/**
 * Whether the dashboard can reach what answers its `/api/*` routes: the
 * engine, or the hosted console's server.
 *
 * Every request through `apiFetch` reports here, so the whole app learns at
 * once that the engine went away, instead of each tab finding out on its own.
 * While it is away this retries on a backoff, holds off while the browser tab
 * is hidden, and tries at once when the reader comes back to it. When a
 * request gets through, the views that asked to be told refresh.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { apiFetch } from './api-transport';
import { UNREACHABLE_STATUSES } from './api-error';

export interface ConnectionState {
  status: 'online' | 'offline';
  /** When the next automatic attempt is due; null while one runs, or none is planned */
  nextRetryAt: number | null;
  /** When the connection last came back; the banner says so for a moment */
  reconnectedAt: number | null;
}

let label = 'the engine';

/**
 * What the reader is told they cannot reach: "Can't reach <label>". The
 * standalone dashboard talks to the engine; an app that embeds these pages
 * behind its own server (the hosted console) names itself instead, e.g.
 * `setBackendLabel('Orcher')`. Set once, at startup.
 */
export function setBackendLabel(next: string): void {
  label = next;
}

/** The name set by setBackendLabel; "the engine" by default. */
export function backendLabel(): string {
  return label;
}

/** Seconds between attempts while the engine is away */
const BACKOFF_SECONDS = [2, 4, 8, 15, 30];
/** A light request every host answers */
const PROBE_PATH = '/api/workflows?limit=1';

let state: ConnectionState = { status: 'online', nextRetryAt: null, reconnectedAt: null };
let attempt = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();
const reconnectListeners = new Set<() => void>();

function set(next: Partial<ConnectionState>): void {
  state = { ...state, ...next };
  for (const l of listeners) l();
}

function clearTimer(): void {
  if (timer) clearTimeout(timer);
  timer = null;
}

function hidden(): boolean {
  return typeof document !== 'undefined' && document.visibilityState === 'hidden';
}

function schedule(): void {
  clearTimer();
  // A hidden tab waits; coming back to it tries at once (see below)
  if (hidden()) {
    set({ nextRetryAt: null });
    return;
  }
  const delay = BACKOFF_SECONDS[Math.min(attempt, BACKOFF_SECONDS.length - 1)] * 1000;
  attempt += 1;
  set({ nextRetryAt: Date.now() + delay });
  timer = setTimeout(() => void retryNow(), delay);
}

/** A response came back: its status says whether the engine was reached. */
export function reportResponse(status: number): void {
  if (UNREACHABLE_STATUSES.includes(status)) reportUnreachable();
  else reportReachable();
}

/** A request got no answer from the engine. */
export function reportUnreachable(): void {
  if (state.status === 'offline') return;
  attempt = 0;
  set({ status: 'offline', reconnectedAt: null });
  schedule();
}

function reportReachable(): void {
  if (state.status === 'online') return;
  clearTimer();
  attempt = 0;
  set({ status: 'online', nextRetryAt: null, reconnectedAt: Date.now() });
  for (const l of reconnectListeners) l();
}

let probing = false;

/** Try the engine now, rather than when the backoff says. */
export async function retryNow(): Promise<void> {
  if (probing) return;
  probing = true;
  clearTimer();
  set({ nextRetryAt: null });
  try {
    // apiFetch reports the outcome; a failure leaves us offline
    await apiFetch(PROBE_PATH).then((res) => res.body?.cancel()).catch(() => {});
  } finally {
    probing = false;
  }
  if (state.status === 'offline') schedule();
}

if (typeof document !== 'undefined') {
  const wake = () => {
    if (state.status === 'offline' && !hidden()) void retryNow();
  };
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('focus', wake);
  window.addEventListener('online', wake);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const serverState: ConnectionState = { status: 'online', nextRetryAt: null, reconnectedAt: null };

/** The connection, as the views and the banner read it. */
export function useEngineConnection(): ConnectionState {
  return useSyncExternalStore(subscribe, () => state, () => serverState);
}

/** Call `refresh` when the engine comes back after being away. */
export function useRefreshOnReconnect(refresh: () => void): void {
  useEffect(() => {
    reconnectListeners.add(refresh);
    return () => {
      reconnectListeners.delete(refresh);
    };
  }, [refresh]);
}

/** Seconds until the next automatic attempt, ticking while one is planned. */
export function useSecondsUntilRetry(nextRetryAt: number | null): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (nextRetryAt === null) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [nextRetryAt]);
  return nextRetryAt === null ? null : Math.max(0, Math.ceil((nextRetryAt - now) / 1000));
}
