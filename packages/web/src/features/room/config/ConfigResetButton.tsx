/**
 * ConfigResetButton - the one 「重置配置」 key of the shared game-config surface (its page header and
 * its room-settings dialog). It restores the initial config (`useGameConfigScreenState` `reset`), so
 * the icon is the reset arrow; it is a tool, not a decision, so it is the low-key plain icon.
 * Callers own the behaviour (click, disabled, test id). Werewolf's key clears every role instead,
 * so it is its own 「清空角色」 trash key, not this one.
 */
import type { ComponentProps } from 'react';

import { IconButton } from '@/components/IconButton';
import IconRefreshOutline from '~icons/ion/refresh-outline';

type ConfigResetButtonProps = Omit<ComponentProps<typeof IconButton>, 'label' | 'icon' | 'variant'>;

export function ConfigResetButton(props: ConfigResetButtonProps) {
  return (
    <IconButton
      {...props}
      label="重置配置"
      variant="plain"
      icon={<IconRefreshOutline aria-hidden />}
    />
  );
}
