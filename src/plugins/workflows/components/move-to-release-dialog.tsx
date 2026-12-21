'use client';

import { useEffect, useState } from 'react';
import { Box, Button, Code, Dialog, Flex, RadioGroup, Text, TextField } from '@radix-ui/themes';
import { useToastActions } from '@orcher/workbench-ui';
import { apiFetch } from '@/lib/api-transport';
import { apiRebindWorkflow } from '../../../hooks/use-orcher-api';

type Choice = 'current' | 'any' | 'other';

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
  const [choice, setChoice] = useState<Choice>('any');
  const [other, setOther] = useState('');
  const [moving, setMoving] = useState(false);
  const toast = useToastActions();

  useEffect(() => {
    if (!open || !taskQueue) return;
    setOther('');
    readCurrentRelease(taskQueue, namespace).then((version) => {
      setCurrent(version);
      // The queue's current release is where new runs go: the likeliest home
      setChoice(version && version !== boundVersionId ? 'current' : 'other');
    });
  }, [open, taskQueue, namespace, boundVersionId]);

  const target = choice === 'current' ? current : choice === 'other' ? other.trim() || null : null;
  const ready = choice === 'any' || Boolean(target);
  const unchanged = boundVersionId !== undefined && target === boundVersionId;

  const move = async () => {
    setMoving(true);
    try {
      await apiRebindWorkflow(executionId, target);
      toast.success(target ? `Moved to release ${target}` : 'Any release may take the run now');
      onOpenChange(false);
      onMoved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'The run could not be moved');
    } finally {
      setMoving(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Content maxWidth="460px" style={{ borderRadius: 0 }}>
        <Dialog.Title size="3">Move to another release</Dialog.Title>
        <Dialog.Description size="2" color="gray" mb="3">
          {boundVersionId ? (
            <>
              Only workers of <Code>{boundVersionId}</Code> take this run&apos;s next steps.
            </>
          ) : boundVersionId === null ? (
            'Any release may take this run now.'
          ) : (
            'Choose which release takes this run’s next steps.'
          )}{' '}
          The release you choose replays the run&apos;s history, so its code must match it, or its workers refuse
          the run.
        </Dialog.Description>

        <RadioGroup.Root
          value={choice}
          onValueChange={(v) => setChoice(v as Choice)}
          aria-label="Release to move to"
        >
          <Flex direction="column" gap="2">
            {current && (
              <RadioGroup.Item value="current">
                The queue&apos;s current release <Code>{current}</Code>
              </RadioGroup.Item>
            )}
            <RadioGroup.Item value="other">Another release</RadioGroup.Item>
            {choice === 'other' && (
              <Box pl="5">
                <TextField.Root
                  size="1"
                  placeholder="Release, e.g. build-42"
                  aria-label="Release name"
                  value={other}
                  onChange={(e) => setOther(e.target.value)}
                  autoFocus
                />
              </Box>
            )}
            <RadioGroup.Item value="any">Any release (unbind)</RadioGroup.Item>
          </Flex>
        </RadioGroup.Root>

        {unchanged && (
          <Text as="p" size="1" color="gray" mt="2">
            The run is already bound to that release.
          </Text>
        )}

        <Text as="p" size="1" color="gray" mt="3">
          Not sure the code matches? Check the release on the Releases page first.
        </Text>

        <Flex gap="2" mt="4" justify="end">
          <Dialog.Close>
            <Button variant="soft" color="gray" size="1">
              Cancel
            </Button>
          </Dialog.Close>
          <Button size="1" onClick={move} disabled={!ready || unchanged || moving} loading={moving}>
            Move run
          </Button>
        </Flex>
      </Dialog.Content>
    </Dialog.Root>
  );
}
