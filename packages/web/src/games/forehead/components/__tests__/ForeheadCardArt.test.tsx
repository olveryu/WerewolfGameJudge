import { fireEvent, render } from '@testing-library/react';

import { assetLog } from '@/utils/logger';

import { getForeheadCardArt } from '../../model/cardArt';
import { ForeheadCardArt } from '../ForeheadCardArt';

it('falls back to a same-size placeholder without naming the card in the log', () => {
  const warn = vi.spyOn(assetLog, 'warn').mockImplementation(() => undefined);
  const { container, rerender } = render(<ForeheadCardArt cardId="A35" loading="lazy" />);
  const picture = container.querySelector('img');
  if (picture === null) throw new Error('expected a picture');
  expect(picture).toHaveAttribute('src', getForeheadCardArt('A35'));
  // The word beside the picture names the card; the picture itself is silent.
  expect(picture).toHaveAttribute('alt', '');

  fireEvent.error(picture);
  expect(container.querySelector('img')).toBeNull();
  expect(container.querySelector('.forehead-card-art')).toHaveAttribute('data-missing');
  expect(warn).toHaveBeenCalledTimes(1);
  expect(warn.mock.calls[0]?.[1]).toEqual({ loading: 'lazy', online: navigator.onLine });
  expect(JSON.stringify(warn.mock.calls)).not.toMatch(/A35|老虎/);

  // Another card in the same place tries its own picture again.
  rerender(<ForeheadCardArt cardId="A01" />);
  expect(container.querySelector('img')).toHaveAttribute('src', getForeheadCardArt('A01'));
});
