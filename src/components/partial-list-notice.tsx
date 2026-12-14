'use client';

import { Flex, Text } from '@radix-ui/themes';
import { InfoCircledIcon } from '@radix-ui/react-icons';

/**
 * Says so when the engine holds more runs than the page loaded, since every
 * search, filter and count on the page covers only the loaded ones.
 */
export function PartialListNotice({ shown, total }: { shown: number; total: number }) {
  if (total <= shown) return null;

  return (
    <Flex
      role="status"
      align="center"
      gap="2"
      px="3"
      py="2"
      style={{
        flexShrink: 0,
        background: 'var(--amber-3)',
        borderBottom: '1px solid var(--amber-6)',
        color: 'var(--amber-11)',
      }}
    >
      <InfoCircledIcon />
      <Text size="2">
        Showing the newest {shown.toLocaleString()} of {total.toLocaleString()} runs. Search,
        filters and counts here cover only these.
      </Text>
    </Flex>
  );
}
