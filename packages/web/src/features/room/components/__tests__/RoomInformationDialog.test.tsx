/** RoomInformationDialog: the room's guide and configuration in the large panel. */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { RoomInformationDialog } from '../RoomInformationDialog';

describe('RoomInformationDialog', () => {
  it.each([
    ['guide', '示例玩法', '规则内容'],
    ['configuration', '本局配置', '配置内容'],
  ] as const)(
    'renders %s with an accessible title and Escape dismissal',
    async (kind, title, content) => {
      const user = userEvent.setup();
      const onClose = vi.fn();
      const { rerender } = render(
        <RoomInformationDialog
          information={kind}
          gameTitle="示例"
          playerCount={null}
          guide="规则内容"
          configuration="配置内容"
          onClose={onClose}
        />,
      );
      expect(screen.getByRole('dialog', { name: title })).toHaveTextContent(content);
      expect(screen.getByRole('dialog')).not.toHaveAccessibleDescription();
      await user.keyboard('{Escape}');
      await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
      rerender(
        <RoomInformationDialog
          information={null}
          gameTitle="示例"
          playerCount={null}
          guide="规则内容"
          configuration="配置内容"
          onClose={onClose}
        />,
      );
      // The panel plays its exit (none in jsdom) before it unmounts.
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    },
  );

  function dialogFor(information: 'guide' | 'configuration' | null) {
    return (
      <RoomInformationDialog
        information={information}
        gameTitle="示例"
        playerCount={8}
        guide="规则内容"
        configuration="配置内容"
        onClose={vi.fn()}
      />
    );
  }

  it('switches between the guide and the configuration in place', () => {
    const { rerender } = render(dialogFor('guide'));
    expect(screen.getByRole('dialog', { name: '示例玩法' })).toHaveTextContent('规则内容');
    expect(screen.getByRole('dialog')).not.toHaveAccessibleDescription();
    rerender(dialogFor('configuration'));
    expect(screen.getByRole('dialog', { name: '本局配置' })).toHaveTextContent('配置内容');
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription('示例（8人）');
    rerender(dialogFor('guide'));
    expect(screen.getByRole('dialog', { name: '示例玩法' })).not.toHaveAccessibleDescription();
  });

  it('keeps what it showed while it leaves, and shows the other one when reopened then', async () => {
    // A running exit, as `AppDialog.css` gives the closed surface (jsdom loads no stylesheet).
    const computed = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
      const styles = computed(element, pseudo);
      if (!(element instanceof HTMLElement) || element.dataset.part !== 'content') return styles;
      const isExiting = () => element.dataset.state === 'closed';
      Object.defineProperty(styles, 'animationName', {
        get: () => (isExiting() ? 'app-dialog-pop-out' : 'none'),
      });
      Object.defineProperty(styles, 'animationDuration', {
        get: () => (isExiting() ? '100ms' : '0s'),
      });
      return styles;
    });
    const { rerender } = render(dialogFor('guide'));
    const surface = screen.getByRole('dialog', { name: '示例玩法' });

    rerender(dialogFor(null));
    await waitFor(() => expect(surface).toHaveAttribute('data-state', 'closed'));
    expect(surface).toHaveTextContent('规则内容');

    rerender(dialogFor('configuration'));
    await waitFor(() =>
      expect(screen.getByRole('dialog', { name: '本局配置' })).toHaveAttribute(
        'data-state',
        'open',
      ),
    );
    expect(screen.getByRole('dialog', { name: '本局配置' })).toHaveTextContent('配置内容');
    vi.restoreAllMocks();
  });
});
