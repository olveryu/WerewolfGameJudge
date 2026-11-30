/** RoomInformationDialog: the room's guide and configuration in the large panel. */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { RoomInformationDialog } from '../RoomInformationDialog';

describe('RoomInformationDialog', () => {
  it.each([
    ['guide', '玩法', '规则内容'],
    ['configuration', '本局配置', '配置内容'],
  ] as const)(
    'renders %s with an accessible title and Escape dismissal',
    async (kind, title, content) => {
      const user = userEvent.setup();
      const onClose = vi.fn();
      const { rerender } = render(
        <RoomInformationDialog
          information={kind}
          guideTitle="玩法"
          guide="规则内容"
          configuration="配置内容"
          onClose={onClose}
        />,
      );
      expect(screen.getByRole('dialog', { name: title })).toHaveTextContent(content);
      await user.keyboard('{Escape}');
      await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
      rerender(
        <RoomInformationDialog
          information={null}
          guideTitle="玩法"
          guide="规则内容"
          configuration="配置内容"
          onClose={onClose}
        />,
      );
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    },
  );
});
