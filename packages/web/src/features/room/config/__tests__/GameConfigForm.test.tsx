import { stageLimitField } from '@game-judge/game-engine/platform/config/configSchema';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';

import { GameConfigForm } from '../GameConfigForm';

function TimerForm() {
  const [seconds, setSeconds] = useState<number | null>(null);
  return (
    <GameConfigForm
      gameType="storyrelay"
      schema={{
        fields: { stageLimitSeconds: stageLimitField('每棒限时') },
        defaults: { stageLimitSeconds: null },
        validate: () => null,
      }}
      config={{ stageLimitSeconds: seconds }}
      countDrafts={{}}
      issue={null}
      onFieldChange={(_, next) => {
        if (next !== null && typeof next !== 'number') throw new Error('Invalid stage limit');
        setSeconds(next);
      }}
      onCountDraftChange={vi.fn()}
      onStepCount={vi.fn()}
    />
  );
}

it('keeps the slider hidden until enabled and restores unlimited on switch-off', () => {
  render(<TimerForm />);
  const toggle = screen.getByRole('switch', { name: '每棒限时' });
  expect(screen.queryByRole('slider')).not.toBeInTheDocument();
  fireEvent.click(toggle);
  const slider = screen.getByRole('slider', { name: '每棒限时秒数' });
  expect(slider).toHaveValue('60');
  for (const seconds of [30, 97, 180]) {
    fireEvent.change(slider, { target: { value: String(seconds) } });
    expect(screen.getByText(`${seconds} 秒`)).toBeInTheDocument();
  }
  fireEvent.click(toggle);
  expect(screen.getByText('不限时')).toBeInTheDocument();
  expect(screen.queryByRole('slider')).not.toBeInTheDocument();
});
