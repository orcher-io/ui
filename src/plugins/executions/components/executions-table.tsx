'use client';

import { RunList } from '@/components/run-list';
import type { WorkflowListItem } from '../../../hooks/use-orcher-api';

interface ExecutionsTableProps {
  onSelectExecution: (workflow: WorkflowListItem) => void;
}

/** Every run, the same list as Workflows → All Workflows */
export function ExecutionsTable({ onSelectExecution }: ExecutionsTableProps) {
  return <RunList title="Executions" onSelect={onSelectExecution} />;
}
