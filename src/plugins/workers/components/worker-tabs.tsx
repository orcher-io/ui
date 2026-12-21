"use client";

import { useMemo, useState } from "react";
import { Badge, Box, Flex, Table, Text } from "@radix-ui/themes";
import {
  AlertTriangle,
  ListChecks,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import {
  useTaskQueue,
  useWorkflowCounts,
  useWorkflowPage,
  type WorkerItem,
  type WorkflowListItem,
} from "../../../hooks/use-orcher-api";
import { IconTile } from "@/components/icon-tile";
import { workerProfile } from "./worker-profile";

const PAGE_SIZE = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

const STATUS_COLOR: Record<
  string,
  "blue" | "green" | "red" | "orange" | "gray"
> = {
  running: "blue",
  completed: "green",
  failed: "red",
  canceled: "orange",
};

/** Filters on the Runs tab, besides the queue */
const RUN_FILTERS = [
  { status: undefined, label: "All" },
  { status: "running", label: "Running" },
  { status: "failed", label: "Failed" },
  { status: "completed", label: "Completed" },
] as const;

function timeAgo(dateStr?: string): string {
  if (!dateStr) return "—";
  const diff = Date.now() - new Date(dateStr).getTime();
  if (diff < 60_000) return `${Math.max(0, Math.floor(diff / 1000))}s ago`;
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return `${Math.floor(diff / 86_400_000)}d ago`;
}

/** A small pill that filters; square like the rest, tinted when on */
function Chip({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Box
      role="button"
      aria-pressed={on}
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onClick();
        }
      }}
      style={{
        padding: "2px 8px",
        fontSize: 11,
        cursor: "pointer",
        whiteSpace: "nowrap",
        background: on ? "var(--gray-a4)" : "transparent",
        color: on ? "var(--gray-12)" : "var(--gray-10)",
        boxShadow: "inset 0 0 0 1px var(--gray-a5)",
      }}
    >
      {children}
    </Box>
  );
}

function SectionTitle({
  icon,
  color,
  title,
  count,
}: {
  icon: LucideIcon;
  color: string;
  title: string;
  count: number;
}) {
  return (
    <Flex align="center" gap="2" mb="2">
      <IconTile icon={icon} color={color} size={20} />
      <Text style={{ fontSize: 11, color: "var(--gray-12)", fontWeight: 600 }}>
        {title}
      </Text>
      <Text style={{ fontSize: 11, color: "var(--gray-9)" }}>{count}</Text>
    </Flex>
  );
}

/** An orange note that something on the queue needs a look */
function Warning({ children }: { children: React.ReactNode }) {
  return (
    <Flex
      gap="2"
      align="start"
      mb="3"
      role="note"
      style={{
        borderLeft: "3px solid var(--orange-9)",
        background: "var(--orange-a2)",
        padding: "8px 12px",
      }}
    >
      <AlertTriangle
        size={14}
        aria-hidden
        style={{ color: "var(--orange-11)", flexShrink: 0, marginTop: 1 }}
      />
      <Text style={{ color: "var(--orange-11)", fontSize: 11 }}>
        {children}
      </Text>
    </Flex>
  );
}

/**
 * What a worker runs, and the runs on its queue: its workflow types with how
 * each is doing on the queue, its task types, and the queue's runs.
 */
export function WorkerTabs({
  worker,
  workers,
  onSelectWorkflow,
}: {
  worker: WorkerItem;
  /** Every worker, to tell what the others on this queue run */
  workers: WorkerItem[];
  onSelectWorkflow?: (wf: WorkflowListItem) => void;
}) {
  const profile = useMemo(() => workerProfile(worker), [worker]);
  const { taskQueue, namespace, workflowTypes, taskTypes } = profile;

  const [tab, setTab] = useState<"types" | "runs">("types");
  const [status, setStatus] = useState<string | undefined>(undefined);
  const [type, setType] = useState<string | undefined>(undefined);
  const [page, setPage] = useState(0);

  // The last day, to the minute, so the query stays the same while the drawer is open
  const since = useMemo(
    () =>
      new Date(
        Math.floor((Date.now() - DAY_MS) / 60_000) * 60_000,
      ).toISOString(),
    [],
  );
  const skip = !taskQueue;
  const { counts: open } = useWorkflowCounts(namespace, {
    taskQueue,
    byWorkflow: true,
    skip,
  });
  const { counts: lastDay } = useWorkflowCounts(namespace, {
    taskQueue,
    since,
    byWorkflow: true,
    skip,
  });
  const queue = useTaskQueue(taskQueue ?? "", namespace ?? "default", !skip);
  const runs = useWorkflowPage({
    namespace,
    taskQueue,
    status,
    workflowType: type,
    page,
    pageSize: PAGE_SIZE,
  });

  // Workflow types some worker on this queue registered
  const servedOnQueue = useMemo(() => {
    const served = new Set<string>();
    for (const w of workers) {
      const p = workerProfile(w);
      if (p.taskQueue === taskQueue && p.namespace === namespace)
        p.workflowTypes.forEach((t) => served.add(t));
    }
    return served;
  }, [workers, taskQueue, namespace]);

  // Types with open runs on the queue that no worker there runs: they won't start
  const unserved = Object.entries(open?.byWorkflow ?? {})
    .filter(([t, c]) => !servedOnQueue.has(t) && (c.byStatus.running ?? 0) > 0)
    .map(([t, c]) => [t, c.byStatus.running ?? 0] as const);

  const pollers = new Set(
    (queue.queue?.pollers ?? []).map((p) => p.workerInstanceId),
  ).size;

  // This worker's types, busiest on the queue in the last day first
  const rows = workflowTypes
    .map((t) => ({
      type: t,
      running: open?.byWorkflow?.[t]?.byStatus.running ?? 0,
      failed: lastDay?.byWorkflow?.[t]?.byStatus.failed ?? 0,
      completed: lastDay?.byWorkflow?.[t]?.byStatus.completed ?? 0,
      total: lastDay?.byWorkflow?.[t]?.total ?? 0,
    }))
    .sort(
      (a, b) =>
        b.total - a.total ||
        b.running - a.running ||
        a.type.localeCompare(b.type),
    );

  const showRuns = (workflowType?: string, runStatus?: string) => {
    setType(workflowType);
    setStatus(runStatus);
    setPage(0);
    setTab("runs");
  };

  const tabs = [
    {
      id: "types" as const,
      label: "Workflow and task types",
      count: workflowTypes.length + taskTypes.length,
    },
    {
      id: "runs" as const,
      label: "Runs",
      count: taskQueue ? open?.total : undefined,
    },
  ];
  const totalPages = Math.max(1, Math.ceil(runs.total / PAGE_SIZE));

  return (
    <Box>
      <Flex
        role="tablist"
        style={{ borderBottom: "1px solid var(--gray-a3)", marginBottom: 10 }}
      >
        {tabs.map((t) => (
          <Box
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            tabIndex={0}
            onClick={() => setTab(t.id)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setTab(t.id);
              }
            }}
            style={{
              padding: "6px 14px",
              cursor: "pointer",
              borderBottom:
                tab === t.id
                  ? "2px solid var(--gray-12)"
                  : "2px solid transparent",
              color: tab === t.id ? "var(--gray-12)" : "var(--gray-9)",
              fontSize: 12,
              fontWeight: tab === t.id ? 500 : 400,
              display: "flex",
              alignItems: "center",
              gap: 6,
            }}
          >
            {t.label}
            {t.count !== undefined && t.count > 0 && (
              <Badge
                size="1"
                variant="soft"
                color="gray"
                style={{ fontSize: 9 }}
              >
                {t.count.toLocaleString()}
              </Badge>
            )}
          </Box>
        ))}
      </Flex>

      {tab === "types" && (
        <Box>
          {unserved.map(([t, n]) => (
            <Warning key={t}>
              {n.toLocaleString()} open run{n === 1 ? "" : "s"} of <b>{t}</b> on{" "}
              <b>{taskQueue}</b>, but no worker on the queue runs {t}. They
              won&apos;t start until one does.
            </Warning>
          ))}
          {taskQueue && pollers === 1 && (
            <Warning>
              This is the only worker polling <b>{taskQueue}</b>. If it stops,
              every run on the queue waits.
            </Warning>
          )}

          <SectionTitle
            icon={Workflow}
            color="blue"
            title="Workflows"
            count={workflowTypes.length}
          />
          {workflowTypes.length === 0 ? (
            <Text
              as="p"
              mb="3"
              style={{ fontSize: 12, color: "var(--gray-8)" }}
            >
              No workflow types registered
            </Text>
          ) : (
            <Box mb="4">
              <Box role="region" aria-label="Workflow types">
                <Table.Root
                  variant="surface"
                  size="1"
                  className="orcher-compact-table"
                >
                  <Table.Header>
                    <Table.Row>
                      <Table.ColumnHeaderCell>Type</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell justify="end">
                        Running
                      </Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell justify="end">
                        Failed, 24h
                      </Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell justify="end">
                        Completed, 24h
                      </Table.ColumnHeaderCell>
                    </Table.Row>
                  </Table.Header>
                  <Table.Body>
                    {rows.map((r) => (
                      <Table.Row
                        key={r.type}
                        style={{ cursor: taskQueue ? "pointer" : "default" }}
                        onClick={() => taskQueue && showRuns(r.type)}
                        title={
                          taskQueue
                            ? `Show the runs of ${r.type} on ${taskQueue}`
                            : undefined
                        }
                      >
                        <Table.Cell>
                          <Text weight="medium">{r.type}</Text>
                        </Table.Cell>
                        <Table.Cell justify="end">
                          <Text color={r.running ? "blue" : "gray"}>
                            {r.running.toLocaleString()}
                          </Text>
                        </Table.Cell>
                        <Table.Cell justify="end">
                          {r.failed ? (
                            <Text
                              role="button"
                              tabIndex={0}
                              aria-label={`Show the failed runs of ${r.type}`}
                              color="red"
                              weight="medium"
                              style={{
                                textDecoration: "underline",
                                textUnderlineOffset: 2,
                                cursor: "pointer",
                              }}
                              onClick={(e) => {
                                e.stopPropagation();
                                showRuns(r.type, "failed");
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  showRuns(r.type, "failed");
                                }
                              }}
                            >
                              {r.failed.toLocaleString()}
                            </Text>
                          ) : (
                            <Text color="gray">0</Text>
                          )}
                        </Table.Cell>
                        <Table.Cell justify="end">
                          <Text color="gray">
                            {r.completed.toLocaleString()}
                          </Text>
                        </Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </Table.Root>
              </Box>
            </Box>
          )}

          <SectionTitle
            icon={ListChecks}
            color="violet"
            title="Tasks"
            count={taskTypes.length}
          />
          {taskTypes.length === 0 ? (
            <Text as="p" style={{ fontSize: 12, color: "var(--gray-8)" }}>
              No task types registered
            </Text>
          ) : (
            <Flex
              gap="1"
              wrap="wrap"
              mb="3"
              role="list"
              aria-label="Task types"
            >
              {[...taskTypes].sort().map((t) => (
                <Text
                  key={t}
                  role="listitem"
                  style={{
                    fontSize: 12,
                    padding: "3px 8px",
                    background: "var(--gray-a3)",
                    color: "var(--gray-12)",
                  }}
                >
                  {t}
                </Text>
              ))}
            </Flex>
          )}

          {worker.tags?.length > 0 && (
            <Flex gap="1" wrap="wrap" align="center" mt="2">
              <Text
                style={{ fontSize: 11, color: "var(--gray-9)", marginRight: 4 }}
              >
                Tags
              </Text>
              {worker.tags.map((tag) => (
                <Badge key={tag} size="1" variant="surface" color="gray">
                  {tag}
                </Badge>
              ))}
            </Flex>
          )}
        </Box>
      )}

      {tab === "runs" &&
        (!taskQueue ? (
          <Text style={{ fontSize: 12, color: "var(--gray-8)" }}>
            This worker did not report a task queue, so its runs can&apos;t be
            listed
          </Text>
        ) : (
          <Box>
            <Flex gap="1" align="center" wrap="wrap" mb="2">
              {RUN_FILTERS.map((f) => (
                <Chip
                  key={f.label}
                  on={status === f.status}
                  onClick={() => {
                    setStatus(f.status);
                    setPage(0);
                  }}
                >
                  {f.label}
                </Chip>
              ))}
              {type && (
                <Chip
                  on
                  onClick={() => {
                    setType(undefined);
                    setPage(0);
                  }}
                >
                  {type} ✕
                </Chip>
              )}
              <Text
                style={{
                  fontSize: 11,
                  color: "var(--gray-9)",
                  marginLeft: "auto",
                }}
              >
                on{" "}
                <Text
                  style={{ fontFamily: "monospace", color: "var(--gray-11)" }}
                >
                  {taskQueue}
                </Text>
                , newest first
              </Text>
            </Flex>
            {runs.total === 0 && !runs.loading ? (
              <Text style={{ fontSize: 12, color: "var(--gray-8)" }}>
                No runs match
              </Text>
            ) : (
              <Box role="region" aria-label="Runs on the queue">
                <Table.Root
                  variant="surface"
                  size="1"
                  className="orcher-compact-table"
                >
                  <Table.Header>
                    <Table.Row>
                      <Table.ColumnHeaderCell>Type</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell>
                        Workflow ID
                      </Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell>Status</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell>Started</Table.ColumnHeaderCell>
                    </Table.Row>
                  </Table.Header>
                  <Table.Body>
                    {runs.workflows.map((wf) => (
                      <Table.Row
                        key={wf.executionId}
                        style={{
                          cursor: onSelectWorkflow ? "pointer" : "default",
                        }}
                        onClick={() => onSelectWorkflow?.(wf)}
                      >
                        <Table.Cell>
                          <Text weight="medium">{wf.workflowType}</Text>
                        </Table.Cell>
                        <Table.Cell>
                          <Text
                            color="gray"
                            style={{ fontFamily: "monospace" }}
                          >
                            {wf.workflowId || `${wf.executionId.slice(0, 16)}…`}
                          </Text>
                        </Table.Cell>
                        <Table.Cell>
                          <Badge
                            size="1"
                            variant="soft"
                            color={STATUS_COLOR[wf.status] ?? "gray"}
                          >
                            {wf.status}
                          </Badge>
                        </Table.Cell>
                        <Table.Cell>
                          <Text color="gray">{timeAgo(wf.startedAt)}</Text>
                        </Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </Table.Root>
              </Box>
            )}
            {runs.total > 0 && (
              <Flex justify="between" align="center" mt="2">
                <Text style={{ fontSize: 11, color: "var(--gray-8)" }}>
                  {runs.total.toLocaleString()}{" "}
                  {runs.total === 1 ? "run" : "runs"}
                </Text>
                {runs.total > PAGE_SIZE && (
                  <Flex gap="1" align="center">
                    <Chip
                      on={false}
                      onClick={() => setPage(Math.max(0, page - 1))}
                    >
                      Prev
                    </Chip>
                    <Text style={{ fontSize: 11, color: "var(--gray-8)" }}>
                      {page + 1}/{totalPages}
                    </Text>
                    <Chip
                      on={false}
                      onClick={() =>
                        setPage(Math.min(totalPages - 1, page + 1))
                      }
                    >
                      Next
                    </Chip>
                  </Flex>
                )}
              </Flex>
            )}
          </Box>
        ))}
    </Box>
  );
}
