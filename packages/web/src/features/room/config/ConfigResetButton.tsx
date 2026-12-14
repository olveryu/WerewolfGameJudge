/**
 * ConfigResetButton - the one 「重置配置」 key of the shared game-config page header. It restores the
 * initial config (`useGameConfigScreenState` `reset`), so the icon is the reset arrow; it is a
 * tool, not a decision, so it is the low-key plain icon. The room-settings dialog has no reset key:
 * closing it without saving already discards the draft.
 * Callers own the behaviour (click, disabled, test id). Werewolf's key clears every role instead,
 * so it is its own 「清空角色」 trash key, not this one.
 */
import { IconButton } from '@/components/IconButton';
import IconRefreshOutline from '~icons/ion/refresh-outline';

/** An open key: it edits the draft, so it starts no work of its own. */
export function ConfigResetButton({
  onClick,
  disabled,
  'data-testid': testId,
}: {
  readonly onClick: () => void;
  readonly disabled: boolean;
  readonly 'data-testid': string;
}) {
  return (
    <IconButton
      label="重置配置"
      variant="plain"
      icon={<IconRefreshOutline aria-hidden />}
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
    />
  );
}
