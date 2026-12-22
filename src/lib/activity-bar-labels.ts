'use client';

import { useCallback, useSyncExternalStore } from 'react';

/**
 * Whether the left bar shows each view's name beside its icon: a choice the
 * viewer makes in the settings menu, kept in this browser.
 */
const KEY = 'orcher-activity-bar-labels';
const listeners = new Set<() => void>();

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  // Another tab of the dashboard changed it
  const onStorage = (e: StorageEvent) => e.key === KEY && onChange();
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener('storage', onStorage);
  };
}

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === 'true';
  } catch {
    return false;
  }
}

export function useActivityBarLabels(): [boolean, (show: boolean) => void] {
  const show = useSyncExternalStore(subscribe, read, () => false);
  const setShow = useCallback((next: boolean) => {
    try {
      if (next) localStorage.setItem(KEY, 'true');
      else localStorage.removeItem(KEY);
    } catch {
      // Storage refused (private mode): the choice lasts until reload at most
    }
    listeners.forEach((listener) => listener());
  }, []);
  return [show, setShow];
}
