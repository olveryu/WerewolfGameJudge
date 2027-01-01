import { type DrawbluffState } from '@game-judge/game-engine/games/drawbluff/public';

import {
  buildDrawbluffTestLobby,
  driveDrawbluffSystemCommand,
  driveDrawbluffTestCommand,
  playDrawbluffTestGameToStage,
  startDrawbluffTestGame,
} from '@/test-utils/drawbluffState';

import type { DrawbluffScreen } from './drawbluffScenes';

/** Six players at the 画里有话 table (the default six-seat room), every seat a person. */
const DRAWBLUFF_NAMES = ['小雨', '米粒', '大熊', '阿哲', '豆豆', '七七'];

/** Twelve characters: a long name that still fits the vote screen's caption. */
const DRAWBLUFF_LONG_NAME = '一二三四五六七八九十甲乙';

/** Thirty characters, the nickname limit: the reveal's person tags cut it with an ellipsis. */
const DRAWBLUFF_MAX_NAME = '春眠不觉晓处处闻啼鸟夜来风雨声花落知多少白日依山尽黄河入海流';

/** A second thirty-character name, so the artist and a fake's author both run to the limit. */
const DRAWBLUFF_MAX_NAME_B = '床前明月光疑是地上霜举头望明月低头思故乡锄禾日当午汗滴禾下土';

/** 32 UTF-16 units, the answer limit: a vote choice this long takes the whole row. */
const drawbluffLongAnswer = (seat: number) => `${seat}号的答案`.padEnd(32, '长');

/** 32 UTF-16 units, the prompt limit: the reveal's answer at its longest. */
const drawbluffLongPrompt = ({ round, seat }: { round: number; seat: number }) =>
  `第${round}轮${seat}号的题目`.padEnd(32, '长');

/** Fifteen seats, the table's maximum: three people, the rest bots the host may take over. */
const DRAWBLUFF_FIFTEEN = { names: ['小雨', '米粒', '大熊'], numberOfPlayers: 15 } as const;

/**
 * 画里有话 screens, built through the real engine. The viewer is the
 * page's user: the host (seat 1, a guesser of the first picture, unless the screen says otherwise;
 * seat 0 for the artist's view; no seat for a spectator), or, for `reveal-player` and `reveal-15`,
 * the non-host at seat 1 (`u1`, the second player). The first picture is seat 0's.
 * Reveals where someone was fooled: seat 2 falls for seat 3's fake, everyone else finds the truth
 * (`reveal-15` spreads its votes as the stress sample does). Where the samples draw a sent reaction
 * (answer submitted, voting, the host's reveal, `reveal-15`), the viewer has sent the artist a flower.
 * These references use the default unlimited stages.
 */
export function buildDrawbluffReference(screen: DrawbluffScreen): DrawbluffState {
  const sixAt = (hostSeat: number | null) =>
    buildDrawbluffTestLobby({ names: DRAWBLUFF_NAMES, numberOfPlayers: 6, hostSeat });
  const play = (
    lobby: DrawbluffState,
    target: Parameters<typeof playDrawbluffTestGameToStage>[1],
    options?: Parameters<typeof playDrawbluffTestGameToStage>[2],
  ) => playDrawbluffTestGameToStage(startDrawbluffTestGame(lobby), target, options);
  const foolSeat2: NonNullable<
    Parameters<typeof playDrawbluffTestGameToStage>[2]
  >['chooseVote'] = ({ seat, choices }) => {
    const pick = choices.find((choice) =>
      seat === 2 ? choice.authorSeat === 3 : choice.authorSeat === null,
    );
    if (pick === undefined) throw new Error('[FAIL-FAST] Drawbluff fixture has no choice to pick');
    return pick.id;
  };
  /** On seat `a`'s picture, every seat before `a - 1` falls for seat `a - 1`'s fake. */
  const foolBySeatBeforeArtist: typeof foolSeat2 = ({ seat, artistSeat, choices }) => {
    const author = seat < artistSeat - 1 ? artistSeat - 1 : null;
    const pick = choices.find((choice) => choice.authorSeat === author);
    if (pick === undefined) throw new Error('[FAIL-FAST] Drawbluff fixture has no choice to pick');
    return pick.id;
  };
  const fields = (state: DrawbluffState) => {
    if (state.match === null) throw new Error('[FAIL-FAST] Drawbluff fixture has no match');
    return { gameSequence: state.gameSequence, round: state.match.round };
  };
  /** The viewer (`userId`) sends the first picture's artist a flower, the sent state the samples draw. */
  const sendFlower = (state: DrawbluffState, userId: string) =>
    driveDrawbluffTestCommand(
      state,
      { type: 'drawbluff.reaction.submit', ...fields(state), pictureIndex: 0, reaction: 'flower' },
      userId,
    );
  /**
   * Fifteen seats, seat 0's picture: six find the truth and eight are fooled across four fakes
   * (3 · 3 · 1 · 1), the spread the stress sample draws, so the score board stays on the first screen.
   */
  const FIFTEEN_FOOLED_BY: Readonly<Record<number, number>> = {
    2: 6,
    3: 6,
    5: 6,
    8: 9,
    11: 9,
    13: 9,
    9: 8,
    14: 4,
  };
  const foolFifteen: typeof foolSeat2 = ({ seat, choices }) => {
    const author = FIFTEEN_FOOLED_BY[seat] ?? null;
    const pick = choices.find((choice) => choice.authorSeat === author);
    if (pick === undefined) throw new Error('[FAIL-FAST] Drawbluff fixture has no choice to pick');
    return pick.id;
  };

  switch (screen) {
    case 'lobby':
      return sixAt(0);
    case 'dealing':
      return startDrawbluffTestGame(sixAt(1));
    case 'deal-failed': {
      const started = startDrawbluffTestGame(sixAt(1));
      return driveDrawbluffSystemCommand(started, {
        type: 'drawbluff.words.failed',
        ...fields(started),
        reason: 'inventory',
      });
    }
    case 'word-select':
      return play(sixAt(1), 'wordSelect');
    case 'word-select-spectator':
      return play(sixAt(null), 'wordSelect');
    case 'word-chosen': {
      const dealt = play(sixAt(1), 'wordSelect');
      return driveDrawbluffTestCommand(dealt, {
        type: 'drawbluff.word.choose',
        ...fields(dealt),
        word: '第1轮题目1',
      });
    }
    case 'drawing':
      return play(sixAt(1), 'drawing');
    case 'drawn': {
      const drawing = play(sixAt(1), 'drawing');
      const reserved = driveDrawbluffTestCommand(drawing, {
        type: 'drawbluff.drawing.reserve',
        ...fields(drawing),
      });
      const reservation = reserved.match?.artworks.find(
        (item) => item.artistSeat === 1,
      )?.reservation;
      if (reservation == null) throw new Error('[FAIL-FAST] Drawbluff fixture has no reservation');
      return driveDrawbluffSystemCommand(reserved, {
        type: 'drawbluff.drawing.committed',
        ...fields(reserved),
        seat: 1,
        media: {
          entryId: reservation.entryId,
          objectKey: 'preview/1/1',
          byteLength: 1,
          sha256: 'a'.repeat(64),
        },
      });
    }
    case 'answer-drawing-failed':
    case 'answer':
      return play(sixAt(1), 'writing');
    case 'answer-duplicate': {
      const state = play(sixAt(1), 'writing');
      return driveDrawbluffTestCommand(
        state,
        {
          type: 'drawbluff.answer.submit',
          ...fields(state),
          pictureIndex: 0,
          text: '一只在跳绳的猫',
        },
        'u2',
      );
    }
    case 'answer-submitted': {
      const writing = play(sixAt(1), 'writing');
      const submitted = driveDrawbluffTestCommand(writing, {
        type: 'drawbluff.answer.submit',
        ...fields(writing),
        pictureIndex: 0,
        text: '一只在跳绳的猫',
      });
      return sendFlower(submitted, 'host');
    }
    case 'answer-artist':
      return play(sixAt(0), 'writing');
    case 'answer-spectator':
      return play(sixAt(null), 'writing');
    case 'vote':
      return sendFlower(play(sixAt(1), 'voting'), 'host');
    case 'vote-long':
      return play(
        buildDrawbluffTestLobby({
          names: DRAWBLUFF_NAMES.map((name, seat) => (seat === 0 ? DRAWBLUFF_LONG_NAME : name)),
          numberOfPlayers: 6,
          hostSeat: 1,
        }),
        'voting',
        { writeAnswer: ({ seat }) => (seat === 2 ? drawbluffLongAnswer(seat) : `假答案${seat}`) },
      );
    case 'vote-15':
      return play(buildDrawbluffTestLobby({ ...DRAWBLUFF_FIFTEEN, hostSeat: 1 }), 'voting');
    case 'vote-artist':
      return play(sixAt(0), 'voting');
    case 'vote-spectator':
      return play(sixAt(null), 'voting');
    case 'reveal-host':
      return sendFlower(play(sixAt(1), 'reveal', { chooseVote: foolSeat2 }), 'host');
    case 'reveal-player':
      // The host sits at seat 0; seat 1 (u1) is the viewer and has not reacted yet.
      return play(sixAt(0), 'reveal', { chooseVote: foolSeat2 });
    case 'reveal-15':
      return sendFlower(
        play(buildDrawbluffTestLobby({ ...DRAWBLUFF_FIFTEEN, hostSeat: 0 }), 'reveal', {
          chooseVote: foolFifteen,
        }),
        'u1',
      );
    case 'reveal-long':
      // Every text at its limit: the prompt, each fake, and the artist's and the fooling author's
      // names; seat 3's fake fools seat 2, so three long fakes go unpicked; the host has reacted.
      return sendFlower(
        play(
          buildDrawbluffTestLobby({
            names: DRAWBLUFF_NAMES.map((name, seat) =>
              seat === 0 ? DRAWBLUFF_MAX_NAME : seat === 3 ? DRAWBLUFF_MAX_NAME_B : name,
            ),
            numberOfPlayers: 6,
            hostSeat: 1,
          }),
          'reveal',
          {
            chooseVote: foolSeat2,
            writeAnswer: ({ seat }) => drawbluffLongAnswer(seat),
            promptFor: drawbluffLongPrompt,
          },
        ),
        'host',
      );
    case 'ended':
      // Distinct totals so the board crowns one champion (6000…11500, no tie).
      return play(sixAt(1), 'ended', { chooseVote: foolBySeatBeforeArtist });
  }
}
