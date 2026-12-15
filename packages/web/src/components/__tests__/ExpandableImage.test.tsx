/** ExpandableImage: the picture is one key that opens the shared fullscreen viewer. */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ExpandableImage } from '../ExpandableImage';

const TEST_IDS = { button: 'picture-button', preview: 'picture-preview', close: 'picture-close' };

function renderPicture(badge: 'large' | 'small') {
  return render(
    <ExpandableImage src="data:image/png;base64,AAAA" alt="画作" badge={badge} testIds={TEST_IDS}>
      <img src="data:image/png;base64,AAAA" alt="画作" />
    </ExpandableImage>,
  );
}

describe('ExpandableImage', () => {
  it('names the key after the picture and draws the corner mark at the requested size', () => {
    const { container } = renderPicture('small');
    expect(screen.getByRole('button', { name: '画作，全屏查看' })).toHaveAttribute(
      'data-testid',
      'picture-button',
    );
    expect(container.querySelector('.expandable-image-badge')).toHaveAttribute(
      'data-size',
      'small',
    );
    expect(screen.queryByTestId('picture-preview')).toBeNull();
  });

  it('opens the picture fullscreen and closes it with the close key', async () => {
    const user = userEvent.setup();
    renderPicture('large');
    await user.click(screen.getByRole('button', { name: '画作，全屏查看' }));
    expect(await screen.findByTestId('picture-preview')).toHaveAttribute('alt', '画作全屏预览');
    await user.click(screen.getByTestId('picture-close'));
    // The viewer unmounts once its exit presence settles, a frame after the click.
    await waitFor(() => expect(screen.queryByTestId('picture-preview')).toBeNull());
  });
});
