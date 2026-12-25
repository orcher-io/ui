'use client';

import { useState } from 'react';
import { SegmentedControl } from '@radix-ui/themes';
import { RunList } from '@/components/run-list';
import { WorkflowTimelines } from './workflow-timelines';
import type { WorkflowListItem } from '../../../hooks/use-orcher-api';

export type RunsView = 'list' | 'timeline';

const VIEW_KEY = 'orcher-workflows-view';

function storedView(): RunsView | null {
  try {
    const v = localStorage.getItem(VIEW_KEY);
    return v === 'list' || v === 'timeline' ? v : null;
  } catch {
    return null;
  }
}

/**
 * Workflows: every run, as a list or on a timeline. The choice is remembered;
 * `initialView` is for a link that names one, such as the old Timelines page.
 */
export function WorkflowsPage({
  onSelect,
  initialView,
}: {
  onSelect: (run: WorkflowListItem) => void;
  initialView?: RunsView;
}) {
  const [view, setView] = useState<RunsView>(() => initialView ?? storedView() ?? 'list');

  const choose = (v: string) => {
    const next = v === 'timeline' ? 'timeline' : 'list';
    setView(next);
    try { localStorage.setItem(VIEW_KEY, next); } catch { /* not kept */ }
  };

  const switcher = (
    <SegmentedControl.Root size="1" value={view} onValueChange={choose} aria-label="Show runs as">
      <SegmentedControl.Item value="list">List</SegmentedControl.Item>
      <SegmentedControl.Item value="timeline">Timeline</SegmentedControl.Item>
    </SegmentedControl.Root>
  );

  return view === 'timeline'
    ? <WorkflowTimelines title="Workflows" actions={switcher} onSelectWorkflow={onSelect} />
    : <RunList title="Workflows" actions={switcher} onSelect={onSelect} />;
}
