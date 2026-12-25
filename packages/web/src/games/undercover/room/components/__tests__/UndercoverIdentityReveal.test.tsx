/**
 * Undercover word-card reveal: the hidden identity for word holders, the blank's own card, the
 * takeover row, the confirm/close key, and the one indistinguishability rule — a civilian's and
 * the undercover's own card differ only by the word.
 */
import type { UndercoverWordCard } from '@game-judge/game-engine/games/undercover/public';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ROLE_VIEWED_ACTION_KEY } from '@/features/room/controllers/useRoleViewing';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { keyGroupWrapper } from '@/test-utils/keyGroup';
import { TESTIDS } from '@/testids';

import type { UndercoverRoundControls } from '../../hooks/useUndercoverRoundControls';
import { UndercoverIdentityReveal } from '../UndercoverIdentityReveal';
import { toUndercoverIdentityReveal } from '../UndercoverRoleCardAdapter';

const wordCard: UndercoverWordCard = { kind: 'word', seat: 2, word: '苹果' };
const blankCard: UndercoverWordCard = { kind: 'blank', seat: 0 };

function notInReveal(): never {
  throw new Error('Not part of the word-card reveal');
}

/** The reveal reads only the card controls; the round's other actions fail if touched. */
function controls(
  overrides: Partial<UndercoverRoundControls> & Pick<UndercoverRoundControls, 'card'>,
): UndercoverRoundControls {
  return {
    controlledSeat: null,
    entrance: 'review',
    canViewCard: true,
    shouldConfirm: false,
    openCard: notInReveal,
    closeCard: notInReveal,
    acknowledgeKey: { onClick: vi.fn() },
    markAllBotsViewed: notInReveal,
    begin: notInReveal,
    isSelecting: false,
    openingKey: 'closed',
    selectedSeat: null,
    revealKey: { key: 'undercover-reveal', label: '揭晓并出局', action: async () => notInReveal() },
    selectSeat: notInReveal,
    cancelRevelation: notInReveal,
    start: notInReveal,
    retry: notInReveal,
    restart: notInReveal,
    allowRepeated: notInReveal,
    ...overrides,
  };
}

function infoColumn(): HTMLElement {
  const info = document.querySelector('.identity-reveal-info');
  if (!(info instanceof HTMLElement)) throw new Error('Missing the reveal info column');
  return info;
}

describe('UndercoverIdentityReveal', () => {
  it('shows the word with a hidden identity for word holders', () => {
    render(
      <UndercoverIdentityReveal controls={controls({ card: wordCard })} isControlled={false} />,
    );

    expect(screen.getByTestId(TESTIDS.undercoverWordModal)).toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.undercoverWord)).toHaveTextContent('苹果');
    expect(within(infoColumn()).getByText('?')).toBeInTheDocument();
    expect(within(infoColumn()).queryByText('接管提示')).toBeNull();
  });

  it('tells the blank card holder that they are the blank', () => {
    render(
      <UndercoverIdentityReveal controls={controls({ card: blankCard })} isControlled={false} />,
    );

    expect(screen.getByTestId(TESTIDS.undercoverWord)).toHaveTextContent('你是白板');
    expect(within(infoColumn()).getByText('白板')).toBeInTheDocument();
  });

  it('shows the takeover row while driving a bot seat', () => {
    render(<UndercoverIdentityReveal controls={controls({ card: wordCard })} isControlled />);

    expect(within(infoColumn()).getByText('正在接管 3 号 · 机器人')).toBeInTheDocument();
  });

  it('records the view with 「知道了」 while the card still needs confirming', async () => {
    const confirm = vi.fn(async () => true);
    const roundControls = controls({
      card: wordCard,
      shouldConfirm: true,
      acknowledgeKey: { submit: commandSubmitKey(ROLE_VIEWED_ACTION_KEY, '确认词卡', confirm) },
    });
    render(<UndercoverIdentityReveal controls={roundControls} isControlled={false} />, {
      wrapper: keyGroupWrapper(),
    });

    await userEvent.click(screen.getByTestId(TESTIDS.roleCardConfirmButton));
    expect(confirm).toHaveBeenCalledOnce();
  });

  it('closes with 「知道了」 once the card is on record', async () => {
    const close = vi.fn();
    const roundControls = controls({ card: wordCard, acknowledgeKey: { onClick: close } });
    render(<UndercoverIdentityReveal controls={roundControls} isControlled={false} />);

    await userEvent.click(screen.getByTestId(TESTIDS.roleCardConfirmButton));
    expect(close).toHaveBeenCalledOnce();
  });
});

describe('toUndercoverIdentityReveal', () => {
  it('gives a civilian and the undercover the same card but for the word', () => {
    const civilian = toUndercoverIdentityReveal({ kind: 'word', seat: 1, word: '苹果' }, false);
    const undercover = toUndercoverIdentityReveal({ kind: 'word', seat: 1, word: '梨' }, false);

    expect(undercover).toEqual({
      ...civilian,
      face: { kind: 'undercoverWord', word: '梨', takeover: false },
    });
  });

  it('keeps the win condition off the own card: only 「玩法」', () => {
    for (const card of [wordCard, blankCard]) {
      const labels = toUndercoverIdentityReveal(card, false).role.description.map((f) => f.label);
      expect(labels).toEqual(['玩法']);
    }
  });
});
