/**
 * The submitted footer takes focus only after the viewer's own accepted submission, once, and is
 * not a live region (the focus move is the announcement).
 */
import { render, screen } from '@testing-library/react';

import { DrawbluffSubmittedFooter } from '../DrawbluffSubmittedFooter';

it('takes focus once after the viewer’s own submission and reports it', () => {
  const onFocused = vi.fn();
  render(<DrawbluffSubmittedFooter title="已投：兔子" testId="t" focus onFocused={onFocused} />);
  const target = screen.getByTestId('t').parentElement;
  expect(document.activeElement).toBe(target);
  expect(target).toHaveAttribute('tabindex', '-1');
  expect(target).not.toHaveAttribute('role');
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(onFocused).toHaveBeenCalledTimes(1);
});

it('leaves focus alone when the seat was already submitted', () => {
  const onFocused = vi.fn();
  render(
    <DrawbluffSubmittedFooter title="已投：兔子" testId="t" focus={false} onFocused={onFocused} />,
  );
  expect(document.activeElement).toBe(document.body);
  expect(onFocused).not.toHaveBeenCalled();
});
