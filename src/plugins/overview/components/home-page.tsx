'use client';

import { useEffect, useState } from 'react';
import { Flex, Spinner } from '@radix-ui/themes';
import { apiFetch } from '@/lib/api-transport';
import { WelcomePage } from '@/plugins/welcome';
import { WorkflowsOverview } from './workflows-overview';

/** How often an empty engine is asked again, so that Home moves on by itself */
const EMPTY_CHECK_MS = 5_000;

/**
 * Home: the setup guide while the engine holds no run, the overview once it
 * does. An engine that doesn't answer gets the overview, which says why.
 */
export function HomePage() {
  const [hasRuns, setHasRuns] = useState<boolean | null>(null);

  useEffect(() => {
    if (hasRuns) return;
    let stopped = false;
    const check = async () => {
      try {
        const res = await apiFetch('/api/workflows/counts');
        if (!res.ok) throw new Error(String(res.status));
        const total = (await res.json()).total ?? 0;
        if (!stopped) setHasRuns(total > 0);
      } catch {
        if (!stopped) setHasRuns(true);
      }
    };
    void check();
    const id = setInterval(check, EMPTY_CHECK_MS);
    return () => { stopped = true; clearInterval(id); };
  }, [hasRuns]);

  if (hasRuns === null) {
    return <Flex align="center" justify="center" style={{ height: '100%' }}><Spinner size="3" /></Flex>;
  }
  return hasRuns ? <WorkflowsOverview /> : <WelcomePage />;
}
