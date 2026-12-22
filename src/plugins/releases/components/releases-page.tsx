'use client';

import { useEffect, useState, type ReactNode } from 'react';
import {
  Badge,
  Box,
  Button,
  Callout,
  Code,
  Flex,
  Heading,
  ScrollArea,
  Spinner,
  Table,
  Text,
  TextField,
} from '@radix-ui/themes';
import {
  CheckCircledIcon,
  CrossCircledIcon,
  InfoCircledIcon,
  PlayIcon,
  ReloadIcon,
  RocketIcon,
} from '@radix-ui/react-icons';
import { useToastActions } from '@orcher/workbench-ui';
import {
  promotionBlockers,
  useQueueReleases,
  type ReleaseCheckReport,
  type ReleaseCheckRun,
} from '../../../hooks/use-orcher-api';
import { useGlobalNamespace } from '@/contexts/namespace-context';
import { useDrawer } from '@/contexts/drawer-context';
import { ViewError } from '@/components/view-error';
import { HelpTip } from '@/components/help-tip';
import { ConfirmDialog } from '@/components/confirm-dialog';

/** The queue and release last looked at, kept for the next visit */
const LAST_KEY = 'orcher-releases-last';

const VERDICT_COLORS: Record<string, 'green' | 'red' | 'orange' | 'gray' | 'amber'> = {
  replays: 'green',
  diverged: 'red',
  failed: 'orange',
  ended: 'gray',
  pending: 'amber',
};

function verdictOf(run: ReleaseCheckRun): string {
  return run.verdict ?? 'pending';
}

function timeAgo(dateStr?: string | null): string {
  if (!dateStr) return '—';
  const diff = Date.now() - new Date(dateStr).getTime();
  if (diff < 60_000) return `${Math.max(0, Math.floor(diff / 1000))}s ago`;
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return `${Math.floor(diff / 86_400_000)}d ago`;
}

function Section({ title, help, children }: { title: string; help?: string; children: ReactNode }) {
  return (
    <Flex direction="column" gap="2">
      <Flex align="center" gap="1">
        <Heading size="2">{title}</Heading>
        {help && <HelpTip content={help} alwaysVisible />}
      </Flex>
      {children}
    </Flex>
  );
}

function Counts({ check }: { check: ReleaseCheckReport }) {
  const { counts } = check;
  const items: [string, number][] = [
    ['replays', counts.replays],
    ['diverged', counts.diverged],
    ['failed', counts.failed],
    ['ended', counts.ended],
    ['pending', counts.pending],
  ];
  return (
    <Flex gap="2" wrap="wrap">
      {items.map(([name, n]) => (
        <Badge key={name} size="2" variant={n > 0 ? 'soft' : 'outline'} color={n > 0 ? VERDICT_COLORS[name] : 'gray'}>
          {n} {name}
        </Badge>
      ))}
    </Flex>
  );
}

function Result({ check }: { check: ReleaseCheckReport }) {
  const total = check.runs.length;
  if (!check.complete) {
    const judged = total - check.counts.pending;
    return (
      <Callout.Root color="amber" size="1">
        <Callout.Icon><Spinner /></Callout.Icon>
        <Callout.Text>
          {judged} of {total} runs judged. Workers of <Code>{check.versionId}</Code> answer the
          rest; they must be running, with an SDK that answers verify activations.
        </Callout.Text>
      </Callout.Root>
    );
  }
  if (check.safe) {
    return (
      <Callout.Root color="green" size="1">
        <Callout.Icon><CheckCircledIcon /></Callout.Icon>
        <Callout.Text>
          Safe: every open run replays on <Code>{check.versionId}</Code>
          {total === 0 ? ' (there were none on other releases)' : ''}.
        </Callout.Text>
      </Callout.Root>
    );
  }
  return (
    <Callout.Root color="red" size="1">
      <Callout.Icon><CrossCircledIcon /></Callout.Icon>
      <Callout.Text>
        Not safe: {check.counts.diverged} run(s) diverge and {check.counts.failed} could not be
        judged on <Code>{check.versionId}</Code>.
      </Callout.Text>
    </Callout.Root>
  );
}

function RunLink({ id, workflowType }: { id: string; workflowType: string }) {
  const { openDrawer } = useDrawer();
  return (
    <Text
      size="1"
      style={{ fontFamily: 'monospace', cursor: 'pointer', textDecoration: 'underline dotted' }}
      onClick={() => openDrawer({ executionId: id, workflowId: id, workflowType })}
    >
      {id.slice(0, 12)}
    </Text>
  );
}

function Divergences({ check }: { check: ReleaseCheckReport }) {
  if (check.divergences.length === 0) return null;
  return (
    <Section
      title="Where runs diverge"
      help="Runs whose history the new code does not replay, grouped by workflow type and the call they disagree at. Expected is what the history holds; actual is what the code did."
    >
      <Table.Root variant="surface" size="1" className="orcher-compact-table">
        <Table.Header>
          <Table.Row>
            <Table.ColumnHeaderCell>Workflow</Table.ColumnHeaderCell>
            <Table.ColumnHeaderCell>Runs</Table.ColumnHeaderCell>
            <Table.ColumnHeaderCell>Kind</Table.ColumnHeaderCell>
            <Table.ColumnHeaderCell>Step</Table.ColumnHeaderCell>
            <Table.ColumnHeaderCell>Expected</Table.ColumnHeaderCell>
            <Table.ColumnHeaderCell>Actual</Table.ColumnHeaderCell>
            <Table.ColumnHeaderCell>Why</Table.ColumnHeaderCell>
            <Table.ColumnHeaderCell>Examples</Table.ColumnHeaderCell>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {check.divergences.map((group, i) => (
            <Table.Row key={i}>
              <Table.Cell><Text weight="medium">{group.workflowType}</Text></Table.Cell>
              <Table.Cell>{group.runs}</Table.Cell>
              <Table.Cell>{group.divergence.kind || '—'}</Table.Cell>
              <Table.Cell><Code size="1">{group.divergence.stepId || '—'}</Code></Table.Cell>
              <Table.Cell><Code size="1" color="green">{group.divergence.expected || '—'}</Code></Table.Cell>
              <Table.Cell><Code size="1" color="red">{group.divergence.actual || '—'}</Code></Table.Cell>
              <Table.Cell><Text size="1" color="gray">{group.divergence.description || '—'}</Text></Table.Cell>
              <Table.Cell>
                <Flex gap="2" wrap="wrap">
                  {group.exampleExecutionIds.map((id) => (
                    <RunLink key={id} id={id} workflowType={group.workflowType} />
                  ))}
                </Flex>
              </Table.Cell>
            </Table.Row>
          ))}
        </Table.Body>
      </Table.Root>
    </Section>
  );
}

function OldBranches({ check }: { check: ReleaseCheckReport }) {
  if (check.oldBranches.length === 0) return null;
  return (
    <Section
      title="Old branches still taken"
      help="Patches the new code answers false for these runs: they started before the patch, so they take its old branch. Keep that code until they finish."
    >
      <Table.Root variant="surface" size="1" className="orcher-compact-table">
        <Table.Header>
          <Table.Row>
            <Table.ColumnHeaderCell>Patch</Table.ColumnHeaderCell>
            <Table.ColumnHeaderCell>Runs</Table.ColumnHeaderCell>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {check.oldBranches.map((patch) => (
            <Table.Row key={patch.patchId}>
              <Table.Cell><Code size="1">{patch.patchId}</Code></Table.Cell>
              <Table.Cell>{patch.runs}</Table.Cell>
            </Table.Row>
          ))}
        </Table.Body>
      </Table.Root>
    </Section>
  );
}

/** The most runs listed one by one */
const RUNS_SHOWN = 200;

function Runs({ check }: { check: ReleaseCheckReport }) {
  if (check.runs.length === 0) return null;
  const shown = check.runs.slice(0, RUNS_SHOWN);
  return (
    <Section title={`Runs checked (${check.runs.length})`}>
      <Table.Root variant="surface" size="1" className="orcher-compact-table">
        <Table.Header>
          <Table.Row>
            <Table.ColumnHeaderCell>Run</Table.ColumnHeaderCell>
            <Table.ColumnHeaderCell>Workflow</Table.ColumnHeaderCell>
            <Table.ColumnHeaderCell>Bound to</Table.ColumnHeaderCell>
            <Table.ColumnHeaderCell>Verdict</Table.ColumnHeaderCell>
            <Table.ColumnHeaderCell>Detail</Table.ColumnHeaderCell>
            <Table.ColumnHeaderCell>Judged</Table.ColumnHeaderCell>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {shown.map((run) => {
            const verdict = verdictOf(run);
            const detail =
              verdict === 'diverged'
                ? [run.detail?.kind, run.detail?.stepId].filter(Boolean).join(' at ') || run.detail?.description
                : verdict === 'failed'
                  ? run.detail?.message
                  : run.oldBranchPatches.length > 0
                    ? `old branch of ${run.oldBranchPatches.join(', ')}`
                    : undefined;
            return (
              <Table.Row key={run.executionId}>
                <Table.Cell><RunLink id={run.executionId} workflowType={run.workflowType} /></Table.Cell>
                <Table.Cell>{run.workflowType}</Table.Cell>
                <Table.Cell><Code size="1">{run.boundVersionId ?? '—'}</Code></Table.Cell>
                <Table.Cell>
                  <Badge size="1" variant="soft" color={VERDICT_COLORS[verdict] ?? 'gray'}>{verdict}</Badge>
                </Table.Cell>
                <Table.Cell><Text size="1" color="gray">{detail ?? '—'}</Text></Table.Cell>
                <Table.Cell><Text size="1" color="gray">{timeAgo(run.judgedAt)}</Text></Table.Cell>
              </Table.Row>
            );
          })}
        </Table.Body>
      </Table.Root>
      {check.runs.length > RUNS_SHOWN && (
        <Text size="1" color="gray">
          Showing {RUNS_SHOWN} of {check.runs.length}. The groups above cover every run.
        </Text>
      )}
    </Section>
  );
}

/**
 * A task queue's releases: which one takes new runs, which ones runs are
 * still bound to, and a check of a candidate release against the open runs,
 * before promoting it.
 */
export function ReleasesPage() {
  const { globalNamespace } = useGlobalNamespace();
  const namespace = globalNamespace && globalNamespace !== 'all' ? globalNamespace : 'default';
  const toast = useToastActions();

  const [queueInput, setQueueInput] = useState('');
  const [versionInput, setVersionInput] = useState('');
  const [sampleInput, setSampleInput] = useState('');
  const [selected, setSelected] = useState({ queue: '', version: '' });
  const [starting, setStarting] = useState(false);
  const [promoteOpen, setPromoteOpen] = useState(false);

  useEffect(() => {
    try {
      const last = JSON.parse(localStorage.getItem(LAST_KEY) ?? 'null');
      if (last?.queue) {
        setQueueInput(last.queue);
        setVersionInput(last.version ?? '');
        setSelected({ queue: last.queue, version: last.version ?? '' });
      }
    } catch { /* ignore */ }
  }, []);

  const releases = useQueueReleases(selected.queue, namespace, selected.version);
  const { check, current, waiting } = releases;

  const show = () => {
    const next = { queue: queueInput.trim(), version: versionInput.trim() };
    setSelected(next);
    try { localStorage.setItem(LAST_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  };

  const startCheck = async () => {
    setStarting(true);
    try {
      const sample = Number(sampleInput);
      await releases.startCheck(Number.isFinite(sample) && sample > 0 ? Math.floor(sample) : undefined);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setStarting(false);
    }
  };

  const promote = async () => {
    try {
      await releases.setCurrentRelease(selected.version);
      toast.success(`${selected.version} is the current release on ${selected.queue}: new runs bind to it`);
      releases.refresh();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setPromoteOpen(false);
    }
  };

  const blockers = selected.version ? promotionBlockers(selected.version, check) : [];
  const dirty = queueInput.trim() !== selected.queue || versionInput.trim() !== selected.version;

  if (releases.failure && !check && selected.queue) {
    return <ViewError error={releases.failure} onRetry={releases.refresh} />;
  }

  return (
    <Flex direction="column" style={{ height: '100%' }}>
      <Flex p="3" gap="3" align="center" wrap="wrap" style={{ borderBottom: '1px solid var(--gray-a5)', flexShrink: 0 }}>
        <Heading size="3">Releases</Heading>
        <HelpTip
          content="A run stays on the release (worker version) that started it. Check a new release against a queue's open runs before you make it the one new runs bind to."
          alwaysVisible
        />
        <Badge variant="soft" color="gray">{namespace}</Badge>
        <Box style={{ flex: 1 }} />
        <TextField.Root
          size="1"
          placeholder="Task queue"
          value={queueInput}
          onChange={(e) => setQueueInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') show(); }}
          style={{ width: 180 }}
        />
        <TextField.Root
          size="1"
          placeholder="Release (version id)"
          value={versionInput}
          onChange={(e) => setVersionInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') show(); }}
          style={{ width: 180 }}
        />
        <Button size="1" variant={dirty ? 'solid' : 'soft'} disabled={!queueInput.trim()} onClick={show}>
          Show
        </Button>
        <Button variant="ghost" size="2" onClick={releases.refresh} disabled={!selected.queue}>
          <ReloadIcon />
        </Button>
      </Flex>

      <ScrollArea style={{ flex: 1 }}>
        {!selected.queue ? (
          <Flex direction="column" align="center" justify="center" p="6" gap="2">
            <Text size="2" color="gray">Name a task queue, and the release you want to check</Text>
            <Text size="1" color="gray">
              The release is the version id your workers declare.
            </Text>
          </Flex>
        ) : (
          <Flex direction="column" gap="5" p="4" style={{ maxWidth: 1200 }}>
            <Section title={`Queue ${selected.queue}`}>
              <Flex gap="4" wrap="wrap" align="center">
                <Flex gap="2" align="center">
                  <Text size="2" color="gray">New runs bind to</Text>
                  {current ? <Badge size="2" color="blue">{current}</Badge> : <Text size="2">any release</Text>}
                </Flex>
                <Flex gap="2" align="center" wrap="wrap">
                  <Text size="2" color="gray">Open runs on</Text>
                  {waiting.length === 0 ? (
                    <Text size="2">no release</Text>
                  ) : (
                    waiting.map((r) => (
                      <Badge
                        key={r.versionId}
                        size="2"
                        variant="soft"
                        color="gray"
                        style={{ cursor: 'pointer' }}
                        title="Check this release"
                        onClick={() => {
                          setVersionInput(r.versionId);
                          setSelected({ queue: selected.queue, version: r.versionId });
                        }}
                      >
                        {r.versionId} · {r.waiting}
                      </Badge>
                    ))
                  )}
                </Flex>
              </Flex>
            </Section>

            {selected.version && (
              <Section
                title={`Release ${selected.version}`}
                help="A check sends each open run bound to another release to a worker of this one, which replays its history without running anything. Nothing moves while it runs."
              >
                <Flex gap="2" align="center" wrap="wrap">
                  <Button size="2" onClick={startCheck} disabled={starting}>
                    {starting ? <Spinner /> : <PlayIcon />} {check ? 'Check again' : 'Check'}
                  </Button>
                  <TextField.Root
                    size="2"
                    placeholder="All runs"
                    value={sampleInput}
                    onChange={(e) => setSampleInput(e.target.value.replace(/[^0-9]/g, ''))}
                    style={{ width: 110 }}
                    title="Check this many runs, picked at random"
                  />
                  <Box style={{ flex: 1 }} />
                  {current === selected.version ? (
                    <Badge size="2" color="blue">current release</Badge>
                  ) : (
                    <Button
                      size="2"
                      color={blockers.length > 0 ? 'gray' : 'green'}
                      variant={blockers.length > 0 ? 'soft' : 'solid'}
                      onClick={() => setPromoteOpen(true)}
                    >
                      <RocketIcon /> Promote
                    </Button>
                  )}
                </Flex>

                {check ? (
                  <Flex direction="column" gap="4" mt="2">
                    <Flex gap="3" align="center" wrap="wrap">
                      <Counts check={check} />
                      <Text size="1" color="gray">checked {timeAgo(check.createdAt)}</Text>
                    </Flex>
                    <Result check={check} />
                    <Divergences check={check} />
                    <OldBranches check={check} />
                    <Runs check={check} />
                  </Flex>
                ) : (
                  !releases.loading && (
                    <Callout.Root color="gray" size="1">
                      <Callout.Icon><InfoCircledIcon /></Callout.Icon>
                      <Callout.Text>
                        {selected.version} has not been checked on {selected.queue}.
                      </Callout.Text>
                    </Callout.Root>
                  )
                )}
              </Section>
            )}
          </Flex>
        )}
      </ScrollArea>

      <ConfirmDialog
        open={promoteOpen}
        onClose={() => setPromoteOpen(false)}
        onConfirm={promote}
        title={blockers.length > 0 ? 'Promote without a safe check?' : `Promote ${selected.version}?`}
        message={
          (blockers.length > 0 ? blockers.join(' ') + ' ' : '') +
          `New runs on ${selected.queue} will bind to ${selected.version}. Runs already bound to another release stay there.` +
          (check && check.oldBranches.length > 0
            ? ` Keep the old branches of ${check.oldBranches.map((p) => p.patchId).join(', ')} until their runs finish.`
            : '')
        }
        confirmLabel={blockers.length > 0 ? 'Promote anyway' : 'Promote'}
        variant={blockers.length > 0 ? 'danger' : 'default'}
      />
    </Flex>
  );
}
