/** The room notepad dialog edits and persists this room's notes and clears them on confirm. */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AlertHost } from '@/components/AlertHost';
import { NotepadDialog } from '@/games/werewolf/components/NotepadDialog';
import {
  getWerewolfNotepadRoundId,
  readWerewolfNotepad,
} from '@/games/werewolf/services/notepadRepository';
import { buildWerewolfTestState } from '@/test-utils/werewolfState';

function renderNotepad(onClose: () => void = () => undefined) {
  render(
    <>
      <NotepadDialog
        activeNotepadRoom={{
          userId: 'user-1',
          roomId: 'room-1234',
          gameState: buildWerewolfTestState({
            roomCode: '1234',
            templateRoles: ['wolf', 'seer', 'villager'],
          }),
        }}
        open
        onClose={onClose}
        onExitComplete={() => undefined}
      />
      <AlertHost />
    </>,
  );
}

describe('NotepadDialog', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('edits seat notes, guesses and sheriff tags, persists them, and clears them', async () => {
    const user = userEvent.setup();
    renderNotepad();
    const owner = { userId: 'user-1', roomId: 'room-1234' };
    const roundId = getWerewolfNotepadRoundId(undefined);

    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    await user.type(screen.getByRole('textbox', { name: '2号发言' }), '跳预言家');
    await user.click(screen.getByRole('button', { name: '2号上警' }));
    await user.click(screen.getByRole('button', { name: '2号 角色猜测：未选择' }));
    const picker = screen.getByRole('dialog', { name: '座位 2 · 角色猜测' });
    await user.click(within(picker).getByRole('button', { name: '预' }));

    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: '座位 2 · 角色猜测' })).toBeNull(),
    );
    expect(screen.getByRole('button', { name: '2号 角色猜测：预' })).toBeVisible();
    expect(screen.getByRole('button', { name: '2号上警' })).toHaveAttribute('aria-pressed', 'true');
    expect(readWerewolfNotepad(owner, roundId, 3)).toMatchObject({
      kind: 'found',
      state: {
        playerNotes: { 2: '跳预言家' },
        handStates: { 2: true },
        roleGuesses: { 2: 'seer' },
      },
    });

    // Clearing asks first: cancelling keeps every note, confirming clears them.
    await user.click(screen.getByRole('button', { name: '清除笔记' }));
    const cancelDialog = await screen.findByRole('alertdialog', { name: '清除本局笔记？' });
    await user.click(within(cancelDialog).getByRole('button', { name: '取消' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.getByRole('textbox', { name: '2号发言' })).toHaveValue('跳预言家');

    await user.click(screen.getByRole('button', { name: '清除笔记' }));
    const confirmDialog = await screen.findByRole('alertdialog', { name: '清除本局笔记？' });
    await user.click(within(confirmDialog).getByRole('button', { name: '清除' }));
    expect(screen.getByRole('textbox', { name: '2号发言' })).toHaveValue('');
    expect(readWerewolfNotepad(owner, roundId, 3)).toEqual({ kind: 'missing' });
  });

  it('closes only the role guess opened over the notepad panel and returns focus to the seat', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderNotepad(onClose);
    const panel = screen.getByRole('dialog', { name: '笔记' });
    const seat = screen.getByRole('button', { name: '2号 角色猜测：未选择' });
    await user.click(seat);
    expect(screen.getByRole('dialog', { name: '座位 2 · 角色猜测' })).toBeInTheDocument();

    await user.keyboard('{Escape}');

    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: '座位 2 · 角色猜测' })).toBeNull(),
    );
    expect(screen.getByRole('dialog', { name: '笔记' })).toBe(panel);
    expect(onClose).not.toHaveBeenCalled();
    await waitFor(() => expect(seat).toHaveFocus());
  });
});
