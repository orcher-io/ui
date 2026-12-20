'use client';

import { Flex } from '@radix-ui/themes';
import type { LucideIcon } from 'lucide-react';

/**
 * A small rounded tile holding an icon, tinted in a Radix colour.
 *
 * Square is Orcher's shape for containers (cards, rows, tables); small
 * accents such as icon tiles and bars are rounded.
 */
export function IconTile({ icon: Icon, color, size = 28 }: { icon: LucideIcon; color: string; size?: number }) {
  return (
    <Flex
      align="center"
      justify="center"
      aria-hidden
      style={{
        width: size,
        height: size,
        flexShrink: 0,
        borderRadius: Math.round(size * 0.28),
        background: `var(--${color}-a3)`,
        color: `var(--${color}-11)`,
      }}
    >
      <Icon size={Math.round(size * 0.57)} strokeWidth={2} />
    </Flex>
  );
}
