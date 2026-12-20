'use client';

import { Badge, Box, Text, Tooltip } from '@radix-ui/themes';
import type { ActivationRefusal } from '@/lib/gateway-client';

/** What is wrong, in a few words: "non-deterministic: task type at task-0". */
export function refusalSummary(refusal: ActivationRefusal): string {
  const kind = refusal.divergence?.kind || 'non-determinism';
  let said = kind === 'non-determinism' ? 'non-deterministic' : `non-deterministic: ${kind}`;
  if (refusal.divergence?.stepId) said += ` at ${refusal.divergence.stepId}`;
  return said;
}

/** Where the code diverges: "step task-0 (journal entry 4), task type". */
export function divergenceAt(refusal: ActivationRefusal): string {
  const d = refusal.divergence;
  const parts: string[] = [];
  if (d?.stepId) parts.push(`step ${d.stepId}`);
  if (d?.entryId) parts.push(d.stepId ? `(journal entry ${d.entryId})` : `journal entry ${d.entryId}`);
  let at = parts.join(' ');
  if (d?.kind) at = at ? `${at}, ${d.kind}` : d.kind;
  return at;
}

function ago(iso?: string): string {
  if (!iso) return '—';
  const secs = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (secs < 60) return `${secs}s ago`;
  if (secs < 3600) return `${Math.floor(secs / 60)}m ago`;
  if (secs < 86400) return `${Math.floor(secs / 3600)}h ago`;
  return `${Math.floor(secs / 86400)}d ago`;
}

/** The badge a blocked run shows in a list, in place of its status. */
export function BlockedBadge({ refusal }: { refusal: ActivationRefusal }) {
  return (
    <Tooltip content={`Workers refuse this run: ${refusalSummary(refusal)}`}>
      <Badge color="red" size="1" variant="soft">
        blocked
      </Badge>
    </Tooltip>
  );
}

/**
 * The banner a blocked run shows under its header: where its code diverges
 * from the history, how long workers have refused it, and what unblocks it.
 */
export function BlockedBanner({ refusal }: { refusal: ActivationRefusal }) {
  const d = refusal.divergence;
  const at = divergenceAt(refusal);
  const by = refusal.versionId
    ? `${refusal.workerIdentity} (release ${refusal.versionId})`
    : refusal.workerIdentity;
  const row = (label: string, value?: string) =>
    value ? (
      <>
        <Text style={{ fontSize: 11, color: 'var(--red-9)' }}>{label}</Text>
        <Text style={{ fontSize: 12, color: 'var(--red-11)', fontFamily: label === 'History has' || label === 'Code issues' ? 'monospace' : undefined }}>
          {value}
        </Text>
      </>
    ) : null;
  return (
    <Box
      role="alert"
      style={{
        width: '100%',
        padding: '8px 12px',
        background: 'var(--red-a2)',
        borderLeft: '3px solid var(--red-9)',
      }}
    >
      <Text style={{ fontSize: 11, color: 'var(--red-9)', fontWeight: 500, display: 'block', marginBottom: 2 }}>
        Blocked: {refusalSummary(refusal)}
      </Text>
      <Text style={{ fontSize: 12, color: 'var(--red-11)', lineHeight: 1.4, display: 'block', marginBottom: 6 }}>
        Workers refuse this run: their code does not replay its history. It stays open and is retried until
        code that replays it takes it.
        {d?.description ? ` ${d.description}` : ''}
      </Text>
      <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '2px 12px' }}>
        {row('Diverges at', at)}
        {row('History has', d?.expected)}
        {row('Code issues', d?.actual)}
        {row(
          'Refused',
          `${refusal.attempts === 1 ? 'once' : `${refusal.attempts} times`}, first ${ago(refusal.firstRefusedAt)}, last ${ago(refusal.lastRefusedAt)}`,
        )}
        {row('Last by', by)}
      </div>
      <Text style={{ fontSize: 11, color: 'var(--red-11)', display: 'block', marginTop: 6 }}>
        To unblock it, run code that replays this history: roll back to the code that recorded it, or guard
        the change with <code>patched</code>. A release check shows which runs a release replays.
      </Text>
    </Box>
  );
}
