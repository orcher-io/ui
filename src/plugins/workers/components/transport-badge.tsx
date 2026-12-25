'use client';

import { Badge, Flex, Text, Tooltip } from '@radix-ui/themes';
import type { WorkerTransport } from '@/lib/gateway-client';

const EXPERIMENTAL_NOTE =
  'The worker stream is experimental: outside the stability promise, so it can change between releases. Polling is the supported transport.';

/** How a worker gets its work, with the stream marked as experimental */
export function TransportLabel({ transport }: { transport?: WorkerTransport }) {
  if (transport === 'stream') {
    return (
      <Flex align="center" gap="1" wrap="nowrap">
        <Text style={{ fontSize: 'inherit' }}>Stream</Text>
        <Tooltip content={EXPERIMENTAL_NOTE}>
          <Badge size="1" variant="outline" color="amber" tabIndex={0}>experimental</Badge>
        </Tooltip>
      </Flex>
    );
  }
  if (transport === 'poll') return <Text style={{ fontSize: 'inherit' }}>Polling</Text>;
  return <Text color="gray" style={{ fontSize: 'inherit' }}>—</Text>;
}
