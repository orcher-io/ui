'use client';

import { ViewError } from '@/components/view-error';
import { useMemo } from 'react';
import { Box, Text, Flex, Badge, Heading, Card, ScrollArea, Spinner } from '@radix-ui/themes';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  Filler,
  Tooltip,
  Legend,
} from 'chart.js';
import type { Plugin, ScriptableContext } from 'chart.js';
import { Line, Bar } from 'react-chartjs-2';
import {
  useWorkflowList,
  useWorkflowCounts,
  useWorkflowPage,
  resolveNamespace,
  type WorkflowListItem,
} from '../../../hooks/use-orcher-api';
import { useGlobalNamespace } from '../../../contexts/namespace-context';
import { PartialListNotice } from '@/components/partial-list-notice';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Layers,
  ListChecks,
  LoaderCircle,
  TrendingUp,
  Timer,
  XCircle,
  type LucideIcon,
} from 'lucide-react';

// Register Chart.js components
ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  Filler,
  Tooltip,
  Legend,
);

// ============================================================================
// GLOBAL CHART.JS DEFAULTS
// ============================================================================

// Set once — applies to all charts on the page.
ChartJS.defaults.color = '#a1a1aa';
ChartJS.defaults.borderColor = '#27272a';
ChartJS.defaults.font.family = 'system-ui, -apple-system, sans-serif';
ChartJS.defaults.font.size = 11;
ChartJS.defaults.plugins.tooltip.backgroundColor = '#18181b';
ChartJS.defaults.plugins.tooltip.titleColor = '#a1a1aa';
ChartJS.defaults.plugins.tooltip.bodyColor = '#fafafa';
ChartJS.defaults.plugins.tooltip.borderColor = '#3f3f46';
ChartJS.defaults.plugins.tooltip.borderWidth = 1;
ChartJS.defaults.plugins.tooltip.cornerRadius = 0;
ChartJS.defaults.plugins.tooltip.padding = 10;
ChartJS.defaults.plugins.tooltip.displayColors = true;
ChartJS.defaults.plugins.tooltip.boxPadding = 4;
ChartJS.defaults.plugins.legend.labels.usePointStyle = true;
ChartJS.defaults.plugins.legend.labels.pointStyle = 'circle';
ChartJS.defaults.plugins.legend.labels.boxWidth = 8;
ChartJS.defaults.plugins.legend.labels.boxHeight = 8;
if (ChartJS.defaults.animation) ChartJS.defaults.animation.duration = 800;

// ============================================================================
// STAT CARD
// ============================================================================

function fmt(v: string | number): string {
  if (typeof v === 'number') return v.toLocaleString();
  return v;
}

/** The look every panel on the page shares: raised a little off the page */
const PANEL: React.CSSProperties = {
  background: 'var(--color-panel-solid)',
  border: 'none',
  boxShadow: '0 1px 2px var(--gray-a3), 0 4px 12px var(--gray-a2)',
};

/** A small rounded tile holding an icon, tinted in a Radix colour */
function IconTile({ icon: Icon, color, size = 28 }: { icon: LucideIcon; color: string; size?: number }) {
  return (
    <Flex
      align="center"
      justify="center"
      aria-hidden
      style={{
        width: size,
        height: size,
        flexShrink: 0,
        // Square is Orcher's shape for containers; small accents such as
        // icon tiles and bars are rounded
        borderRadius: 8,
        background: `var(--${color}-a3)`,
        color: `var(--${color}-11)`,
      }}
    >
      <Icon size={Math.round(size * 0.57)} strokeWidth={2} />
    </Flex>
  );
}

function StatCard({
  label,
  value,
  subtitle,
  icon,
  color,
}: {
  label: string;
  value: string | number;
  subtitle?: string;
  icon: LucideIcon;
  color: string;
}) {
  return (
    <Card style={{ ...PANEL, flex: 1, minWidth: 150, padding: '14px 16px' }}>
      <Flex align="start" justify="between" gap="3">
        <Flex direction="column" gap="1">
          <Text size="1" style={{ color: 'var(--gray-11)' }}>
            {label}
          </Text>
          <Text weight="bold" style={{ fontSize: 22, lineHeight: 1.15, color: 'var(--gray-12)', fontVariantNumeric: 'tabular-nums' }}>
            {fmt(value)}
          </Text>
          {subtitle && <Text size="1" style={{ color: 'var(--gray-10)' }}>{subtitle}</Text>}
        </Flex>
        <IconTile icon={icon} color={color} />
      </Flex>
    </Card>
  );
}

/** A panel's title row: an icon, the title, and anything to its right */
function PanelHeader({ icon, color, title, children }: { icon: LucideIcon; color: string; title: string; children?: React.ReactNode }) {
  return (
    <Flex align="center" justify="between" gap="3" mb="3">
      <Flex align="center" gap="2">
        <IconTile icon={icon} color={color} size={24} />
        <Text size="2" weight="medium">
          {title}
        </Text>
      </Flex>
      {children}
    </Flex>
  );
}

// ============================================================================
// DATA HELPERS
// ============================================================================

/** The headline numbers, from the engine's counts over every run */
function computeStats(byStatus: Record<string, number>, total: number) {
  const running = (byStatus.running ?? 0) + (byStatus.pending ?? 0);
  const completed = byStatus.completed ?? 0;
  const failed = byStatus.failed ?? 0;
  const successRate = completed + failed > 0 ? Math.round((completed / (completed + failed)) * 100) : 0;
  return { total, running, completed, failed, successRate };
}

/** The mean duration of the runs loaded, which may be only the latest ones */
function averageDuration(workflows: WorkflowListItem[]) {
  const durations = workflows.filter((w) => w.durationMs && w.durationMs > 0).map((w) => w.durationMs!);
  return durations.length > 0 ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : 0;
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  if (ms < 3_600_000) return `${(ms / 60_000).toFixed(1)}m`;
  return `${(ms / 3_600_000).toFixed(1)}h`;
}

/** Each status the dashboard shows, in this order, with its badge colour */
const STATUSES: { name: string; color: string }[] = [
  { name: 'running', color: 'blue' },
  { name: 'waiting', color: 'blue' },
  { name: 'pending', color: 'gray' },
  { name: 'queued', color: 'gray' },
  { name: 'retrying', color: 'orange' },
  { name: 'completed', color: 'green' },
  { name: 'failed', color: 'red' },
  { name: 'timed_out', color: 'red' },
  { name: 'canceled', color: 'orange' },
  { name: 'terminated', color: 'orange' },
  { name: 'reset', color: 'gray' },
  { name: 'restarted_fresh', color: 'gray' },
];

/** Status rows with at least one run, in STATUSES order, any other status after them */
function statusRows(byStatus: Record<string, number>) {
  const known = STATUSES.filter((s) => (byStatus[s.name] ?? 0) > 0).map((s) => ({ ...s, count: byStatus[s.name] }));
  const other = Object.entries(byStatus)
    .filter(([name, n]) => n > 0 && !STATUSES.some((s) => s.name === name))
    .map(([name, count]) => ({ name, color: 'gray', count }));
  return [...known, ...other];
}

/** A Radix colour step as the page's theme defines it, for the canvas, which can't read CSS variables */
function themeColor(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback;
  const root = document.querySelector('.radix-themes') ?? document.documentElement;
  return getComputedStyle(root).getPropertyValue(name).trim() || fallback;
}

/**
 * A vertical line through the hovered point, as stock charts draw, so the
 * reader can follow a moment across both lines. Drawn under the lines.
 */
function crosshair(color: string): Plugin<'line'> {
  return {
    id: 'crosshair',
    beforeDatasetsDraw(chart) {
      const active = chart.tooltip?.getActiveElements() ?? [];
      if (active.length === 0) return;
      const x = active[0].element.x;
      const { top, bottom } = chart.chartArea;
      const ctx = chart.ctx;
      ctx.save();
      ctx.beginPath();
      ctx.setLineDash([3, 3]);
      ctx.moveTo(x, top);
      ctx.lineTo(x, bottom);
      ctx.lineWidth = 1;
      ctx.strokeStyle = color;
      ctx.stroke();
      ctx.restore();
    },
  };
}

/** A fill that fades from `color` at the top of the plot to nothing at its base */
function fadeFill(color: string) {
  return ({ chart }: ScriptableContext<'line'>) => {
    const area = chart.chartArea;
    if (!area) return 'transparent';
    const gradient = chart.ctx.createLinearGradient(0, area.top, 0, area.bottom);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
    return gradient;
  };
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Bucket sizes to choose from, smallest first */
const STEPS = [MINUTE, 5 * MINUTE, 15 * MINUTE, HOUR, 6 * HOUR, DAY, 7 * DAY];
/** At most this many points on the chart */
const MAX_BUCKETS = 48;

const pad = (n: number) => n.toString().padStart(2, '0');

/**
 * Completed and failed runs over time, from the first run started to now, in
 * the smallest buckets that keep the chart to MAX_BUCKETS points. Every bucket
 * in the range is there, empty ones as zero, so there are at least two points
 * to draw a line between.
 */
function computeTimelineData(workflows: WorkflowListItem[], now = Date.now()) {
  const times = workflows
    .map((w) => (w.startedAt ? new Date(w.startedAt).getTime() : NaN))
    .filter((t) => !Number.isNaN(t));
  const empty = { labels: [] as string[], completed: [] as number[], failed: [] as number[] };
  if (times.length === 0) return empty;

  const first = Math.min(...times);
  const span = Math.max(now - first, 1);
  const step = STEPS.find((s) => span / s <= MAX_BUCKETS) ?? STEPS[STEPS.length - 1];
  const start = Math.floor(first / step) * step;
  const count = Math.max(Math.floor((now - start) / step) + 1, 2);

  const completed = new Array<number>(count).fill(0);
  const failed = new Array<number>(count).fill(0);
  for (const w of workflows) {
    const t = w.startedAt ? new Date(w.startedAt).getTime() : NaN;
    if (Number.isNaN(t)) continue;
    const at = Math.min(Math.max(Math.floor((t - start) / step), 0), count - 1);
    if (w.status === 'completed') completed[at]++;
    else if (w.status === 'failed') failed[at]++;
  }

  const spansDays = new Date(start).toDateString() !== new Date(start + (count - 1) * step).toDateString();
  const labels = Array.from({ length: count }, (_, i) => {
    const t = new Date(start + i * step);
    const day = `${pad(t.getMonth() + 1)}/${pad(t.getDate())}`;
    if (step >= DAY) return day;
    const time = `${pad(t.getHours())}:${pad(t.getMinutes())}`;
    return spansDays ? `${day} ${time}` : time;
  });

  return { labels, completed, failed };
}

function computeWorkflowTypeDist(workflows: WorkflowListItem[]) {
  const counts: Record<string, number> = {};
  for (const w of workflows) {
    const type = w.workflowType || 'unknown';
    counts[type] = (counts[type] ?? 0) + 1;
  }
  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20);
}

function timeAgo(dateStr?: string): string {
  if (!dateStr) return '\u2014';
  const diff = Date.now() - new Date(dateStr).getTime();
  if (diff < 60_000) return `${Math.floor(diff / 1000)}s ago`;
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return `${Math.floor(diff / 86_400_000)}d ago`;
}

// ============================================================================
// MAIN COMPONENT
// ============================================================================

export function WorkflowsOverview() {
  const { globalNamespace } = useGlobalNamespace();
  const { workflows, total, loading, failure, refresh } = useWorkflowList(
    resolveNamespace('all', globalNamespace),
  );

  const namespace = resolveNamespace('all', globalNamespace);
  // Counts and the latest failures come from the engine, over every run; the
  // charts below them from the runs loaded, which may be only the latest
  const { counts, refresh: refreshCounts } = useWorkflowCounts(namespace);
  const { workflows: recentFailures, refresh: refreshFailures } = useWorkflowPage({
    namespace,
    status: 'failed',
    page: 0,
    pageSize: 5,
  });

  const byStatus = useMemo(() => counts?.byStatus ?? {}, [counts]);
  const stats = useMemo(() => computeStats(byStatus, counts?.total ?? total), [byStatus, counts, total]);
  const avgDuration = useMemo(() => averageDuration(workflows), [workflows]);
  const statuses = useMemo(() => statusRows(byStatus), [byStatus]);
  const timeline = useMemo(() => computeTimelineData(workflows), [workflows]);
  const typeDist = useMemo(() => computeWorkflowTypeDist(workflows), [workflows]);

  if (loading) {
    return (
      <Flex align="center" justify="center" style={{ height: '100%' }}>
        <Spinner size="3" />
      </Flex>
    );
  }

  if (failure && workflows.length === 0) return <ViewError error={failure} onRetry={() => { refresh(); refreshCounts(); refreshFailures(); }} />;

  // ---- Chart.js data objects ----

  const green = themeColor('--green-9', '#30a46c');
  const red = themeColor('--red-9', '#e5484d');
  const muted = themeColor('--gray-10', '#8b8d98');
  const grid = themeColor('--gray-a3', 'rgba(0, 0, 0, 0.06)');
  const surface = themeColor('--color-panel-solid', '#ffffff');
  const point = (color: string) => ({
    pointRadius: 0,
    pointHitRadius: 10,
    pointHoverRadius: 5,
    pointHoverBackgroundColor: color,
    // A ring in the surface colour lifts the hovered point off the line
    pointHoverBorderColor: surface,
    pointHoverBorderWidth: 2,
  });
  const lineData = {
    labels: timeline.labels,
    datasets: [
      {
        label: 'Completed',
        data: timeline.completed,
        borderColor: green,
        // The area under the line fades out, as on a stock chart
        backgroundColor: fadeFill(themeColor('--green-a5', 'rgba(48, 164, 108, 0.3)')),
        fill: 'origin' as const,
        // Smooth like a stock chart. Monotone keeps the curve between each
        // pair of points, so it never shows a value that was not there
        // (such as a dip below zero).
        cubicInterpolationMode: 'monotone' as const,
        borderWidth: 2,
        ...point(green),
      },
      {
        label: 'Failed',
        data: timeline.failed,
        borderColor: red,
        backgroundColor: fadeFill(themeColor('--red-a4', 'rgba(229, 72, 77, 0.2)')),
        fill: 'origin' as const,
        cubicInterpolationMode: 'monotone' as const,
        borderWidth: 2,
        // Dashed as well as red, so the two lines differ without colour
        borderDash: [4, 3],
        ...point(red),
      },
    ],
  };

  const lineOptions = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index' as const, intersect: false },
    scales: {
      x: {
        grid: { display: false },
        border: { display: false },
        ticks: { maxRotation: 0, color: muted, font: { size: 10 }, maxTicksLimit: 8 },
      },
      y: {
        // The scale on the right, as stock charts put it
        position: 'right' as const,
        grid: { color: grid },
        border: { display: false },
        ticks: { color: muted, font: { size: 10 }, precision: 0, maxTicksLimit: 5 },
        beginAtZero: true,
      },
    },
    plugins: {
      legend: { position: 'bottom' as const },
      tooltip: { usePointStyle: true },
    },
  };
  const lineCrosshair = crosshair(muted);
  const windowCompleted = timeline.completed.reduce((a, b) => a + b, 0);
  const windowFailed = timeline.failed.reduce((a, b) => a + b, 0);

  const typeLabels = typeDist.map(([name]) => name);
  const typeValues = typeDist.map(([, count]) => count);

  const barData = {
    labels: typeLabels,
    datasets: [
      {
        label: 'Executions',
        data: typeValues,
        backgroundColor: themeColor('--violet-9', '#6e56cf'),
        // Rounded at the data end only, anchored square to the axis
        borderRadius: 4,
        borderSkipped: 'start' as const,
        maxBarThickness: 18,
        hoverBackgroundColor: themeColor('--violet-10', '#5b43bd'),
      },
    ],
  };

  const barOptions = {
    responsive: true,
    maintainAspectRatio: false,
    indexAxis: 'y' as const,
    scales: {
      x: {
        grid: { color: grid },
        border: { display: false },
        ticks: { precision: 0, color: muted, font: { size: 10 } },
        beginAtZero: true,
      },
      y: {
        grid: { display: false },
        border: { display: false },
        ticks: { color: muted },
      },
    },
    plugins: {
      legend: { display: false },
    },
  };

  return (
    <ScrollArea style={{ height: '100%' }}>
      <PartialListNotice shown={workflows.length} total={total} />
      <Box p="4" style={{ maxWidth: 1200, margin: '0 auto' }}>
        {/* Header */}
        <Flex align="center" justify="between" mb="4">
          <Flex direction="column" gap="1">
            <Heading size="6">Workflow overview</Heading>
            <Text size="2" color="gray">How your runs are doing, across every run the engine holds</Text>
          </Flex>
          <Badge variant="soft" color="gray" size="2">{stats.total.toLocaleString()} runs</Badge>
        </Flex>

        {/* KPI Cards */}
        <Flex gap="3" mb="5" wrap="wrap">
          <StatCard label="Total" value={stats.total} icon={Activity} color="gray" />
          <StatCard label="Running" value={stats.running} subtitle="Active now" icon={LoaderCircle} color="blue" />
          <StatCard label="Completed" value={stats.completed} icon={CheckCircle2} color="green" />
          <StatCard label="Failed" value={stats.failed} icon={XCircle} color="red" />
          <StatCard
            label="Success rate"
            value={`${stats.successRate}%`}
            subtitle={`${stats.completed} of ${stats.completed + stats.failed}`}
            icon={TrendingUp}
            color="teal"
          />
          <StatCard
            icon={Timer}
            color="amber"
            label="Avg duration"
            value={formatDuration(avgDuration)}
            subtitle={workflows.length < stats.total ? `latest ${workflows.length.toLocaleString()} runs` : undefined}
          />
        </Flex>

        {/* Charts Row */}
        <Flex gap="4" mb="5" wrap="wrap">
          {/* Executions Over Time */}
          <Card style={{ ...PANEL, flex: 2, minWidth: 400 }}>
            <Box p="4">
              <PanelHeader icon={Activity} color="green" title="Executions over time">
                {timeline.labels.length > 0 && (
                  <Text size="1" color="gray">
                    {windowCompleted} completed · {windowFailed} failed
                  </Text>
                )}
              </PanelHeader>
              <Box style={{ height: 220, position: 'relative' }}>
                <Line data={lineData} options={lineOptions} plugins={[lineCrosshair]} />
              </Box>
            </Box>
          </Card>

          {/* Status Distribution: every run, counted by the engine */}
          <Card style={{ ...PANEL, flex: 1, minWidth: 260 }}>
            <Box p="4">
              <PanelHeader icon={ListChecks} color="blue" title="Status distribution" />
              <Flex direction="column" gap="2" role="list" aria-label="Runs by status">
                {statuses.length === 0 ? (
                  <Text size="2" color="gray">No runs yet</Text>
                ) : (
                  statuses.map((row) => (
                    <Box key={row.name} role="listitem">
                      <Flex justify="between" align="baseline">
                        <Text size="2" style={{ color: 'var(--gray-12)' }}>
                          {row.name.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())}
                        </Text>
                        <Text size="2" style={{ color: 'var(--gray-11)', fontVariantNumeric: 'tabular-nums' }}>
                          {row.count.toLocaleString()}
                          <Text size="1" color="gray"> · {Math.round((row.count / Math.max(stats.total, 1)) * 100)}%</Text>
                        </Text>
                      </Flex>
                      <Box style={{ height: 4, marginTop: 4, background: 'var(--gray-a3)', borderRadius: 2 }}>
                        <Box
                          style={{
                            height: '100%',
                            width: `${(row.count / Math.max(stats.total, 1)) * 100}%`,
                            background: `var(--${row.color}-9)`,
                            borderRadius: 2,
                          }}
                        />
                      </Box>
                    </Box>
                  ))
                )}
              </Flex>
            </Box>
          </Card>
        </Flex>

        {/* Bottom Row */}
        <Flex gap="4" wrap="wrap">
          {/* Workflow Types — Horizontal Bar */}
          <Card style={{ ...PANEL, flex: 1, minWidth: 350 }}>
            <Box p="4">
              <PanelHeader icon={Layers} color="violet" title="Workflow types">
                <Badge variant="soft" color="gray">{typeDist.length}</Badge>
              </PanelHeader>
              <Box style={{ maxHeight: 280, overflowY: 'auto' }}>
                <Box style={{ height: Math.max(120, typeDist.length * 28), position: 'relative' }}>
                  <Bar data={barData} options={barOptions} />
                </Box>
              </Box>
            </Box>
          </Card>

          {/* Recent Failures */}
          <Card style={{ ...PANEL, flex: 1, minWidth: 350 }}>
            <Box p="4">
              <PanelHeader icon={AlertTriangle} color="red" title="Recent failures">
                <Badge variant="soft" color="red">{stats.failed}</Badge>
              </PanelHeader>
              {recentFailures.length === 0 ? (
                <Flex align="center" justify="center" py="6">
                  <Text size="2" color="gray">No recent failures</Text>
                </Flex>
              ) : (
                <Flex direction="column" gap="2">
                  {recentFailures.map((wf) => (
                    <Flex
                      key={wf.executionId}
                      align="center"
                      justify="between"
                      py="2"
                      px="2"
                      style={{
                        background: 'var(--gray-a2)',
                      }}
                    >
                      <Flex align="center" gap="3">
                      <XCircle size={16} aria-hidden style={{ color: 'var(--red-11)', flexShrink: 0 }} />
                      <Flex direction="column" gap="1">
                        <Text size="2" weight="medium" style={{ color: 'var(--gray-12)' }}>
                          {wf.workflowType}
                        </Text>
                        <Text size="1" color="gray" style={{ fontFamily: 'monospace' }}>
                          {wf.executionId.slice(0, 12)}…
                        </Text>
                      </Flex>
                      </Flex>
                      <Text size="1" color="gray">{timeAgo(wf.startedAt)}</Text>
                    </Flex>
                  ))}
                </Flex>
              )}
            </Box>
          </Card>
        </Flex>
      </Box>
    </ScrollArea>
  );
}
