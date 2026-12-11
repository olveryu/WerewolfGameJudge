/** FieldShortcut: a press that moves focus to another text field without blurring the current one. */
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { FieldShortcut } from '../FieldShortcut';

function renderFields(onBlurFirst: (next: EventTarget | null) => void) {
  render(
    <>
      <input aria-label="1 号" onBlur={(event) => onBlurFirst(event.relatedTarget)} />
      <input id="clue-2" aria-label="2 号" />
      <FieldShortcut htmlFor="clue-2">
        <span>未写</span>
      </FieldShortcut>
    </>,
  );
  return {
    first: screen.getByRole('textbox', { name: '1 号' }),
    second: screen.getByRole('textbox', { name: '2 号' }),
    shortcut: screen.getByText('未写').parentElement,
  };
}

describe('FieldShortcut', () => {
  it('keeps the field being typed in focused on press, then hands focus straight to its target', async () => {
    const user = userEvent.setup();
    const onBlurFirst = vi.fn();
    const { first, second, shortcut } = renderFields(onBlurFirst);
    if (shortcut === null) throw new Error('shortcut missing');
    first.focus();

    await user.pointer({ keys: '[MouseLeft>]', target: shortcut });
    expect(first).toHaveFocus();
    expect(shortcut).toHaveAttribute('data-pressed');

    await user.pointer({ keys: '[/MouseLeft]', target: shortcut });
    expect(shortcut).not.toHaveAttribute('data-pressed');
    expect(second).toHaveFocus();
    expect(onBlurFirst).toHaveBeenCalledWith(second);
  });

  it('drops the pressed state when the pointer leaves or the press is cancelled', async () => {
    const user = userEvent.setup();
    const { shortcut } = renderFields(vi.fn());
    if (shortcut === null) throw new Error('shortcut missing');

    await user.pointer({ keys: '[MouseLeft>]', target: shortcut });
    expect(shortcut).toHaveAttribute('data-pressed');
    await user.pointer({ target: document.body });
    expect(shortcut).not.toHaveAttribute('data-pressed');

    fireEvent.pointerDown(shortcut);
    expect(shortcut).toHaveAttribute('data-pressed');
    fireEvent.pointerCancel(shortcut);
    expect(shortcut).not.toHaveAttribute('data-pressed');
  });
});
