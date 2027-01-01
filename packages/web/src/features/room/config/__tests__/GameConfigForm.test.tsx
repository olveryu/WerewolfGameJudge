import {
  type GameConfigSchema,
  stageLimitField,
} from '@game-judge/game-engine/platform/config/configSchema';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';

import { GameConfigForm } from '../GameConfigForm';

const schema: GameConfigSchema<{ seconds: number | null; gallery: number | null }> = {
  fields: {
    seconds: stageLimitField('每棒限时'),
    gallery: {
      kind: 'duration',
      label: '每段停留',
      values: [5, 10, 15, 20, 30, null],
      nullLabel: '手动翻页',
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

it('keeps the slider hidden until enabled and restores unlimited on switch-off', () => {
  render(<TimerForm />);
  const toggle = screen.getByRole('switch', { name: '每棒限时' });
  expect(screen.queryByRole('slider', { name: '每棒限时秒数' })).not.toBeInTheDocument();
  fireEvent.click(toggle);
  const slider = screen.getByRole('slider', { name: '每棒限时秒数' });
  expect(slider).toHaveValue('60');
  for (const seconds of [30, 97, 180]) {
    fireEvent.change(slider, { target: { value: String(seconds) } });
    expect(screen.getByText(`${seconds} 秒`)).toBeInTheDocument();
  }
  fireEvent.click(toggle);
  expect(screen.getByText('不限时')).toBeInTheDocument();
  expect(screen.queryByRole('slider', { name: '每棒限时秒数' })).not.toBeInTheDocument();
});

it('snaps near a mark on release without trapping one-second adjustments', () => {
  render(<TimerForm />);
  fireEvent.click(screen.getByRole('switch', { name: '每棒限时' }));
  const slider = screen.getByRole('slider', { name: '每棒限时秒数' });
  fireEvent.change(slider, { target: { value: '88' } });
  expect(slider).toHaveValue('88');
  fireEvent.pointerUp(slider);
  expect(slider).toHaveValue('90');
  fireEvent.click(screen.getByRole('button', { name: '减少每棒限时 1 秒' }));
  expect(slider).toHaveValue('89');
  fireEvent.change(slider, { target: { value: '93' } });
  fireEvent.touchEnd(slider);
  expect(slider).toHaveValue('93');
  fireEvent.click(screen.getByRole('button', { name: '每棒限时 180 秒' }));
  expect(slider).toHaveValue('180');
  expect(screen.getByRole('button', { name: '增加每棒限时 1 秒' })).toBeDisabled();
});

it('uses the actual irregular durations and restores the selected interval after manual mode', () => {
  render(<TimerForm />);
  const gallery = { name: '每段停留秒数' };
  fireEvent.change(screen.getByRole('slider', gallery), { target: { value: '4' } });
  expect(screen.getByText('30 秒')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '每段停留 15 秒' }));
  const manual = screen.getByRole('switch', { name: '手动翻页' });
  fireEvent.click(manual);
  expect(screen.queryByRole('slider', gallery)).not.toBeInTheDocument();
  fireEvent.click(manual);
  expect(screen.getByRole('slider', gallery)).toHaveAttribute('aria-valuetext', '15 秒');
});
