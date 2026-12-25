import type { WorkerItem } from '../../../hooks/use-orcher-api';

/** Tasks the SDK registers for itself, not the user's code */
export const isInternalTask = (name: string) => name.startsWith('__orcher_');

/** Metadata keys the detail shows as rows of their own */
const SHOWN_KEYS = new Set(['identity', 'namespace', 'task_queue', 'sdk_metadata', 'transport']);

const size = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`);

/**
 * What a worker reported about itself, ready to show: its task queue,
 * namespace and SDK from the metadata an SDK worker registers with, the
 * workflow and task types it runs, and only the resources it reported.
 */
export function workerProfile(worker: WorkerItem) {
  const metadata = worker.metadata ?? {};
  const sdkMeta = metadata.sdk_metadata as { sdk?: string; sdk_version?: string } | undefined;

  const workflowTypes: string[] = [];
  const taskTypes: string[] = [];
  for (const cap of worker.capabilities ?? []) {
    if (cap.startsWith('workflow:')) workflowTypes.push(cap.slice('workflow:'.length));
    else if (cap.startsWith('task:') && !isInternalTask(cap.slice('task:'.length))) taskTypes.push(cap.slice('task:'.length));
  }

  // An SDK worker reports no address: the engine stores "unknown" and port 0
  const host = worker.hostAddress && worker.hostAddress !== 'unknown'
    ? `${worker.hostAddress}${worker.port ? `:${worker.port}` : ''}`
    : undefined;

  const resources: [string, string][] = [];
  if (worker.cpuCores != null) resources.push(['CPU cores', String(worker.cpuCores)]);
  if (worker.memoryMb != null) resources.push(['Memory', size(worker.memoryMb)]);
  if (worker.diskSpaceMb != null) resources.push(['Disk space', size(worker.diskSpaceMb)]);

  return {
    taskQueue: typeof metadata.task_queue === 'string' ? metadata.task_queue : undefined,
    namespace: typeof metadata.namespace === 'string' ? metadata.namespace : undefined,
    sdk: sdkMeta?.sdk ? [sdkMeta.sdk, sdkMeta.sdk_version].filter(Boolean).join(' ') : undefined,
    host,
    resources,
    workflowTypes,
    taskTypes,
    otherMetadata: Object.entries(metadata).filter(([key]) => !SHOWN_KEYS.has(key)),
  };
}
