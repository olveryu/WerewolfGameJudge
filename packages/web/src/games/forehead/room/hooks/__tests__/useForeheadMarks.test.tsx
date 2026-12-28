/**
 * The marks of one seat between a press and the room's answer: what the screen shows, which lists
 * reach the room and what is left of a list the room did not take. The table and its projection
 * are the real ones; the test decides when, and how, the room answers.
 */
import {
  FOREHEAD_REASONS,
  type ForeheadState,
} from '@game-judge/game-engine/games/forehead/public';
import { act, renderHook } from '@testing-library/react';

import type { ForeheadRoomSession } from '@/games/forehead/model/ForeheadRoomSession';
import {
  answerForeheadTestAsk,
  buildForeheadTestLobby,
  driveForeheadTestCommand,
  getForeheadTestAnswer,
  playForeheadTestMove,
  setForeheadTestMarks,
  startForeheadTestGame,
  viewForeheadAs,
} from '@/test-utils/foreheadState';
import {
  domainRejectedRoomCommand,
  rejectedRoomCommand,
  successfulRoomCommand,
  undeliveredRoomCommand,
} from '@/test-utils/roomCommand';
import { showActionAlert, showErrorToast, showNoticeToast } from '@/utils/alertPresets';

import { toForeheadStageModel } from '../../foreheadStageModel';
import { type ForeheadMarks, useForeheadMarks } from '../useForeheadMarks';

vi.mock('@/utils/alertPresets', () => ({
  showActionAlert: vi.fn(),
  showErrorToast: vi.fn(),
  showNoticeToast: vi.fn(),
}));

type Dispatch = ForeheadRoomSession['dispatch'];
type Outcome = Awaited<ReturnType<Dispatch>>;

/** How the test ends a list that is on its way to the room. */
interface Answer {
  readonly resolve: (outcome: Outcome) => void;
  readonly reject: (error: Error) => void;
}

const HOST_SEAT = 0;
/** The first test seat: `buildForeheadTestLobby` seats the host, `u1` and two bots. */
const BOT_SEAT = 2;

const playing = () => startForeheadTestGame(buildForeheadTestLobby(), HOST_SEAT);

/** The cards the host has on screen for the seat they act for; null when it has none. */
function panelOf(state: ForeheadState, controlledSeat: number | null) {
  const panel = toForeheadStageModel(viewForeheadAs(state, 'host'), controlledSeat)?.panel;
  return panel?.kind === 'active' || panel?.kind === 'solved' ? panel : null;
}

/** The host's cards apart from its own, in panel order; the first is the one a `miss` guesses. */
function missesOf(state: ForeheadState): readonly [string, string, string, ...string[]] {
  const answerId = getForeheadTestAnswer(state, HOST_SEAT);
  const [first, second, third, ...rest] =
    panelOf(state, null)?.candidateIds.filter((cardId) => cardId !== answerId) ?? [];
  if (first === undefined || second === undefined || third === undefined) {
    throw new Error('The host has too few cards');
  }
  return [first, second, third, ...rest];
}

/** The host's device: its marks, and a room that answers only when the test says so. */
function openMarks(initialState: ForeheadState) {
  let state = initialState;
  let controlledSeat: number | null = null;
  /** The lists the room has not answered. */
  let onTheirWay: Answer[] = [];
  const dispatch = vi.fn<Dispatch>(
    () =>
      new Promise((resolve, reject) => {
        onTheirWay.push({ resolve, reject });
      }),
  );
  const session = { dispatch };
  const propsNow = () => ({
    session,
    gameSequence: state.gameSequence,
    controlledSeat,
    panel: panelOf(state, controlledSeat),
  });
  const hook = renderHook(useForeheadMarks, { initialProps: propsNow() });
  const marks = (): ForeheadMarks => {
    if (hook.result.current === null) throw new Error('This seat has no marks');
    return hook.result.current;
  };
  /** Ends the one list on its way; none, or a second one beside it, fails the test. */
  const end = async (settle: (answer: Answer) => void) => {
    const [answer, ...others] = onTheirWay;
    if (answer === undefined || others.length > 0) {
      throw new Error(`Expected one list on its way, found ${onTheirWay.length}`);
    }
    onTheirWay = [];
    await act(async () => settle(answer));
  };
  const moveOn = (next: (current: ForeheadState) => ForeheadState) => {
    state = next(state);
    hook.rerender(propsNow());
  };
  /** The room takes the list on its way: the new table arrives, then the answer. */
  const accept = () => {
    const sent = dispatch.mock.lastCall;
    if (sent === undefined) throw new Error('Nothing was sent');
    const [command, options] = sent;
    moveOn((current) => driveForeheadTestCommand(current, command, 'host', options.controlledSeat));
    return end(({ resolve }) => resolve(successfulRoomCommand(viewForeheadAs(state, 'host'))));
  };
  return {
    marks,
    dispatch,
    /** Whether this seat has marks at all. */
    hasMarks: () => hook.result.current !== null,
    toggle: (cardId: string) => act(() => marks().toggle(cardId)),
    /** The lists sent so far, oldest first. */
    sentLists: () =>
      dispatch.mock.calls.map(([command]) => {
        if (command.type !== 'forehead.marks.set') throw new Error(`Unexpected ${command.type}`);
        return command.excludedIds;
      }),
    accept,
    /** The room takes every list, one after the other, until none is left to send. */
    acceptAll: async () => {
      while (onTheirWay.length > 0) await accept();
    },
    /** The list on its way ends without the room having taken it. */
    fail: (outcome: Outcome) => end(({ resolve }) => resolve(outcome)),
    crash: (error: Error) => end(({ reject }) => reject(error)),
    /** The table changes for another reason than this device's marks. */
    moveOn,
    actFor: (seat: number | null) => {
      controlledSeat = seat;
      hook.rerender(propsNow());
    },
  };
}

beforeEach(() => {
  vi.mocked(showActionAlert).mockClear();
  vi.mocked(showErrorToast).mockClear();
  vi.mocked(showNoticeToast).mockClear();
});

describe('sending', () => {
  it('shows a press at once and sends the whole list in panel order', async () => {
    const state = playing();
    const [first, second] = missesOf(state);
    const table = openMarks(setForeheadTestMarks(state, HOST_SEAT, [second]));
    expect(table.marks()).toMatchObject({
      excludedIds: new Set([second]),
      selectableCount: 23,
      total: 24,
    });

    table.toggle(first);
    expect(table.marks()).toMatchObject({
      excludedIds: new Set([first, second]),
      selectableCount: 22,
      total: 24,
    });
    expect(table.dispatch).toHaveBeenCalledExactlyOnceWith(
      {
        type: 'forehead.marks.set',
        gameSequence: state.gameSequence,
        expectedPhase: 'playing',
        seat: HOST_SEAT,
        excludedIds: [first, second],
      },
      { controlledSeat: null, label: '保存排除', durable: false },
    );
    await table.accept();
    expect(table.marks().excludedIds).toEqual(new Set([first, second]));
    expect(table.dispatch).toHaveBeenCalledOnce();
  });

  it('puts back the card pressed again, or all of them', async () => {
    const state = playing();
    const [first, second] = missesOf(state);
    const table = openMarks(setForeheadTestMarks(state, HOST_SEAT, [first, second]));
    table.toggle(first);
    expect(table.marks().excludedIds).toEqual(new Set([second]));
    await table.accept();
    act(() => table.marks().restoreAll());
    expect(table.marks()).toMatchObject({ excludedIds: new Set(), selectableCount: 24 });
    expect(table.sentLists()).toEqual([[second], []]);
  });

  it('sends one list at a time, and of those made meanwhile only the newest', async () => {
    const state = playing();
    const [first, second, third] = missesOf(state);
    const table = openMarks(state);
    table.toggle(first);
    table.toggle(second);
    table.toggle(third);
    const all = new Set([first, second, third]);
    expect(table.marks().excludedIds).toEqual(all);
    expect(table.sentLists()).toEqual([[first]]);

    await table.accept();
    // The room holds one mark by now; the screen never jumps back to it.
    expect(table.marks().excludedIds).toEqual(all);
    expect(table.sentLists()).toEqual([[first], [first, second, third]]);
    await table.accept();
    expect(table.marks().excludedIds).toEqual(all);
    expect(table.dispatch).toHaveBeenCalledTimes(2);
  });

  it('follows the room once it has answered', async () => {
    const state = playing();
    const [first, second] = missesOf(state);
    const table = openMarks(state);
    table.toggle(first);
    await table.accept();
    // Another device of the same player.
    table.moveOn((current) => setForeheadTestMarks(current, HOST_SEAT, [second]));
    expect(table.marks().excludedIds).toEqual(new Set([second]));
  });
});

describe('a list the room did not take', () => {
  it.each<[string, (state: ForeheadState) => Outcome]>([
    ['a rejection', () => rejectedRoomCommand(FOREHEAD_REASONS.finished)],
    [
      'a rule answer',
      (state) => domainRejectedRoomCommand(viewForeheadAs(state, 'host'), FOREHEAD_REASONS.phase),
    ],
    ['the end of the connection', () => ({ kind: 'cancelled', commandId: 'test-command' })],
  ])('falls back to the room without a word after %s', async (_answer, outcomeFor) => {
    const state = playing();
    const [first, second] = missesOf(state);
    const table = openMarks(setForeheadTestMarks(state, HOST_SEAT, [first]));
    table.toggle(second);
    await table.fail(outcomeFor(state));
    expect(table.marks().excludedIds).toEqual(new Set([first]));
    expect(table.dispatch).toHaveBeenCalledOnce();
    for (const show of [showActionAlert, showErrorToast, showNoticeToast]) {
      expect(show).not.toHaveBeenCalled();
    }
  });

  it('falls back and says so when it never arrived', async () => {
    const state = playing();
    const table = openMarks(state);
    table.toggle(missesOf(state)[0]);
    await table.fail(undeliveredRoomCommand());
    expect(table.marks().excludedIds).toEqual(new Set());
    expect(showErrorToast).toHaveBeenCalledExactlyOnceWith('保存排除失败', expect.any(String));
  });

  it('offers the way out when the room is gone', async () => {
    const state = playing();
    const table = openMarks(state);
    table.toggle(missesOf(state)[0]);
    await table.fail({ kind: 'unavailable', commandId: 'test-command' });
    expect(table.marks().excludedIds).toEqual(new Set());
    expect(showActionAlert).toHaveBeenCalledExactlyOnceWith(
      '保存排除失败',
      expect.any(String),
      expect.objectContaining({ text: '返回首页' }),
    );
  });

  it('reports a send that broke, and still sends the next press', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const state = playing();
    const [first, second] = missesOf(state);
    const table = openMarks(state);
    table.toggle(first);
    await table.crash(new Error('broken link'));
    expect(table.marks().excludedIds).toEqual(new Set());
    expect(showErrorToast).toHaveBeenCalledExactlyOnceWith('保存排除失败', expect.any(String));

    table.toggle(second);
    await table.accept();
    expect(table.marks().excludedIds).toEqual(new Set([second]));
    expect(table.sentLists()).toEqual([[first], [second]]);
  });

  it('gives way to the newer list, which has both marks', async () => {
    const state = playing();
    const [first, second] = missesOf(state);
    const table = openMarks(state);
    table.toggle(first);
    table.toggle(second);
    await table.fail(undeliveredRoomCommand());
    expect(table.marks().excludedIds).toEqual(new Set([first, second]));
    // Nothing is lost yet, so there is nothing to tell.
    expect(showErrorToast).not.toHaveBeenCalled();
    await table.accept();
    expect(table.marks().excludedIds).toEqual(new Set([first, second]));
    expect(table.sentLists()).toEqual([[first], [first, second]]);
  });

  it('sends nothing more once the player has left the room', async () => {
    const state = playing();
    const [first, second] = missesOf(state);
    const table = openMarks(state);
    table.toggle(first);
    table.toggle(second);
    await table.fail({ kind: 'cancelled', commandId: 'test-command' });
    expect(table.sentLists()).toEqual([[first]]);
    expect(table.marks().excludedIds).toEqual(new Set());
  });
});

describe('which cards can be marked', () => {
  it('drops a card that was guessed wrong while its mark was on its way', async () => {
    const state = answerForeheadTestAsk(playing(), false);
    const [wrongId, second, third] = missesOf(state);
    const table = openMarks(state);
    table.toggle(wrongId);
    table.moveOn((current) => playForeheadTestMove(current, 'miss'));
    expect(table.marks()).toMatchObject({ excludedIds: new Set(), selectableCount: 23 });
    expect(() => table.marks().toggle(wrongId)).toThrow('[FAIL-FAST]');

    table.toggle(third);
    table.toggle(second);
    await table.accept();
    expect(table.sentLists()).toEqual([[wrongId], [second, third]]);
    await table.accept();
    expect(table.marks()).toMatchObject({
      excludedIds: new Set([second, third]),
      selectableCount: 21,
    });
  });

  it('keeps the marks of a solved seat to read, without its own card', () => {
    const state = playing();
    const [first, second] = missesOf(state);
    // Its own card was crossed out by mistake.
    const marked = setForeheadTestMarks(state, HOST_SEAT, [
      first,
      getForeheadTestAnswer(state, HOST_SEAT),
    ]);
    const table = openMarks(playForeheadTestMove(marked, 'solve'));
    expect(table.marks().excludedIds).toEqual(new Set([first]));
    expect(() => table.marks().toggle(second)).toThrow('[FAIL-FAST]');
    expect(() => table.marks().restoreAll()).toThrow('[FAIL-FAST]');
    expect(table.dispatch).not.toHaveBeenCalled();
  });

  it('has none for a viewer without cards', () => {
    expect(openMarks(buildForeheadTestLobby()).hasMarks()).toBe(false);
  });
});

describe('another seat or game on screen', () => {
  it('shows and sends the marks of the test seat the host controls', async () => {
    const state = playing();
    const [first, second] = missesOf(state);
    const table = openMarks(state);
    table.toggle(first);
    table.actFor(BOT_SEAT);
    expect(table.marks()).toMatchObject({ excludedIds: new Set(), total: 25 });
    await table.accept();

    table.toggle(second);
    expect(table.dispatch).toHaveBeenLastCalledWith(
      expect.objectContaining({ seat: BOT_SEAT, excludedIds: [second] }),
      expect.objectContaining({ controlledSeat: BOT_SEAT }),
    );
    await table.accept();
    expect(table.marks().excludedIds).toEqual(new Set([second]));
    table.actFor(null);
    expect(table.marks().excludedIds).toEqual(new Set([first]));
  });

  it('loses no mark when the host marks for one seat and then for another', async () => {
    const state = playing();
    const [first, second, third] = missesOf(state);
    const table = openMarks(state);
    table.toggle(first);
    // Still waiting for the first list when the host moves on to a test seat.
    table.toggle(second);
    table.actFor(BOT_SEAT);
    table.toggle(third);
    expect(table.marks().excludedIds).toEqual(new Set([third]));
    table.actFor(null);
    expect(table.marks().excludedIds).toEqual(new Set([first, second]));
    expect(table.dispatch).toHaveBeenCalledOnce();

    await table.acceptAll();
    expect(table.marks().excludedIds).toEqual(new Set([first, second]));
    table.actFor(BOT_SEAT);
    expect(table.marks().excludedIds).toEqual(new Set([third]));
  });

  it('starts the next game clean, whatever was still on its way', () => {
    const state = playing();
    // Enough cards that two deals of 24 out of 36 always share some of them.
    const [last, ...marked] = missesOf(state).slice(0, 16);
    if (last === undefined) throw new Error('The host has too few cards');
    const table = openMarks(setForeheadTestMarks(state, HOST_SEAT, marked));
    table.toggle(last);
    table.moveOn((current) =>
      startForeheadTestGame(
        driveForeheadTestCommand(current, {
          type: 'forehead.game.restart',
          gameSequence: current.gameSequence,
          expectedPhase: 'playing',
        }),
      ),
    );
    expect(table.marks()).toMatchObject({ excludedIds: new Set(), selectableCount: 24 });
  });
});
