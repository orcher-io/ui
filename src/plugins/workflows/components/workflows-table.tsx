'use client';

import { RunList } from '@/components/run-list';
import type { WorkflowListItem } from '../../../hooks/use-orcher-api';

interface WorkflowsTableProps {
  onSelectWorkflow: (workflow: WorkflowListItem) => void;
}

/** Every run, the same list as the Executions view */
export function WorkflowsTable({ onSelectWorkflow }: WorkflowsTableProps) {
  return <RunList title="Workflows" onSelect={onSelectWorkflow} />;
}
