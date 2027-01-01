import {
  type GameConfigSchema,
  stageLimitField,
} from '@game-judge/game-engine/platform/config/configSchema';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';

import { GameConfigForm } from '../GameConfigForm';

const schema: GameConfigSchema<{ seconds: number | null; gallery: number }> = {
  fields: {
    seconds: stageLimitField('每棒限时'),
    gallery: {
      kind: 'duration',
      label: '每段停留',
      values: [3, 5, 7, 10],
    },
  },
  defaults: { seconds: null, gallery: 5 },
  validate: () => null,
};

function TimerForm() {
  const [config, setConfig] = useState(schema.defaults);
  return (
    <GameConfigForm
      gameType="storyrelay"
      schema={schema}
      config={config}
      countDrafts={{}}
      issue={null}
      onFieldChange={(key, next) => {
        if (next !== null && typeof next !== 'number') throw new Error('Invalid stage limit');
        setConfig({ ...config, [key]: next });
      }}
      onCountDraftChange={vi.fn()}
      onStepCount={vi.fn()}
    />
  );
}

it('keeps unlimited on the scale and skips invalid seconds between unlimited and 30', () => {
  render(<TimerForm />);
  const slider = screen.getByRole('slider', { name: '每棒限时秒数' });
  expect(slider).toHaveAttribute('aria-valuetext', '不限时');
  fireEvent.click(screen.getByRole('button', { name: '增加每棒限时' }));
  expect(slider).toHaveValue('30');
  fireEvent.keyDown(slider, { key: 'ArrowLeft' });
  expect(slider).toHaveAttribute('aria-valuetext', '不限时');
  fireEvent.change(slider, { target: { value: '20' } });
  expect(slider).toHaveValue('30');
  fireEvent.change(slider, { target: { value: '9' } });
  expect(slider).toHaveAttribute('aria-valuetext', '不限时');
  expect(screen.getByRole('button', { name: '减少每棒限时' })).toBeDisabled();
});

it('snaps near a mark on release without trapping one-second adjustments', () => {
  render(<TimerForm />);
  const slider = screen.getByRole('slider', { name: '每棒限时秒数' });
  fireEvent.change(slider, { target: { value: '88' } });
  expect(slider).toHaveValue('88');
  fireEvent.pointerUp(slider);
  expect(slider).toHaveValue('90');
  fireEvent.click(screen.getByRole('button', { name: '减少每棒限时' }));
  expect(slider).toHaveValue('89');
  fireEvent.change(slider, { target: { value: '93' } });
  fireEvent.touchEnd(slider);
  expect(slider).toHaveValue('93');
  fireEvent.click(screen.getByRole('button', { name: '每棒限时 180 秒' }));
  expect(slider).toHaveValue('180');
  expect(screen.getByRole('button', { name: '增加每棒限时' })).toBeDisabled();
});

it('steps through the same irregular intervals as the slider and tick marks', () => {
  render(<TimerForm />);
  const gallery = screen.getByRole('slider', { name: '每段停留秒数' });
  fireEvent.change(gallery, { target: { value: '3' } });
  expect(gallery).toHaveAttribute('aria-valuetext', '10 秒');
  fireEvent.click(screen.getByRole('button', { name: '减少每段停留' }));
  expect(gallery).toHaveAttribute('aria-valuetext', '7 秒');
  fireEvent.click(screen.getByRole('button', { name: '每段停留 3 秒' }));
  expect(screen.getByRole('button', { name: '减少每段停留' })).toBeDisabled();
  expect(gallery).toHaveAttribute('aria-valuetext', '3 秒');
});
