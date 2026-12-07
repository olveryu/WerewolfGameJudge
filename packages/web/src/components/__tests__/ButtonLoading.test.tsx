/**
 * A loading key is busy, not disabled: it keeps the disabled look (Button.css pairs `:disabled`
 * with `aria-disabled`) and swallows every press, but it stays focusable so focus and the
 * screen-reader position survive the command.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { Button } from '../Button';
import { KeyLook } from '../keyPress';

describe('Button loading', () => {
  it('carries no busy or unavailable state when idle', () => {
    render(<Button onClick={() => undefined}>保存</Button>);
    const key = screen.getByRole('button', { name: '保存' });
    expect(key).not.toHaveAttribute('aria-busy');
    expect(key).not.toHaveAttribute('aria-disabled');
  });

  it('swallows pointer, Enter and Space presses while loading, and answers again after', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const { rerender } = render(
      <Button look={KeyLook.busy} onClick={onClick}>
        保存
      </Button>,
    );
    const key = screen.getByRole('button', { name: '保存' });
    await user.click(key);
    key.focus();
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(onClick).not.toHaveBeenCalled();

    rerender(<Button onClick={onClick}>保存</Button>);
    await user.click(key);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('does not submit its form, by press or by Enter in a field, while loading', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(
      <form
        aria-label="登录"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <input aria-label="邮箱" />
        <Button type="submit" look={KeyLook.busy}>
          登录
        </Button>
      </form>,
    );
    await user.click(screen.getByRole('button', { name: '登录' }));
    await user.type(screen.getByRole('textbox', { name: '邮箱' }), 'a{Enter}');
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('keeps focus through its own work even when its business reason would disable it', () => {
    // The work emptied its draft as it started (a sent message): the key stays busy and focusable
    // until the work ends, and is natively disabled by that reason only once idle again.
    const { rerender } = render(
      <Button look={KeyLook.busy} disabled>
        发送
      </Button>,
    );
    const key = screen.getByRole('button', { name: '发送' });
    key.focus();
    expect(key).toBeEnabled();
    expect(key).toHaveAttribute('aria-disabled', 'true');
    expect(key).toHaveFocus();

    rerender(<Button disabled>发送</Button>);
    expect(key).toBeDisabled();
  });
});
