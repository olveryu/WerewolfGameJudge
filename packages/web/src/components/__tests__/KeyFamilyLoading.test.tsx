/**
 * Every key of the family draws `loading` the one way (keyPress.ts busyKeyAttributes): busy and
 * unavailable to assistive technology, still focusable (never native `disabled`), presses swallowed.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';

import { Chip } from '../Chip';
import { ChoiceCard } from '../ChoiceCard';
import { IconButton } from '../IconButton';
import { KeyLook } from '../keyPress';
import { Pressable } from '../Pressable';

const keys: ReadonlyArray<
  readonly [string, (onClick: () => void, loading: boolean) => ReactElement]
> = [
  [
    'IconButton',
    (onClick, loading) => (
      <IconButton
        label="发送"
        icon={null}
        look={loading ? KeyLook.busy : KeyLook.idle}
        onClick={onClick}
      />
    ),
  ],
  [
    'Pressable',
    (onClick, loading) => (
      <Pressable aria-label="发送" look={loading ? KeyLook.busy : KeyLook.idle} onClick={onClick}>
        发送
      </Pressable>
    ),
  ],
  [
    'Chip',
    (onClick, loading) => (
      <Chip aria-label="发送" look={loading ? KeyLook.busy : KeyLook.idle} onClick={onClick}>
        发送
      </Chip>
    ),
  ],
  [
    'ChoiceCard',
    (onClick, loading) => (
      <ChoiceCard
        label="发送"
        imageSrc="/a.webp"
        disabled={false}
        look={loading ? KeyLook.busy : KeyLook.idle}
        testId="k"
        onClick={onClick}
      />
    ),
  ],
];

describe.each(keys)('%s loading', (_name, draw) => {
  it('stays focusable, reads busy and unavailable, and swallows presses until it settles', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const { rerender } = render(draw(onClick, true));
    const key = screen.getByRole('button', { name: /发送/ });
    expect(key).toBeEnabled();
    expect(key).toHaveAttribute('aria-busy', 'true');
    expect(key).toHaveAttribute('aria-disabled', 'true');
    await user.click(key);
    key.focus();
    expect(key).toHaveFocus();
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(onClick).not.toHaveBeenCalled();

    rerender(draw(onClick, false));
    expect(key).not.toHaveAttribute('aria-busy');
    await user.click(key);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
