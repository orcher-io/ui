'use client';

import { useState } from 'react';
import {
  AlertDialog,
  Button,
  Callout,
  Flex,
  Popover,
  RadioGroup,
  Text,
  TextField,
} from '@radix-ui/themes';
import { Pencil1Icon, ExclamationTriangleIcon } from '@radix-ui/react-icons';
import { apiUpdateNamespace, type NamespaceItem } from '../../../hooks/use-orcher-api';

/** The longest period the engine accepts, in days (about a hundred years). */
export const MAX_RETENTION_DAYS = 36_500;

type Choice = 'engine' | 'own';

/** Why the typed period can't be saved, or null when it can. */
export function retentionProblem(choice: Choice, text: string): string | null {
  if (choice === 'engine') return null;
  const days = Number(text);
  if (!text.trim() || !Number.isInteger(days)) return 'Enter a whole number of days.';
  if (days < 1) return 'Enter at least 1 day.';
  if (days > MAX_RETENTION_DAYS) return `Enter at most ${MAX_RETENTION_DAYS.toLocaleString('en-US')} days.`;
  return null;
}

/**
 * Whether saving could delete runs that are kept now. Only a longer period of
 * the namespace's own is known to be safe: the engine doesn't report the
 * length of its own period, so any move to or from it may be shorter.
 */
function mayDelete(current: number | undefined, next: number | undefined): boolean {
  if (current === next) return false;
  if (current !== undefined && next !== undefined) return next < current;
  return true;
}

function deleteWarning(name: string, current: number | undefined, next: number | undefined): string {
  if (next === undefined) {
    return `If the engine's own period is shorter than ${current} days, runs in ${name} that ended before it will be deleted at the next clean-up, with their history and tasks.`;
  }
  if (current === undefined) {
    return `If the engine's own period is longer, runs in ${name} that ended more than ${next} days ago will be deleted at the next clean-up, with their history and tasks.`;
  }
  return `Runs in ${name} that ended more than ${next} days ago will be deleted at the next clean-up, with their history and tasks. Today they are kept for ${current} days.`;
}

/** The Retention cell of a namespace row: shows the period and edits it in place. */
export function RetentionCell({
  namespace,
  onSaved,
}: {
  namespace: NamespaceItem;
  onSaved: () => void;
}) {
  const current = namespace.retentionDays || undefined;
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [choice, setChoice] = useState<Choice>(current ? 'own' : 'engine');
  const [text, setText] = useState(current ? String(current) : '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const problem = retentionProblem(choice, text);
  const next = choice === 'own' && !problem ? Number(text) : undefined;
  const shorter = !problem && mayDelete(current, next);

  const reset = () => {
    setChoice(current ? 'own' : 'engine');
    setText(current ? String(current) : '');
    setError(null);
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      // 0 returns the namespace to the engine's own period.
      await apiUpdateNamespace(namespace.name, { retentionDays: next ?? 0 });
      setConfirming(false);
      setOpen(false);
      onSaved();
    } catch (err: any) {
      setConfirming(false);
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const unchanged = current === next;

  return (
    <>
      <Popover.Root
        open={open}
        onOpenChange={(o) => {
          if (o) reset();
          setOpen(o);
        }}
      >
        <Popover.Trigger>
          <button
            type="button"
            className="orcher-cell-edit"
            aria-label={`Edit retention of ${namespace.name}`}
          >
            {current ? (
              <Text style={{ fontSize: 'inherit' }}>{current}d</Text>
            ) : (
              <Text color="gray" style={{ fontSize: 'inherit' }}>Engine default</Text>
            )}
            <Pencil1Icon width={11} height={11} aria-hidden />
          </button>
        </Popover.Trigger>
        <Popover.Content size="1" width="300px" aria-label={`Retention of ${namespace.name}`}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (problem || unchanged) return;
              if (shorter) setConfirming(true);
              else void save();
            }}
          >
            <Text as="div" size="2" weight="medium" mb="2">
              Keep ended runs in {namespace.name}
            </Text>
            <RadioGroup.Root
              size="1"
              value={choice}
              onValueChange={(v) => setChoice(v as Choice)}
              aria-label="Retention"
            >
              <RadioGroup.Item value="engine">Engine default</RadioGroup.Item>
              <RadioGroup.Item value="own">Its own period</RadioGroup.Item>
            </RadioGroup.Root>
            {choice === 'own' && (
              <Flex align="center" gap="2" mt="2" ml="5">
                <TextField.Root
                  size="1"
                  type="number"
                  min={1}
                  max={MAX_RETENTION_DAYS}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  aria-label="Days"
                  aria-invalid={!!problem}
                  style={{ width: 90 }}
                  autoFocus
                />
                <Text size="1" color="gray">days</Text>
              </Flex>
            )}
            {problem && text.trim() !== '' && (
              <Text as="div" size="1" color="red" mt="1" ml="5">{problem}</Text>
            )}
            <Text as="div" size="1" color="gray" mt="2">
              Ended runs, their history and their tasks are kept this long, then deleted.
            </Text>
            {shorter && !unchanged && (
              <Callout.Root size="1" color="amber" mt="2">
                <Callout.Icon><ExclamationTriangleIcon /></Callout.Icon>
                <Callout.Text>This may delete runs. You&apos;ll be asked to confirm.</Callout.Text>
              </Callout.Root>
            )}
            {error && <Text as="div" size="1" color="red" mt="2">{error}</Text>}
            <Flex gap="2" justify="end" mt="3">
              <Popover.Close>
                <Button size="1" type="button" variant="soft" color="gray">Cancel</Button>
              </Popover.Close>
              <Button size="1" type="submit" disabled={!!problem || unchanged || saving}>
                Save
              </Button>
            </Flex>
          </form>
        </Popover.Content>
      </Popover.Root>

      <AlertDialog.Root open={confirming} onOpenChange={setConfirming}>
        <AlertDialog.Content maxWidth="420px">
          <AlertDialog.Title size="3">Delete older runs in {namespace.name}?</AlertDialog.Title>
          <AlertDialog.Description size="2">
            {deleteWarning(namespace.name, current, next)} This can&apos;t be undone.
          </AlertDialog.Description>
          <Flex gap="2" justify="end" mt="4">
            <AlertDialog.Cancel>
              <Button size="1" variant="soft" color="gray">
                {current ? `Keep ${current} days` : 'Keep engine default'}
              </Button>
            </AlertDialog.Cancel>
            <Button size="1" color="red" onClick={() => void save()} disabled={saving}>
              Save and delete older runs
            </Button>
          </Flex>
        </AlertDialog.Content>
      </AlertDialog.Root>
    </>
  );
}
