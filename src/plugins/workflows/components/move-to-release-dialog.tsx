'use client';

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Box, Code, Flex, Text, TextField } from '@radix-ui/themes';
import { InfoCircledIcon } from '@radix-ui/react-icons';
import { GitBranch, Rocket, Shuffle, type LucideIcon } from 'lucide-react';
import { useToastActions } from '@orcher/workbench-ui';
import { apiFetch } from '@/lib/api-transport';
import { ConfirmDialog } from '../../../components/confirm-dialog';
import { IconTile } from '../../../components/icon-tile';
import { apiRebindWorkflow } from '../../../hooks/use-orcher-api';

type Choice = 'current' | 'other' | 'any';

interface MoveToReleaseDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  executionId: string;
  taskQueue: string;
  namespace: string;
  /** The release the run is bound to; `null` while unbound; `undefined` when the engine doesn't say */
  boundVersionId?: string | null;
  /** Called after the engine moved the run */
  onMoved: () => void;
}

/** The release new runs on the queue bind to, or `null` when the queue has none */
async function readCurrentRelease(taskQueue: string, namespace: string): Promise<string | null> {
  const query = new URLSearchParams({ namespace });
  const res = await apiFetch(`/api/task-queues/${encodeURIComponent(taskQueue)}/current-release?${query}`);
  if (!res.ok) return null;
  return (await res.json()).currentVersionId ?? null;
}

/** One choice: a square row with an icon tile, a name and what it does */
function Option({
  value,
  choice,
  onChoose,
  icon,
  color,
  title,
  disabled,
  children,
}: {
  value: Choice;
  choice: Choice;
  onChoose: (choice: Choice) => void;
  icon: LucideIcon;
  color: string;
  title: string;
  disabled?: boolean;
  children: ReactNode;
}) {
  const chosen = value === choice;
  const choose = () => !disabled && onChoose(value);
  return (
    <Flex
      role="radio"
      aria-checked={chosen}
      aria-disabled={disabled || undefined}
      aria-label={title}
      tabIndex={chosen ? 0 : -1}
      gap="3"
      align="start"
      onClick={choose}
      onKeyDown={(e: KeyboardEvent) => {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          choose();
        }
      }}
      style={{
        padding: '10px 12px',
        cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.5 : 1,
        background: chosen ? 'var(--gray-a3)' : 'transparent',
        boxShadow: chosen ? 'inset 2px 0 0 var(--gray-12)' : undefined,
        transition: 'background 0.1s',
      }}
    >
      <IconTile icon={icon} color={color} size={28} />
      <Box style={{ flex: 1, minWidth: 0 }}>
        <Text as="div" style={{ fontSize: 12, fontWeight: 500, color: 'var(--gray-12)' }}>
          {title}
        </Text>
        <Box style={{ fontSize: 12, color: 'var(--gray-10)', lineHeight: 1.45, marginTop: 2 }}>{children}</Box>
      </Box>
    </Flex>
  );
}

/**
 * Move a running run to another release, or let any release take it. For a run
 * stuck on a release whose workers are gone: the release it moves to replays
 * the run's history, so it must run code that matches it.
 */
export function MoveToReleaseDialog({
  open,
  onOpenChange,
  executionId,
  taskQueue,
  namespace,
  boundVersionId,
  onMoved,
}: MoveToReleaseDialogProps) {
  const [current, setCurrent] = useState<string | null>(null);
  const [choice, setChoice] = useState<Choice>('other');
  const [other, setOther] = useState('');
  const toast = useToastActions();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open || !taskQueue) return;
    setOther('');
    readCurrentRelease(taskQueue, namespace).then((version) => {
      setCurrent(version);
      // The queue's current release is where new runs go: the likeliest home
      setChoice(version && version !== boundVersionId ? 'current' : 'other');
    });
  }, [open, taskQueue, namespace, boundVersionId]);

  useEffect(() => {
    if (open && choice === 'other') input.current?.focus();
  }, [open, choice]);

  const target = choice === 'current' ? current : choice === 'other' ? other.trim() || null : null;
  const ready = choice === 'any' || Boolean(target);
  const unchanged = boundVersionId !== undefined && target === boundVersionId;

  const move = async () => {
    try {
      await apiRebindWorkflow(executionId, target);
      toast.success(target ? `Moved to release ${target}` : 'Any release may take the run now');
      onOpenChange(false);
      onMoved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'The run could not be moved');
    }
  };

  return (
    <ConfirmDialog
      open={open}
      onClose={() => onOpenChange(false)}
      onConfirm={move}
      title="Move to another release"
      message="Choose the release that takes this run's next steps"
      confirmLabel="Move run"
      confirmDisabled={!ready || unchanged}
      width={440}
    >
      <Flex direction="column" gap="3">
        <Flex align="center" gap="2" style={{ fontSize: 12, color: 'var(--gray-11)' }}>
          <Text style={{ color: 'var(--gray-9)' }}>Now</Text>
          {boundVersionId ? (
            <Code size="1" variant="soft" color="gray">{boundVersionId}</Code>
          ) : boundVersionId === null ? (
            <Text>not bound: any release may take it</Text>
          ) : (
            <Text>unknown on this engine</Text>
          )}
        </Flex>

        <Box role="radiogroup" aria-label="Release to move to" style={{ border: '1px solid var(--gray-a5)' }}>
          {current && (
            <Option
              value="current"
              choice={choice}
              onChoose={setChoice}
              icon={Rocket}
              color="green"
              title="Current release"
              disabled={current === boundVersionId}
            >
              <Code size="1" variant="ghost">{current}</Code>, where new runs on{' '}
              <Code size="1" variant="ghost">{taskQueue}</Code> go
            </Option>
          )}
          <Box style={{ borderTop: current ? '1px solid var(--gray-a4)' : undefined }}>
            <Option value="other" choice={choice} onChoose={setChoice} icon={GitBranch} color="blue" title="Another release">
              {choice === 'other' ? (
                <TextField.Root
                  ref={input}
                  size="1"
                  mt="1"
                  placeholder="Release name, e.g. build-42"
                  aria-label="Release name"
                  value={other}
                  onChange={(e) => setOther(e.target.value)}
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                  style={{ borderRadius: 0, fontFamily: 'var(--code-font-family)' }}
                />
              ) : (
                'A release you name, such as one you are about to start'
              )}
            </Option>
          </Box>
          <Box style={{ borderTop: '1px solid var(--gray-a4)' }}>
            <Option
              value="any"
              choice={choice}
              onChoose={setChoice}
              icon={Shuffle}
              color="gray"
              title="Any release"
              disabled={boundVersionId === null}
            >
              Unbind it: the next worker to take it binds it to its own release
            </Option>
          </Box>
        </Box>

        {unchanged && (
          <Text style={{ fontSize: 12, color: 'var(--gray-10)' }}>The run is already bound to that release.</Text>
        )}

        <Flex gap="2" align="start" style={{ fontSize: 12, color: 'var(--gray-10)', lineHeight: 1.45 }}>
          <InfoCircledIcon width={14} height={14} style={{ flexShrink: 0, marginTop: 2 }} />
          <Text>
            The release replays this run&apos;s history. If its code differs, its workers refuse the run. Check the
            release on the Releases page first.
          </Text>
        </Flex>
      </Flex>
    </ConfirmDialog>
  );
}
