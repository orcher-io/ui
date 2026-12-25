'use client';

import { useState, useEffect, type ReactNode } from 'react';
import { Box, Text, Flex, Badge, Button, TextField, Table, ScrollArea, Heading } from '@radix-ui/themes';
import { MagnifyingGlassIcon, ReloadIcon } from '@radix-ui/react-icons';
import { ViewError } from '@/components/view-error';
import { useWorkflowPage, useNamespaceList, resolveNamespace, type WorkflowListItem } from '../hooks/use-orcher-api';
import { useGlobalNamespace } from '../contexts/namespace-context';
import { useDrawer } from '../contexts/drawer-context';
import { getPageSize, getRefreshInterval } from '../hooks/use-settings';
import { SearchableSelect } from './searchable-select';
import { TableSkeleton } from './loading-skeleton';
import { BlockedBadge } from './blocked-run';

const PAGE_SIZE = getPageSize();
/** How long typing must pause before the search is sent */
const SEARCH_DELAY_MS = 300;

const STATUS_COLORS: Record<string, 'green' | 'red' | 'orange' | 'blue' | 'gray'> = {
  running: 'blue',
  waiting: 'blue',
  retrying: 'orange',
  queued: 'gray',
  timed_out: 'gray',
  completed: 'green',
  failed: 'red',
  canceled: 'orange',
  cancelled: 'orange',
  terminated: 'orange',
  reset: 'orange',
  pending: 'gray',
  unknown: 'gray',
};

const STATUS_OPTIONS = [
  { value: 'all', label: 'All Status' },
  { value: 'running', label: 'Running', color: 'blue' as const },
  { value: 'waiting', label: 'Waiting', color: 'blue' as const },
  { value: 'retrying', label: 'Retrying', color: 'orange' as const },
  { value: 'queued', label: 'Queued', color: 'gray' as const },
  { value: 'pending', label: 'Pending', color: 'gray' as const },
  { value: 'completed', label: 'Completed', color: 'green' as const },
  { value: 'failed', label: 'Failed', color: 'red' as const },
  { value: 'canceled', label: 'Canceled', color: 'orange' as const },
  { value: 'terminated', label: 'Terminated', color: 'orange' as const },
  { value: 'reset', label: 'Reset', color: 'orange' as const },
  { value: 'timed_out', label: 'Timed Out', color: 'gray' as const },
];

function timeAgo(dateStr?: string): string {
  if (!dateStr) return '—';
  const diff = Date.now() - new Date(dateStr).getTime();
  if (diff < 60_000) return `${Math.floor(diff / 1000)}s ago`;
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return `${Math.floor(diff / 86_400_000)}d ago`;
}

function duration(ms?: number): string {
  if (!ms || ms <= 0) return '—';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${(ms / 60_000).toFixed(1)}m`;
}

interface RunListProps {
  /** The heading above the list */
  title: string;
  /** Controls shown beside the heading, such as the List and Timeline switch */
  actions?: ReactNode;
  onSelect: (run: WorkflowListItem) => void;
}

/**
 * The list of runs, one page at a time. Filters, search and counts are the
 * engine's, so they cover every run, not only the ones on screen.
 */
export function RunList({ title, actions, onSelect }: RunListProps) {
  const [namespaceFilter, setNamespaceFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [live, setLive] = useState(() => getRefreshInterval() > 0);
  const { activeDrawerId } = useDrawer();
  const { namespaces } = useNamespaceList();
  const { globalNamespace } = useGlobalNamespace();

  // Ask the engine once typing pauses, not on every key
  useEffect(() => {
    const id = setTimeout(() => setQuery(search.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(id);
  }, [search]);

  const { workflows: runs, total, loading, failure, refresh } = useWorkflowPage({
    namespace: resolveNamespace(namespaceFilter, globalNamespace),
    status: statusFilter === 'all' ? undefined : statusFilter,
    search: query || undefined,
    page,
    pageSize: PAGE_SIZE,
  });

  useEffect(() => {
    if (!live) return;
    const id = setInterval(refresh, getRefreshInterval() || 10_000);
    return () => clearInterval(id);
  }, [live, refresh]);

  const filtering = statusFilter !== 'all' || query !== '';
  const totalPages = Math.ceil(total / PAGE_SIZE);

  return (
    <Flex direction="column" role="region" aria-label={title} style={{ height: '100%' }}>
      <Flex p="3" gap="3" align="center" wrap="wrap" style={{ borderBottom: '1px solid var(--gray-6)', flexShrink: 0 }}>
        <Flex align="center" gap="3" style={{ marginRight: 'auto' }}>
          <Heading size="3">{title}</Heading>
          {actions}
        </Flex>

        <SearchableSelect
          value={namespaceFilter}
          onChange={(v) => { setNamespaceFilter(v); setPage(0); }}
          placeholder="All Namespaces"
          searchPlaceholder="Search namespaces..."
          width={160}
          options={[
            { value: 'all', label: 'All Namespaces' },
            ...namespaces.filter((ns) => ns.status === 'active').map((ns) => ({ value: ns.name, label: ns.name })),
          ]}
        />
        <SearchableSelect
          value={statusFilter}
          onChange={(v) => { setStatusFilter(v); setPage(0); }}
          placeholder="All Status"
          searchPlaceholder="Search status..."
          width={140}
          options={STATUS_OPTIONS.map((opt) => ({
            value: opt.value,
            label: opt.label,
            render: opt.color ? <Badge size="1" variant="soft" color={opt.color}>{opt.label}</Badge> : undefined,
          }))}
        />
        <TextField.Root
          placeholder="Search by type or id..."
          aria-label="Search runs"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(0); }}
          style={{ width: 240 }}
          size="2"
        >
          <TextField.Slot>
            <MagnifyingGlassIcon />
          </TextField.Slot>
        </TextField.Root>
        <Button
          variant={live ? 'solid' : 'soft'}
          color="gray"
          size="1"
          onClick={() => setLive(!live)}
          title={live ? 'Refreshing on its own; click to stop' : 'Click to refresh on its own'}
        >
          {live ? 'Live' : 'Auto'}
        </Button>
        <Button variant="ghost" size="2" onClick={refresh} aria-label="Refresh">
          <ReloadIcon />
        </Button>
      </Flex>

      {loading && runs.length === 0 ? (
        <TableSkeleton rows={8} columns={7} />
      ) : failure && runs.length === 0 ? (
        <ViewError error={failure} onRetry={refresh} />
      ) : (
        <ScrollArea style={{ flex: 1 }}>
          <Box p="3">
            <Table.Root variant="surface" size="1" className="orcher-compact-table">
              <Table.Header>
                <Table.Row>
                  <Table.ColumnHeaderCell>Type</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>Workflow ID</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>Execution ID</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>Status</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>Task Queue</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>Started</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>Duration</Table.ColumnHeaderCell>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {runs.length === 0 ? (
                  <Table.Row>
                    <Table.Cell colSpan={7}>
                      <Flex justify="center" p="4">
                        <Text color="gray" size="2">
                          {filtering
                            ? 'No runs match the current filters.'
                            : 'No runs yet. Start a workflow to see it here.'}
                        </Text>
                      </Flex>
                    </Table.Cell>
                  </Table.Row>
                ) : (
                  runs.map((run) => (
                    <Table.Row
                      key={run.executionId}
                      style={{
                        cursor: 'pointer',
                        background: activeDrawerId === run.executionId ? 'var(--gray-a3)' : undefined,
                      }}
                      onClick={() => onSelect(run)}
                    >
                      <Table.Cell>
                        <Text weight="medium">{run.workflowType || '—'}</Text>
                      </Table.Cell>
                      <Table.Cell>
                        <Text style={{ fontFamily: 'monospace', fontSize: 'inherit' }} truncate>
                          {run.workflowId || '—'}
                        </Text>
                      </Table.Cell>
                      <Table.Cell>
                        <Text color="gray" style={{ fontFamily: 'monospace', fontSize: 'inherit' }} truncate>
                          {run.executionId.slice(0, 16)}...
                        </Text>
                      </Table.Cell>
                      <Table.Cell>
                        {run.refusal ? (
                          <BlockedBadge refusal={run.refusal} />
                        ) : (
                          <Badge color={STATUS_COLORS[run.status] ?? 'gray'} size="1" variant="soft">
                            {run.status}
                          </Badge>
                        )}
                      </Table.Cell>
                      <Table.Cell>
                        <Text size="2" color="gray">{run.taskQueue || '—'}</Text>
                      </Table.Cell>
                      <Table.Cell>
                        <Text size="2" color="gray">{timeAgo(run.startedAt)}</Text>
                      </Table.Cell>
                      <Table.Cell>
                        {run.status === 'running' ? (
                          <Badge color="blue" variant="outline" size="1">in progress</Badge>
                        ) : (
                          <Text size="2" color="gray">{duration(run.durationMs)}</Text>
                        )}
                      </Table.Cell>
                    </Table.Row>
                  ))
                )}
              </Table.Body>
            </Table.Root>
          </Box>

          <Flex p="3" justify="between" align="center" style={{ borderTop: '1px solid var(--gray-6)' }}>
            <Text size="1" color="gray">
              {total === 0
                ? '0 runs'
                : `${page * PAGE_SIZE + 1}–${Math.min((page + 1) * PAGE_SIZE, total)} of ${total.toLocaleString()} runs`}
            </Text>
            <Flex gap="2" align="center">
              <Button size="1" variant="ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>
                Previous
              </Button>
              <Text size="1" color="gray">{totalPages > 0 ? `${page + 1} / ${totalPages}` : '—'}</Text>
              <Button size="1" variant="ghost" disabled={page >= totalPages - 1} onClick={() => setPage(page + 1)}>
                Next
              </Button>
            </Flex>
          </Flex>
        </ScrollArea>
      )}
    </Flex>
  );
}
