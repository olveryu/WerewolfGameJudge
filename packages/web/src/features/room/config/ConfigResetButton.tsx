/**
 * ConfigResetButton - the one 「重置配置」 key of every game's config surface.
 *
 * Werewolf's config screen and the shared game-config screen (page and dialog) all put it in the
 * header row. Resetting restores the defaults (it does not throw anything away), so the icon is the
 * reset arrow, not a trash can; and it is a header tool, so it is the low-key plain icon rather than
 * the raised round key the back button uses. Callers own the behaviour (click, disabled, test id).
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
