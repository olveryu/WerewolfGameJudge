import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { TESTIDS } from '@/testids';

import { StageTimerChip } from '../StageTimerChip';

const timer = (remainingSeconds: number | null) => ({
  label: '作画',
  remainingSeconds,
  totalSeconds: null,
});

describe('StageTimerChip', () => {
  it.each([
    [null, '不限时', '作画不限时'],
    [0, '切换中', '作画切换中'],
    [65, '1:05', '作画剩余 65 秒'],
  ])('at %s seconds shows %s and reads %s', (remaining, shown, spoken) => {
    render(<StageTimerChip timer={timer(remaining)} look="hud" />);
    const chip = screen.getByRole('timer', { name: spoken });
    expect(chip).toHaveTextContent(shown);
    expect(chip).not.toHaveAttribute('aria-live');
  });

  it('marks the final seconds urgent, not a longer remainder', () => {
    const view = render(<StageTimerChip timer={timer(5)} look="hud" />);
    expect(screen.getByTestId(TESTIDS.roomStageTimer)).toHaveAttribute('data-urgent', 'true');
    expect(screen.getByTestId(TESTIDS.roomStageTimer)).toHaveTextContent('0:05');
    view.rerender(<StageTimerChip timer={timer(60)} look="hud" />);
    expect(screen.getByTestId(TESTIDS.roomStageTimer)).not.toHaveAttribute('data-urgent');
  });

  it.each(['hud', 'hud-expanded', 'gallery'] as const)('carries the %s look', (look) => {
    render(<StageTimerChip timer={timer(30)} look={look} />);
    expect(screen.getByTestId(TESTIDS.roomStageTimer)).toHaveAttribute('data-look', look);
  });
});
