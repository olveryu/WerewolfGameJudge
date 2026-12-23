import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';

import { type OptionTile, OptionTiles } from '../OptionTiles';

const OPTIONS: readonly OptionTile<'short' | 'long' | 'odd'>[] = [
  { value: 'short', label: '短词', hint: '36 张', picture: <img src="/short.jpg" alt="" /> },
  { value: 'long', label: '长词', hint: '20 张' },
  { value: 'odd', label: '怪词' },
];

const onChange = vi.fn();

function Tiles({ initial }: { readonly initial: readonly ('short' | 'long' | 'odd')[] }) {
  const [value, setValue] = useState(initial);
  return (
    <OptionTiles
      label="词库"
      options={OPTIONS}
      value={value}
      onChange={(next) => {
        onChange(next);
        setValue(next);
      }}
      tileTestId={(option) => `tile-${option}`}
    />
  );
}

beforeEach(() => {
  onChange.mockClear();
});

it('names each check box by its option and describes it by its fact', () => {
  render(<Tiles initial={['short']} />);
  expect(screen.getByRole('group', { name: '词库' })).toBeInTheDocument();
  const short = screen.getByRole('checkbox', { name: '短词' });
  expect(short).toBeChecked();
  expect(short).toHaveAccessibleDescription('36 张');
  expect(screen.getByRole('checkbox', { name: '怪词' })).not.toHaveAttribute('aria-describedby');
  // The picture is decoration: it adds nothing to what is read out.
  expect(screen.queryByRole('img')).not.toBeInTheDocument();
});

it('ticks and clears from anywhere on the tile and reports the choice in option order', () => {
  render(<Tiles initial={[]} />);
  fireEvent.click(screen.getByText('怪词'));
  fireEvent.click(screen.getByText('36 张'));
  expect(onChange.mock.calls).toEqual([[['odd']], [['short', 'odd']]]);
  fireEvent.click(screen.getByTestId('tile-odd'));
  fireEvent.click(screen.getByTestId('tile-short'));
  expect(onChange.mock.calls.slice(2)).toEqual([[['short']], [[]]]);
});

it('freezes with the fieldset around it', () => {
  render(
    <fieldset disabled>
      <Tiles initial={['short']} />
    </fieldset>,
  );
  fireEvent.click(screen.getByText('长词'));
  expect(onChange).not.toHaveBeenCalled();
  for (const box of screen.getAllByRole('checkbox')) expect(box).toBeDisabled();
});
