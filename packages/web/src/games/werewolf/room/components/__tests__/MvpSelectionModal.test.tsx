/** MVP selection interaction contract; does not exercise rewards or room transport. */
import { fireEvent, render, screen } from '@testing-library/react';

import type { KeyGroupFlight } from '@/components/keyPress';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { WEREWOLF_ACTION_KEYS } from '@/games/werewolf/room/werewolfActionKeys';
import { keyGroupWrapper } from '@/test-utils/keyGroup';

import { MvpSelectionModal } from '../MvpSelectionModal';

const participants = [
  { userId: 'player-1', seat: 0, displayName: '一号玩家', hasLeft: false },
  { userId: 'player-2', seat: 1, displayName: '', hasLeft: true },
];

/** The selection the host flow hands the picker: its confirm key submits the picked user. */
function selectionFor(onSelect: (userId: string) => Promise<void>) {
  return {
    participants,
    goldenPacks: 0,
    selectKey: (userId: string | null) =>
      commandSubmitKey(WEREWOLF_ACTION_KEYS.selectMvp, '评选 MVP', async () => {
        if (userId === null) throw new Error('confirm pressed with no participant picked');
        await onSelect(userId);
      }),
  };
}

const MVP_IN_FLIGHT: KeyGroupFlight = {
  inFlight: true,
  pendingKey: WEREWOLF_ACTION_KEYS.selectMvp,
};

describe('MvpSelectionModal', () => {
  it('selects a single candidate locally and submits only on confirmation', () => {
    const onSelect = vi.fn<(userId: string) => Promise<void>>().mockResolvedValue(undefined);
    const props = { selection: selectionFor(onSelect), onClose: vi.fn() };
    const view = render(<MvpSelectionModal viewerUserId="player-1" {...props} />, {
      wrapper: keyGroupWrapper(),
    });
    const confirm = () => screen.getByRole('button', { name: '确认 MVP' });

    expect(screen.getByRole('button', { name: '暂不评选' })).toBeEnabled();
    expect(screen.getByRole('radio', { name: '1号 一号玩家 你' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: '2号 已离房' })).toBeEnabled();
    expect(confirm()).toBeDisabled();
    fireEvent.click(screen.getAllByRole('radio')[0]!);
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.getAllByRole('radio')[0]).toBeChecked();
    fireEvent.click(screen.getAllByRole('radio')[1]!);
    expect(screen.getAllByRole('radio')[0]).not.toBeChecked();
    expect(screen.getAllByRole('radio')[1]).toBeChecked();
    fireEvent.click(confirm());
    expect(onSelect).toHaveBeenCalledWith('player-2');

    view.unmount();
    // The room group holds the MVP command: its confirm key is busy, and the picker stays open.
    render(<MvpSelectionModal viewerUserId="player-1" {...props} />, {
      wrapper: keyGroupWrapper(MVP_IN_FLIGHT),
    });
    fireEvent.click(screen.getAllByRole('radio')[1]!);
    expect(confirm()).toHaveAttribute('aria-busy', 'true');
    expect(confirm()).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: '暂不评选' })).toBeDisabled();
    fireEvent.click(confirm());
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('closes without confirming a selected candidate', () => {
    const onSelect = vi.fn<(userId: string) => Promise<void>>().mockResolvedValue(undefined);
    const onClose = vi.fn();
    render(
      <MvpSelectionModal
        viewerUserId="player-1"
        selection={selectionFor(onSelect)}
        onClose={onClose}
      />,
      {
        wrapper: keyGroupWrapper(),
      },
    );
    fireEvent.click(screen.getAllByRole('radio')[0]!);
    fireEvent.click(screen.getByRole('button', { name: '暂不评选' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
  });
});
