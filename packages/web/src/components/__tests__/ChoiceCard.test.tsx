import { fireEvent, render, screen } from '@testing-library/react';

import { ChoiceCard } from '../ChoiceCard';
import { KeyLook } from '../keyPress';

it('renders the image and label, reports clicks, and shows the check badge only when selected', () => {
  const onClick = vi.fn();
  const { rerender } = render(
    <ChoiceCard
      label="赞成"
      imageSrc="/approve.webp"
      isSelected={false}
      disabled={false}
      testId="vote-approve"
      onClick={onClick}
    />,
  );
  const card = screen.getByTestId('vote-approve');
  expect(card).toHaveAttribute('aria-pressed', 'false');
  expect(card.querySelector('.choice-check')).toBeNull();
  expect(card.querySelector('img')?.getAttribute('src')).toBe('/approve.webp');
  fireEvent.click(card);
  expect(onClick).toHaveBeenCalledTimes(1);
  rerender(
    <ChoiceCard
      label="赞成"
      imageSrc="/approve.webp"
      isSelected
      disabled={false}
      testId="vote-approve"
      onClick={onClick}
    />,
  );
  const selected = screen.getByTestId('vote-approve');
  expect(selected).toHaveAttribute('aria-pressed', 'true');
  expect(selected).toHaveAccessibleName('赞成');
  expect(selected.querySelector('.choice-check svg')).toHaveAttribute('aria-hidden', 'true');
});

it('disables the card while another key of its group is in flight', () => {
  render(
    <ChoiceCard
      label="反对"
      imageSrc="/reject.webp"
      isSelected={false}
      disabled
      testId="vote-reject"
      onClick={() => {}}
    />,
  );
  expect(screen.getByTestId('vote-reject')).toBeDisabled();
});

it('keeps a busy card focusable and swallows its presses', () => {
  const onClick = vi.fn();
  render(
    <ChoiceCard
      label="赞成"
      imageSrc="/approve.webp"
      isSelected
      disabled={false}
      look={KeyLook.busy}
      testId="vote-approve"
      onClick={onClick}
    />,
  );
  const card = screen.getByTestId('vote-approve');
  expect(card).not.toBeDisabled();
  expect(card).toHaveAttribute('aria-busy', 'true');
  expect(card).toHaveAttribute('aria-disabled', 'true');
  card.focus();
  expect(card).toHaveFocus();
  fireEvent.click(card);
  expect(onClick).not.toHaveBeenCalled();
});

it('renders an instant-action card with no selection state when isSelected is omitted', () => {
  const onClick = vi.fn();
  render(
    <ChoiceCard
      label="弃置自由派政策"
      imageSrc="/liberal-policy.webp"
      disabled={false}
      testId="policy-discard-liberal-0"
      onClick={onClick}
    />,
  );
  const card = screen.getByTestId('policy-discard-liberal-0');
  // No aria-pressed means the unselected-dimming rule never applies and no check badge shows.
  expect(card).not.toHaveAttribute('aria-pressed');
  expect(card.querySelector('.choice-check')).toBeNull();
  fireEvent.click(card);
  expect(onClick).toHaveBeenCalledTimes(1);
});
