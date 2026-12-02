'use client';

import { useState, type ReactNode } from 'react';
import { Box, Button, Code, Flex, Heading, Text } from '@radix-ui/themes';
import {
  ExclamationTriangleIcon,
  LinkBreak2Icon,
  LockClosedIcon,
  MagnifyingGlassIcon,
  ReloadIcon,
} from '@radix-ui/react-icons';
import { isUnreachable, type ApiError } from '@/lib/api-error';
import { backendLabel, retryNow } from '@/lib/engine-connection';

interface Shown {
  icon: ReactNode;
  tone: 'amber' | 'red' | 'gray';
  title: string;
  body: string;
}

/** What a failure means for the reader, by kind rather than by status code */
function describe(error: ApiError): Shown {
  if (isUnreachable(error)) {
    return {
      icon: <LinkBreak2Icon width={22} height={22} />,
      tone: 'amber',
      title: `Can't reach ${backendLabel()}`,
      body: error.suggestion ?? 'It may be stopped or restarting. The dashboard keeps trying.',
    };
  }
  if (error.status === 403) {
    return {
      icon: <LockClosedIcon width={22} height={22} />,
      tone: 'gray',
      title: 'Not allowed',
      body: error.message,
    };
  }
  if (error.status === 404) {
    return {
      icon: <MagnifyingGlassIcon width={22} height={22} />,
      tone: 'gray',
      title: 'Not found',
      body: error.message,
    };
  }
  return {
    icon: <ExclamationTriangleIcon width={22} height={22} />,
    tone: 'red',
    title: 'Something went wrong',
    body: error.message,
  };
}

/**
 * A view's failure to load, said for what it is: the engine is away, the key
 * may not see this, the thing is gone, or something broke. While the engine is
 * away the banner above says so too, and this page reloads by itself when it
 * comes back.
 */
export function ViewError({ error, onRetry }: { error: ApiError; onRetry: () => void }) {
  const [open, setOpen] = useState(false);
  const { icon, tone, title, body } = describe(error);
  const unreachable = isUnreachable(error);
  const details = [
    error.code,
    error.status ? `HTTP ${error.status}` : null,
    error.detail,
  ].filter(Boolean) as string[];

  const retry = () => {
    if (unreachable) void retryNow();
    onRetry();
  };

  return (
    <Flex align="center" justify="center" p="6" style={{ height: '100%', minHeight: 260 }}>
      <Flex direction="column" align="center" gap="3" style={{ maxWidth: 440, textAlign: 'center' }}>
        <Flex
          align="center"
          justify="center"
          style={{
            width: 44,
            height: 44,
            borderRadius: '50%',
            background: `var(--${tone}-3)`,
            color: `var(--${tone}-11)`,
          }}
        >
          {icon}
        </Flex>
        <Heading size="4" weight="medium">
          {title}
        </Heading>
        <Text size="2" color="gray">
          {body}
        </Text>
        {/* Only for someone running this dashboard against their own engine */}
        {unreachable && process.env.NODE_ENV === 'development' && backendLabel() === 'the engine' && (
          <Text size="1" color="gray">
            Running it yourself? Start the engine; this page reloads when it&apos;s back.
          </Text>
        )}
        <Flex gap="3" align="center" mt="1">
          <Button size="2" variant="soft" color="gray" onClick={retry}>
            <ReloadIcon /> {unreachable ? 'Retry now' : 'Retry'}
          </Button>
          {details.length > 0 && (
            <Button size="2" variant="ghost" color="gray" onClick={() => setOpen((o) => !o)}>
              {open ? 'Hide details' : 'Details'}
            </Button>
          )}
        </Flex>
        {open && (
          <Box
            mt="1"
            p="2"
            style={{
              background: 'var(--gray-a3)',
              borderRadius: 'var(--radius-2)',
              textAlign: 'left',
              width: '100%',
              userSelect: 'text',
            }}
          >
            {details.map((d) => (
              <Code key={d} size="1" variant="ghost" style={{ display: 'block', wordBreak: 'break-word' }}>
                {d}
              </Code>
            ))}
          </Box>
        )}
      </Flex>
    </Flex>
  );
}
