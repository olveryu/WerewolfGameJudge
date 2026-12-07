import type { ReactNode } from 'react';

import { Button } from './Button';
import type { SubmitKey } from './keyPress';

interface ReadyToggleButtonProps {
  /** Whether the player has marked this task ready; the same key takes the mark back. */
  readonly isReady: boolean;
  readonly submit: SubmitKey;
  readonly disabled: boolean;
  /** `submit` when the key submits its task's form (the Enter key on the field presses it). */
  readonly type?: 'button' | 'submit';
  readonly 'data-testid': string;
  /** The label (and icon) for the current state: each game words its own two states. */
  readonly children: ReactNode;
}

/**
 * The ready toggle of a timed task: the view's primary key while the player is still working,
 * a secondary key once marked ready, since taking the mark back is then the optional action.
 */
export function ReadyToggleButton({
  isReady,
  submit,
  disabled,
  type = 'button',
  'data-testid': testId,
  children,
}: ReadyToggleButtonProps) {
  return (
    <Button
      type={type}
      variant={isReady ? 'secondary' : 'primary'}
      submit={submit}
      disabled={disabled}
      data-testid={testId}
    >
      {children}
    </Button>
  );
}
