/**
 * Who a device announces as solved: what each viewer may say about a seat, and the queue that shows
 * one announcement at a time. Every view is the engine's own projection of a played game.
 */
import type { ForeheadState, ForeheadView } from '@game-judge/game-engine/games/forehead/public';
import { act, renderHook } from '@testing-library/react';

import { useAppVisibility } from '@/features/product/hooks/useAppVisibility';
import {
  buildForeheadTestLobby,
  driveForeheadTestCommand,
  endForeheadTestGame,
  getForeheadTestAnswer,
  playForeheadTestMove,
  removeForeheadTestSeat,
  startForeheadTestGame,
  tieForeheadTestGame,
  viewForeheadAs,
  voidForeheadTestGame,
} from '@/test-utils/foreheadState';

import { listForeheadSolved, useForeheadSolvedNews } from '../useForeheadSolvedNews';

vi.mock('@/features/product/hooks/useAppVisibility', () => ({ useAppVisibility: vi.fn() }));

/** How long a notice of someone else's guess stays on screen. */
const NOTICE_MS = 3600;

/** Four humans, the host in seat 0; `seat` acts first. */
const humanTable = (seat = 0) => startForeheadTestGame(buildForeheadTestLobby({ humans: 4 }), seat);
/** The host, `u1` and two test seats; `seat` acts first. */
const botTable = (seat = 0) => startForeheadTestGame(buildForeheadTestLobby(), seat);

const solve = (state: ForeheadState) => playForeheadTestMove(state, 'solve');

describe('listForeheadSolved', () => {
  /** 2 号 solved after a question, 3 号 (a test seat) without one; 1 号 and 4 号 still guess. */
  const twoSolved = () => playForeheadTestMove(solve(botTable(1)), 'solve', false);

  it.each([
    ['the lobby', () => buildForeheadTestLobby()],
    ['a game nobody has solved yet', () => playForeheadTestMove(botTable(), 'miss')],
    [
      'the lobby after a game nobody solved',
      () => voidForeheadTestGame(startForeheadTestGame(buildForeheadTestLobby({ humans: 0 }))),
    ],
  ])('names nobody in %s', (_when, build) => {
    expect(listForeheadSolved(viewForeheadAs(build(), 'host'), 'host', null)).toEqual([]);
  });

  it('tells a player who solved, as whom, at what cost and how many still guess', () => {
    const state = twoSolved();
    expect(listForeheadSolved(viewForeheadAs(state, 'host'), 'host', null)).toEqual([
      {
        key: '1:1',
        name: '2 号小明',
        cardId: getForeheadTestAnswer(state, 1),
        penalty: 1,
        isSelf: false,
        remaining: 2,
      },
      {
        key: '1:2',
        name: '机器人3号',
        cardId: getForeheadTestAnswer(state, 2),
        penalty: 0,
        isSelf: false,
        remaining: 2,
      },
    ]);
  });

  it('knows the solver’s own seat on their device', () => {
    const state = twoSolved();
    expect(listForeheadSolved(viewForeheadAs(state, 'u1'), 'u1', null)).toMatchObject([
      { key: '1:1', cardId: getForeheadTestAnswer(state, 1), isSelf: true },
      { key: '1:2', cardId: getForeheadTestAnswer(state, 2), isSelf: false },
    ]);
  });

  it.each([
    ['a spectator', 'visitor', () => solve(humanTable(1))],
    ['a player the host removed', 'u2', () => removeForeheadTestSeat(solve(humanTable(1)), 2)],
  ])('names no card to %s', (_viewer, userId, build) => {
    expect(listForeheadSolved(viewForeheadAs(build(), userId), userId, null)).toMatchObject([
      { key: '1:1', name: '2 号小明', cardId: null, isSelf: false },
    ]);
  });

  describe('for a host acting for a test seat', () => {
    it('reads the cards from that seat’s panel', () => {
      const state = twoSolved();
      expect(listForeheadSolved(viewForeheadAs(state, 'host'), 'host', 3)).toMatchObject([
        { key: '1:1', cardId: getForeheadTestAnswer(state, 1), isSelf: false },
        { key: '1:2', cardId: getForeheadTestAnswer(state, 2), isSelf: false },
      ]);
    });

    it('names the controlled seat’s own card without calling it the host’s', () => {
      const state = twoSolved();
      expect(listForeheadSolved(viewForeheadAs(state, 'host'), 'host', 2)).toMatchObject([
        { key: '1:1', cardId: getForeheadTestAnswer(state, 1), isSelf: false },
        { key: '1:2', cardId: getForeheadTestAnswer(state, 2), isSelf: false },
      ]);
    });

    // The controlled seat's panel leaves the host's card out; the host's own solve still names it.
    it('still names the host’s own card once the host has solved', () => {
      const state = solve(botTable(0));
      expect(listForeheadSolved(viewForeheadAs(state, 'host'), 'host', 3)).toMatchObject([
        { key: '1:0', cardId: getForeheadTestAnswer(state, 0), isSelf: true },
      ]);
    });
  });

  it('reads an ended game from its result, for everyone and without the seats that left', () => {
    const ended = endForeheadTestGame(humanTable());
    if (ended.phase.kind !== 'ended') throw new Error('expected an ended game');
    const { rows } = ended.phase.result;
    const news = (seat: number, name: string, penalty: number, isSelf: boolean) => ({
      key: `1:${seat}`,
      name,
      cardId: rows.find((row) => row.seat === seat)?.cardId,
      penalty,
      isSelf,
      remaining: 0,
    });
    // 3 号 was removed before it solved.
    expect(listForeheadSolved(viewForeheadAs(ended, 'u1'), 'u1', null)).toEqual([
      news(0, '1 号房主', 1, false),
      news(1, '2 号小明', 3, true),
      news(3, '4 号小雨', 3, false),
    ]);
    expect(listForeheadSolved(viewForeheadAs(ended, 'visitor'), 'visitor', null)).toEqual([
      news(0, '1 号房主', 1, false),
      news(1, '2 号小明', 3, false),
      news(3, '4 号小雨', 3, false),
    ]);
  });
});

describe('useForeheadSolvedNews', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(useAppVisibility).mockReturnValue(true);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const elapse = (ms: number) => {
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  };

  /** The announcer on `userId`'s device; `show` is the next snapshot that device receives. */
  function watch(initial: ForeheadState, userId = 'host') {
    const hook = renderHook(
      ({ view }: { view: ForeheadView }) => useForeheadSolvedNews(view, userId, null),
      { initialProps: { view: viewForeheadAs(initial, userId) } },
    );
    return {
      show: (state: ForeheadState) => hook.rerender({ view: viewForeheadAs(state, userId) }),
      /** The seat announced, out of the key 「game:seat」. */
      seat: () => {
        const { news } = hook.result.current;
        return news === null ? null : Number(news.key.split(':')[1]);
      },
      remaining: () => hook.result.current.news?.remaining ?? null,
      close: () => {
        const { news, dismiss } = hook.result.current;
        if (news === null) throw new Error('No announcement is on screen');
        act(() => dismiss(news.key));
      },
    };
  }

  it('announces a seat once, when it first reads solved', () => {
    const playing = humanTable(1);
    const device = watch(playing);
    expect(device.seat()).toBeNull();

    const solved = solve(playing);
    device.show(solved);
    expect(device.seat()).toBe(1);
    device.close();
    expect(device.seat()).toBeNull();

    // Later snapshots still list the seat as solved.
    device.show(playForeheadTestMove(solved, 'pass'));
    expect(device.seat()).toBeNull();
  });

  it('keeps quiet about seats solved before the room was opened, and announces the next', () => {
    const before = solve(humanTable(1));
    const device = watch(before);
    expect(device.seat()).toBeNull();
    device.show(solve(before));
    expect(device.seat()).toBe(2);
  });

  it('closes a notice about someone else after 3.6 s', () => {
    const playing = humanTable(1);
    const device = watch(playing);
    device.show(solve(playing));
    elapse(NOTICE_MS - 1);
    expect(device.seat()).toBe(1);
    elapse(1);
    expect(device.seat()).toBeNull();
  });

  it('does not start the notice’s time again when the table moves on', () => {
    const playing = humanTable(1);
    const solved = solve(playing);
    const device = watch(playing);
    device.show(solved);
    elapse(NOTICE_MS - 1);
    device.show(playForeheadTestMove(solved, 'pass'));
    elapse(1);
    expect(device.seat()).toBeNull();
  });

  it('keeps a notice nobody can see, and gives it its full time once the page is back', () => {
    const playing = humanTable(1);
    const solved = solve(playing);
    const device = watch(playing);
    vi.mocked(useAppVisibility).mockReturnValue(false);
    device.show(solved);
    elapse(NOTICE_MS * 2);
    expect(device.seat()).toBe(1);
    vi.mocked(useAppVisibility).mockReturnValue(true);
    device.show(solved);
    elapse(NOTICE_MS - 1);
    expect(device.seat()).toBe(1);
    elapse(1);
    expect(device.seat()).toBeNull();
  });

  it('gives each of several notices its own time, in seat order', () => {
    const playing = humanTable(1);
    const device = watch(playing);
    device.show(solve(solve(playing)));
    expect(device.seat()).toBe(1);
    elapse(NOTICE_MS);
    expect(device.seat()).toBe(2);
    elapse(NOTICE_MS - 1);
    expect(device.seat()).toBe(2);
    elapse(1);
    expect(device.seat()).toBeNull();
  });

  it('gives the next notice its full time after one is closed by hand', () => {
    const playing = humanTable(1);
    const device = watch(playing);
    device.show(solve(solve(playing)));
    elapse(NOTICE_MS - 1);
    device.close();
    expect(device.seat()).toBe(2);
    elapse(NOTICE_MS - 1);
    expect(device.seat()).toBe(2);
    elapse(1);
    expect(device.seat()).toBeNull();
  });

  it('holds the viewer’s own until they close it, and the next notice behind it', () => {
    const playing = humanTable(0);
    const own = solve(playing);
    const device = watch(playing);
    device.show(own);
    elapse(NOTICE_MS * 2);
    expect(device.seat()).toBe(0);

    device.show(solve(own));
    elapse(NOTICE_MS * 2);
    expect(device.seat()).toBe(0);

    device.close();
    expect(device.seat()).toBe(1);
    elapse(NOTICE_MS);
    expect(device.seat()).toBeNull();
  });

  // A device back from a lost connection receives both guesses at once.
  it('puts the viewer’s own first, so closing another player’s never drops it', () => {
    const lastTwo = solve(solve(humanTable(2)));
    const device = watch(lastTwo, 'u1');
    device.show(solve(solve(lastTwo)));
    expect(device.seat()).toBe(1);
    device.close();
    expect(device.seat()).toBeNull();
  });

  it('closes them all at once when the first runs out over the ranking', () => {
    const playing = humanTable(1);
    const device = watch(playing, 'visitor');
    device.show(solve(solve(solve(solve(playing)))));
    elapse(NOTICE_MS - 1);
    expect([device.seat(), device.remaining()]).toEqual([0, 0]);
    elapse(1);
    expect(device.seat()).toBeNull();
  });

  it('announces only the last guess when it ends the game', () => {
    const last = solve(solve(solve(humanTable(1))));
    const device = watch(last, 'u1');
    device.show(solve(last));
    expect(device.seat()).toBe(0);
    device.close();
    expect(device.seat()).toBeNull();
  });

  it('does not announce a solver again when the host removes them', () => {
    const playing = humanTable(1);
    const solved = solve(playing);
    const device = watch(playing);
    device.show(solved);
    device.close();
    device.show(removeForeheadTestSeat(solved, 1));
    expect(device.seat()).toBeNull();
  });

  it('counts who is guessing now, not who was when the seat solved', () => {
    const playing = humanTable(0);
    const device = watch(playing);
    let state = solve(playing);
    device.show(state);
    expect(device.remaining()).toBe(3);
    for (const remaining of [2, 1, 0]) {
      state = solve(state);
      device.show(state);
      expect([device.seat(), device.remaining()]).toEqual([0, remaining]);
    }
  });

  it('closes them all at once when the game is over and the viewer goes on to the ranking', () => {
    const playing = humanTable(0);
    const device = watch(playing);
    device.show(solve(playing));
    device.show(solve(solve(solve(solve(playing)))));
    expect(device.seat()).toBe(0);
    device.close();
    expect(device.seat()).toBeNull();
  });

  it('drops what is on screen and what waits behind it with their game', () => {
    const own = solve(humanTable(0));
    const device = watch(humanTable(0));
    device.show(own);
    device.show(solve(own));
    const lobby = driveForeheadTestCommand(solve(own), {
      type: 'forehead.game.restart',
      gameSequence: own.gameSequence,
      expectedPhase: 'playing',
    });
    device.show(lobby);
    expect(device.seat()).toBeNull();
    device.show(startForeheadTestGame(lobby, 0));
    expect(device.seat()).toBeNull();
  });

  it('announces a solve already present in the first snapshot received from the next game', () => {
    const playing = humanTable(1);
    const device = watch(playing);
    device.show(solve(playing));
    device.close();
    expect(device.seat()).toBeNull();

    const ended = tieForeheadTestGame(playing);
    const next = startForeheadTestGame(ended, 1);
    const firstSnapshot = solve(next);
    device.show(firstSnapshot);
    expect(device.seat()).toBe(1);
    device.close();
    device.show(firstSnapshot);
    expect(device.seat()).toBeNull();
    expect(watch(firstSnapshot).seat()).toBeNull();
  });

  it('announces the same seat again in the next game', () => {
    const ended = tieForeheadTestGame(humanTable());
    const device = watch(ended);
    const next = startForeheadTestGame(ended, 1);
    device.show(next);
    expect(device.seat()).toBeNull();
    device.show(solve(next));
    expect(device.seat()).toBe(1);
  });
});
