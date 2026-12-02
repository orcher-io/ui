'use client';

import { useEffect, useState } from 'react';
import { Button, Flex, Text } from '@radix-ui/themes';
import { CheckCircledIcon, LinkBreak2Icon } from '@radix-ui/react-icons';
import {
  backendLabel,
  retryNow,
  useEngineConnection,
  useSecondsUntilRetry,
} from '@/lib/engine-connection';

/** How long "Reconnected" stays after the engine comes back */
const RECONNECTED_MS = 3000;

/**
 * One line across the whole app while the engine is away, so no single tab
 * has to carry the news. The pages keep what they last showed underneath and
 * reload when it is back.
 */
export function ConnectionBanner() {
  const { status, nextRetryAt, reconnectedAt } = useEngineConnection();
  const seconds = useSecondsUntilRetry(nextRetryAt);
  const [showReconnected, setShowReconnected] = useState(false);

  useEffect(() => {
    if (!reconnectedAt) return;
    setShowReconnected(true);
    const id = setTimeout(() => setShowReconnected(false), RECONNECTED_MS);
    return () => clearTimeout(id);
  }, [reconnectedAt]);

  if (status === 'online' && !showReconnected) return null;

  const offline = status === 'offline';
  const tone = offline ? 'amber' : 'green';

  return (
    <Flex
      role="status"
      aria-live="polite"
      align="center"
      gap="2"
      px="3"
      style={{
        minHeight: 32,
        flexShrink: 0,
        background: `var(--${tone}-3)`,
        borderBottom: `1px solid var(--${tone}-6)`,
        color: `var(--${tone}-11)`,
      }}
    >
      {offline ? <LinkBreak2Icon /> : <CheckCircledIcon />}
      <Text size="1" weight="medium">
        {offline ? `Can't reach ${backendLabel()}.` : 'Reconnected.'}
      </Text>
      {offline && (
        <Text size="1" style={{ opacity: 0.85 }}>
          Pages keep what they last loaded.
        </Text>
      )}
      {offline && (
        <Flex align="center" gap="3" ml="auto">
          <Text size="1" style={{ opacity: 0.85 }}>
            {seconds === null ? 'Retrying…' : `Retrying in ${seconds}s`}
          </Text>
          <Button size="1" variant="soft" color={tone} onClick={() => void retryNow()}>
            Retry now
          </Button>
        </Flex>
      )}
    </Flex>
  );
}
