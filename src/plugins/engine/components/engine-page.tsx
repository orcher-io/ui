'use client';

import { useState } from 'react';
import {
  Badge,
  Box,
  Button,
  Checkbox,
  Code,
  Dialog,
  Flex,
  Heading,
  Spinner,
  Table,
  Text,
  TextField,
} from '@radix-ui/themes';
import { useToastActions } from '@orcher/workbench-ui';
import { Copy, KeyRound, Plus, RefreshCw, ServerCog } from 'lucide-react';
import { IconTile } from '@/components/icon-tile';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { ViewError } from '@/components/view-error';
import { API_KEY_SCOPES } from '@/lib/gateway-client';
import {
  apiCreateApiKey,
  apiRevokeApiKey,
  useApiKeys,
  useEngineStatus,
  type ApiKeyItem,
} from '../../../hooks/use-orcher-api';

/** What each scope lets a key do, in the engine's words (orcher_core::auth::Scope) */
const SCOPE_HELP: Record<string, string> = {
  'workflows:read': 'Read runs, their journals and logs, and namespaces',
  'workflows:write': 'Start, signal, cancel, terminate and reset runs (includes read)',
  'workers:run': 'Run a worker: poll for and complete work, and heartbeat',
  'namespaces:manage': 'Create, change and delete namespaces',
  'api-keys:manage': 'Create, list and revoke API keys',
};

const HEALTHY = new Set(['healthy', 'connected', 'ok', 'up']);

function formatUptime(seconds?: number): string {
  if (seconds === undefined) return '—';
  const d = Math.floor(seconds / 86_400);
  const h = Math.floor((seconds % 86_400) / 3_600);
  const m = Math.floor((seconds % 3_600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  return `${m}m ${Math.floor(seconds % 60)}s`;
}

function formatWhen(iso?: string | null): string {
  if (!iso) return '—';
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? iso : at.toLocaleString();
}

function SectionTitle({ icon, color, title, action }: { icon: typeof ServerCog; color: string; title: string; action?: React.ReactNode }) {
  return (
    <Flex align="center" gap="2" mb="3" wrap="wrap">
      <IconTile icon={icon} color={color} size={24} />
      <Text weight="medium" style={{ fontSize: 13 }}>{title}</Text>
      <Box style={{ flex: 1 }} />
      {action}
    </Flex>
  );
}

function EngineSection() {
  const { engine, loading, failure, refresh } = useEngineStatus();
  return (
    <Box mb="6">
      <SectionTitle
        icon={ServerCog}
        color="blue"
        title="Status"
        action={
          <Button size="1" variant="ghost" color="gray" onClick={refresh} aria-label="Refresh the engine status">
            <RefreshCw size={12} />
          </Button>
        }
      />
      {failure ? (
        <ViewError error={failure} onRetry={refresh} />
      ) : loading && !engine ? (
        <Spinner size="1" />
      ) : engine ? (
        <Box style={{ border: '1px solid var(--gray-a5)' }}>
          <Box style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '6px 24px', padding: 12, fontSize: 12 }}>
            <Text color="gray">Version</Text>
            <Text style={{ fontFamily: 'monospace' }}>{engine.version ?? '—'}</Text>
            <Text color="gray">Up for</Text>
            <Text>{formatUptime(engine.uptimeSeconds)}</Text>
            <Text color="gray">Status</Text>
            <Flex>
              <Badge size="1" variant="soft" color={HEALTHY.has(engine.status ?? '') ? 'green' : 'red'}>
                {engine.status ?? 'unknown'}
              </Badge>
            </Flex>
          </Box>
          {engine.components.length > 0 && (
            <Flex role="list" aria-label="Engine components" gap="2" wrap="wrap" style={{ borderTop: '1px solid var(--gray-a4)', padding: 12 }}>
              {engine.components.map((c) => (
                <Flex
                  key={c.name}
                  role="listitem"
                  align="center"
                  gap="2"
                  style={{ padding: '4px 10px', boxShadow: 'inset 0 0 0 1px var(--gray-a5)', fontSize: 12 }}
                >
                  <Box
                    aria-hidden
                    style={{ width: 6, height: 6, borderRadius: '50%', background: HEALTHY.has(c.status) ? 'var(--green-9)' : 'var(--red-9)' }}
                  />
                  <Text>{c.name}</Text>
                  <Text color="gray">{c.status}</Text>
                </Flex>
              ))}
            </Flex>
          )}
        </Box>
      ) : null}
    </Box>
  );
}

/** The form for a new key, then the key itself, shown this once */
function NewKeyDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (open: boolean) => void; onCreated: () => void }) {
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<string[]>(['workflows:read']);
  const [expiresInDays, setExpiresInDays] = useState('90');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issued, setIssued] = useState<string | null>(null);
  const toast = useToastActions();

  const reset = () => {
    setName('');
    setScopes(['workflows:read']);
    setExpiresInDays('90');
    setError(null);
    setIssued(null);
  };

  const create = async () => {
    setCreating(true);
    setError(null);
    try {
      const days = expiresInDays.trim() ? Number(expiresInDays) : undefined;
      const created = await apiCreateApiKey({ name: name.trim(), scopes, expiresInDays: days });
      setIssued(created.key);
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  };

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) reset();
      }}
    >
      <Dialog.Content maxWidth="460px" style={{ borderRadius: 0 }}>
        <Dialog.Title size="3">{issued ? 'Your new API key' : 'New API key'}</Dialog.Title>
        {issued ? (
          <Flex direction="column" gap="3">
            <Text size="2" color="gray">
              Copy it now: the engine keeps only its prefix, so it can&apos;t be shown again.
            </Text>
            <Flex gap="2" align="center">
              <Code size="2" aria-label="The new key" style={{ flex: 1, wordBreak: 'break-all', padding: 8 }}>
                {issued}
              </Code>
              <Button
                variant="soft"
                onClick={() => {
                  navigator.clipboard.writeText(issued).then(
                    () => toast.success('Copied the key'),
                    () => toast.error("Couldn't copy: select the key and copy it"),
                  );
                }}
              >
                <Copy size={14} /> Copy
              </Button>
            </Flex>
            <Flex justify="end">
              <Dialog.Close>
                <Button>Done</Button>
              </Dialog.Close>
            </Flex>
          </Flex>
        ) : (
          <Flex direction="column" gap="3">
            <label>
              <Text size="2" weight="medium" as="div" mb="1">Name</Text>
              <TextField.Root placeholder="e.g. ci-deploy" value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <Box role="group" aria-label="Scopes">
              <Text size="2" weight="medium" as="div" mb="1">What it may do</Text>
              <Flex direction="column" gap="2">
                {API_KEY_SCOPES.map((scope) => (
                  <Text as="label" size="2" key={scope}>
                    <Flex gap="2" align="start">
                      <Checkbox
                        checked={scopes.includes(scope)}
                        onCheckedChange={(on) =>
                          setScopes((prev) => (on ? [...prev, scope] : prev.filter((s) => s !== scope)))
                        }
                      />
                      <Box>
                        <Code size="1" variant="ghost">{scope}</Code>
                        <Text as="div" size="1" color="gray">{SCOPE_HELP[scope]}</Text>
                      </Box>
                    </Flex>
                  </Text>
                ))}
              </Flex>
            </Box>
            <label>
              <Text size="2" weight="medium" as="div" mb="1">Expires after (days)</Text>
              <TextField.Root
                type="number"
                min="1"
                placeholder="Never, when empty"
                value={expiresInDays}
                onChange={(e) => setExpiresInDays(e.target.value)}
              />
            </label>
            {error && <Text size="2" color="red">{error}</Text>}
            <Flex gap="2" justify="end">
              <Dialog.Close>
                <Button variant="soft" color="gray">Cancel</Button>
              </Dialog.Close>
              <Button onClick={create} disabled={!name.trim() || scopes.length === 0 || creating}>
                {creating ? <Spinner size="1" /> : 'Create key'}
              </Button>
            </Flex>
          </Flex>
        )}
      </Dialog.Content>
    </Dialog.Root>
  );
}

function keyState(key: ApiKeyItem): { label: string; color: 'green' | 'gray' | 'red' } {
  if (key.revokedAt || !key.isActive) return { label: 'revoked', color: 'gray' };
  if (key.expiresAt && new Date(key.expiresAt).getTime() < Date.now()) return { label: 'expired', color: 'red' };
  return { label: 'active', color: 'green' };
}

function ApiKeysSection() {
  const { keys, loading, failure, refresh } = useApiKeys();
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<ApiKeyItem | null>(null);
  const toast = useToastActions();

  // An engine that identifies callers some other way manages its keys there
  const elsewhere = failure?.status === 404;
  const forbidden = failure?.status === 403;

  return (
    <Box>
      <SectionTitle
        icon={KeyRound}
        color="amber"
        title="Keys"
        action={
          !failure && (
            <Button size="1" onClick={() => setCreating(true)}>
              <Plus size={12} /> New key
            </Button>
          )
        }
      />
      {elsewhere ? (
        <Text size="2" color="gray">This engine manages its API keys outside the engine, so they aren&apos;t listed here.</Text>
      ) : forbidden ? (
        <Text size="2" color="gray">
          The key this dashboard uses can&apos;t manage API keys: that needs the <Code size="1">api-keys:manage</Code> scope.
        </Text>
      ) : failure ? (
        <ViewError error={failure} onRetry={refresh} />
      ) : loading && keys.length === 0 ? (
        <Spinner size="1" />
      ) : keys.length === 0 ? (
        <Text size="2" color="gray">No API keys yet. A key lets a worker, a client or this dashboard reach the engine.</Text>
      ) : (
        <Box role="region" aria-label="API keys" style={{ overflowX: 'auto' }}>
          <Table.Root variant="surface" size="1" className="orcher-compact-table">
            <Table.Header>
              <Table.Row>
                <Table.ColumnHeaderCell>Name</Table.ColumnHeaderCell>
                <Table.ColumnHeaderCell>Key</Table.ColumnHeaderCell>
                <Table.ColumnHeaderCell>Scopes</Table.ColumnHeaderCell>
                <Table.ColumnHeaderCell>Status</Table.ColumnHeaderCell>
                <Table.ColumnHeaderCell>Last used</Table.ColumnHeaderCell>
                <Table.ColumnHeaderCell>Expires</Table.ColumnHeaderCell>
                <Table.ColumnHeaderCell />
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {keys.map((key) => {
                const state = keyState(key);
                return (
                  <Table.Row key={key.id}>
                    <Table.Cell><Text weight="medium">{key.name}</Text></Table.Cell>
                    <Table.Cell><Code size="1" variant="ghost">{key.keyPrefix}…</Code></Table.Cell>
                    <Table.Cell>
                      <Flex gap="1">
                        {key.scopes.map((s) => (
                          <Badge key={s} size="1" variant="soft" color="gray">{s}</Badge>
                        ))}
                      </Flex>
                    </Table.Cell>
                    <Table.Cell><Badge size="1" variant="soft" color={state.color}>{state.label}</Badge></Table.Cell>
                    <Table.Cell><Text color="gray">{key.lastUsedAt ? formatWhen(key.lastUsedAt) : 'never'}</Text></Table.Cell>
                    <Table.Cell><Text color="gray">{key.expiresAt ? formatWhen(key.expiresAt) : 'never'}</Text></Table.Cell>
                    <Table.Cell justify="end">
                      {state.label !== 'revoked' && (
                        <Button size="1" variant="ghost" color="red" onClick={() => setRevoking(key)}>
                          Revoke
                        </Button>
                      )}
                    </Table.Cell>
                  </Table.Row>
                );
              })}
            </Table.Body>
          </Table.Root>
        </Box>
      )}

      <NewKeyDialog open={creating} onOpenChange={setCreating} onCreated={refresh} />
      <ConfirmDialog
        open={revoking !== null}
        onClose={() => setRevoking(null)}
        title="Revoke this API key?"
        message={`Anything using "${revoking?.name}" (${revoking?.keyPrefix}…) will be refused from now on. This can't be undone.`}
        confirmLabel="Revoke"
        variant="danger"
        onConfirm={async () => {
          if (!revoking) return;
          try {
            await apiRevokeApiKey(revoking.id);
            toast.success(`Revoked ${revoking.name}`);
            refresh();
          } catch (err) {
            toast.error(err instanceof Error ? err.message : String(err));
          } finally {
            setRevoking(null);
          }
        }}
      />
    </Box>
  );
}

function Page({ title, about, children }: { title: string; about: string; children: React.ReactNode }) {
  return (
    <Box style={{ height: '100%', overflowY: 'auto' }}>
      <Box p="4" style={{ maxWidth: 1000, margin: '0 auto' }}>
        <Flex direction="column" gap="1" mb="5">
          <Heading size="6">{title}</Heading>
          <Text size="2" color="gray">{about}</Text>
        </Flex>
        {children}
      </Box>
    </Box>
  );
}

/** The engine the dashboard talks to: its version and health */
export function EnginePage() {
  return (
    <Page title="Engine" about="The engine this dashboard is connected to">
      <EngineSection />
    </Page>
  );
}

/** The keys that reach the engine: create, list and revoke */
export function ApiKeysPage() {
  return (
    <Page title="API keys" about="Keys that let SDKs, workers and scripts reach the engine">
      <ApiKeysSection />
    </Page>
  );
}
