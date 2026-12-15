import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { GalleryRelayEntry } from '../GalleryRelayEntry';

function renderEntry(overrides: Partial<Parameters<typeof GalleryRelayEntry>[0]> = {}) {
  return render(
    <GalleryRelayEntry
      step={2}
      stepTotal={6}
      author="米粒"
      isCurrent={false}
      isLast={false}
      tone="normal"
      content={<p>月球上的猫</p>}
      testId="entry"
      {...overrides}
    />,
  );
}

describe('GalleryRelayEntry', () => {
  it('reads the step and author before the content, with the step drawn in a hidden dot', () => {
    renderEntry();
    const entry = screen.getByTestId('entry');
    expect(entry.tagName).toBe('ARTICLE');
    expect(entry).not.toHaveAttribute('aria-label');
    expect(entry).not.toHaveAttribute('aria-labelledby');
    expect(entry.firstElementChild).toHaveTextContent('第 2 / 6 棒，米粒');
    expect(entry.firstElementChild).toHaveClass('visually-hidden');
    const dot = entry.querySelector('.gallery-relay-entry-dot');
    expect(dot).toHaveTextContent('2');
    expect(dot).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('月球上的猫')).toBeInTheDocument();
    expect(entry).not.toHaveAttribute('data-current');
    expect(entry).not.toHaveAttribute('data-last');
    expect(entry).toHaveAttribute('data-tone', 'normal');
  });

  it('marks the current, last and blank entry and prints the caption', () => {
    renderEntry({ isCurrent: true, isLast: true, tone: 'missed', label: '未完成' });
    const entry = screen.getByTestId('entry');
    expect(entry).toHaveAttribute('data-current', 'true');
    expect(entry).toHaveAttribute('data-last', 'true');
    expect(entry).toHaveAttribute('data-tone', 'missed');
    expect(entry.querySelector('.gallery-relay-entry-byline')).toHaveTextContent('米粒未完成');
  });
});
