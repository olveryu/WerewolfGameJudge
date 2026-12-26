/**
 * 「恢复全部排除」 in the room menu: which seats have the entry, and what it asks before every card
 * that seat crossed out comes back. The seats and their marks come from real games.
 */
import type { ForeheadState } from '@game-judge/game-engine/games/forehead/public';

import {
  buildForeheadTestLobby,
  endForeheadTestGame,
  getForeheadTestMiss,
  playForeheadTestMove,
  removeForeheadTestSeat,
  setForeheadTestMarks,
  startForeheadTestGame,
  viewForeheadAs,
} from '@/test-utils/foreheadState';
import { pressRoomKey, roomKeyState } from '@/test-utils/keyGroup';

import { buildForeheadRestoreMarksEntry } from '../foreheadRoomAdapter';
import { toForeheadStageModel } from '../foreheadStageModel';
import type { ForeheadMarks } from '../hooks/useForeheadMarks';

const HOST_SEAT = 0;
/** The first test seat: `buildForeheadTestLobby` seats the host, `u1` and two bots. */
const BOT_SEAT = 2;

const playing = () => startForeheadTestGame(buildForeheadTestLobby(), HOST_SEAT);

/** The entry on `userId`'s device, with the marks of the seat that device acts for. */
function entryFor(state: ForeheadState, userId = 'host', controlledSeat: number | null = null) {
  const stage = toForeheadStageModel(viewForeheadAs(state, userId), controlledSeat);
  const panel = stage?.panel;
  const restoreAll = vi.fn();
  const marks: ForeheadMarks | null =
    panel?.kind === 'active' || panel?.kind === 'solved'
      ? {
          excludedIds: new Set(panel.excludedIds),
          selectableCount:
            panel.candidateIds.length - panel.wrongIds.length - panel.excludedIds.length,
          total: panel.candidateIds.length,
          toggle: vi.fn(),
          restoreAll,
        }
      : null;
  return { entry: buildForeheadRestoreMarksEntry(stage, marks), restoreAll };
}

/** Crosses out the first `count` cards of a seat. */
function markCards(state: ForeheadState, seat: number, count: number): ForeheadState {
  if (state.phase.kind !== 'playing') throw new Error('expected a running game');
  const player = state.phase.match.players.find((entry) => entry.seat === seat);
  if (player === undefined) throw new Error(`Forehead seat ${seat} has no player`);
  return setForeheadTestMarks(state, seat, player.candidateIds.slice(0, count));
}

describe('buildForeheadRestoreMarksEntry', () => {
  it.each([
    ['in the lobby', () => buildForeheadTestLobby(), 'host'],
    ['once the game has ended', () => endForeheadTestGame(playing()), 'host'],
    ['for a spectator', playing, 'visitor'],
    ['for a player the host removed', () => removeForeheadTestSeat(playing(), 1), 'u1'],
    [
      'for a solved seat, whose marks are only read',
      () => playForeheadTestMove(markCards(playing(), HOST_SEAT, 2), 'solve'),
      'host',
    ],
  ])('has no entry %s', (_viewer, build, userId) => {
    expect(entryFor(build(), userId).entry).toBeNull();
  });

  it('says there is nothing to restore while no card is crossed out', () => {
    expect(roomKeyState(entryFor(playing()).entry)).toEqual({
      kind: 'blocked',
      reason: '没有手动排除的牌',
    });
  });

  // The room locks a wrong card for good: this entry never offers it back.
  it('does not count a card guessed wrong', () => {
    const state = playing();
    const marked = setForeheadTestMarks(state, HOST_SEAT, [getForeheadTestMiss(state, HOST_SEAT)]);
    expect(roomKeyState(entryFor(marked).entry)).toMatchObject({ kind: 'ready' });
    // The miss is the very card that was crossed out.
    const missed = playForeheadTestMove(marked, 'miss');
    expect(roomKeyState(entryFor(missed).entry)).toMatchObject({ kind: 'blocked' });
  });

  it('asks with the number of cards, then restores them all', () => {
    const { entry, restoreAll } = entryFor(markCards(playing(), HOST_SEAT, 3));
    expect(entry).toMatchObject({
      label: '恢复全部排除',
      confirmation: {
        title: '恢复全部排除？',
        body: '手动排除的 3 张牌回到可选；猜错的牌不变。',
        confirmLabel: '恢复',
      },
    });
    pressRoomKey(entry);
    expect(restoreAll).toHaveBeenCalledOnce();
  });

  // An open question about other cards than the ones on screen has to close.
  it('asks another question for another count and for a controlled test seat', () => {
    const state = markCards(markCards(playing(), HOST_SEAT, 2), BOT_SEAT, 2);
    const own = entryFor(state).entry;
    const controlled = entryFor(state, 'host', BOT_SEAT).entry;
    const oneMore = entryFor(markCards(state, HOST_SEAT, 3)).entry;
    expect(controlled?.confirmation?.body).toBe(own?.confirmation?.body);
    const subjects = [own, controlled, oneMore].map((entry) => entry?.confirmation?.subject);
    expect(subjects).not.toContain(undefined);
    expect(new Set(subjects).size).toBe(subjects.length);
  });
});
