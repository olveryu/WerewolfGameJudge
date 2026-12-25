/**
 * Builds a shareable report from Decrypto's ended, public state.
 */

import {
  DECRYPTO_GAME_TYPE,
  DECRYPTO_TEAMS,
  type DecryptoGame,
  type DecryptoState,
  getDecryptoViewModel,
} from '@game-judge/game-engine/games/decrypto/public';

import book from '@/assets/journal/book.webp';
import lock from '@/assets/journal/lock.webp';
import medal from '@/assets/journal/medal.webp';
import { gameGuideCover } from '@/features/navigation/model/gameBoxArt';
import { rankingAvatarForPlayer } from '@/features/room/model/rankingAvatar';
import { REVIEW_GENERATED_FOOTER } from '@/features/room/review/reviewCopy';
import type {
  ReviewRosterRow,
  ReviewTimelineStep,
  RoomReviewDocument,
} from '@/features/room/review/types';

import { roundComparison } from '../model/decryptoNotes';
import { decryptoPortrait } from '../model/decryptoPortrait';
import { DECRYPTO_TEAM_NAMES, DECRYPTO_TEAM_TONES, otherTeam } from '../model/decryptoTask';

function outcomeText(outcome: NonNullable<DecryptoGame['outcome']>): string {
  return outcome === 'shared' ? '平局加赛后共同获胜' : `${DECRYPTO_TEAM_NAMES[outcome]}获胜`;
}

function participantRows(state: DecryptoState, game: DecryptoGame): readonly ReviewRosterRow[] {
  const seats = getDecryptoViewModel(state, null).seats;
  return seats.map((seat) => {
    const team = game.assignments[seat.seat];
    if (team === undefined)
      throw new Error(`Decrypto review is missing team for seat ${seat.seat}`);
    const won = game.outcome === 'shared' || game.outcome === team;
    const portrait = decryptoPortrait(state.roster, seat.seat);
    return {
      seat: seat.seat,
      avatar: rankingAvatarForPlayer(portrait),
      seatTone: DECRYPTO_TEAM_TONES[team],
      name: seat.displayName,
      role: DECRYPTO_TEAM_NAMES[team],
      status: won ? (game.outcome === 'shared' ? '共同获胜' : '获胜') : '未获胜',
      statusTone: won ? 'good' : 'muted',
      isOut: false,
    };
  });
}

function roundTimeline(game: DecryptoGame): ReviewTimelineStep[] {
  return Array.from({ length: game.round }, (_, index) => {
    const round = index + 1;
    return {
      title: `第 ${round} 轮`,
      tone: 'neutral',
      lines: [],
      comparisons: DECRYPTO_TEAMS.map((team) => {
        const row = game.history[team].find((item) => item.round === round);
        if (!row) throw new Error(`[FAIL-FAST] Missing ${team} round ${round}`);
        return roundComparison(row, DECRYPTO_TEAM_NAMES[team]);
      }),
    };
  });
}

function tiebreakTimeline(game: DecryptoGame): ReviewTimelineStep | null {
  if (game.tiebreakGuesses.blue === null && game.tiebreakGuesses.purple === null) return null;
  const verdicts = DECRYPTO_TEAMS.map((team) => {
    const guesses = game.tiebreakGuesses[team];
    const judgements = game.tiebreakJudgements[team];
    const target = otherTeam(team);
    const words = game.keywords?.[target];
    if (guesses === null || judgements === null || !words)
      throw new Error(`Decrypto review is missing ${team} tiebreak judgements`);
    const correctCount = judgements.filter(Boolean).length;
    return {
      heading: `${DECRYPTO_TEAM_NAMES[team]}猜${DECRYPTO_TEAM_NAMES[target]} · 判对 ${correctCount} 个`,
      rows: guesses.map((guess, index) => {
        const word = words[index];
        const mark = judgements[index];
        if (word === undefined || mark === undefined)
          throw new Error(`[FAIL-FAST] Missing ${team} tiebreak comparison ${index}`);
        return { number: index + 1, tone: DECRYPTO_TEAM_TONES[team], guess, word, mark };
      }),
    };
  });
  return { title: '平局加赛', tone: 'highlight', lines: [], verdicts };
}

function scoreItems(game: DecryptoGame) {
  return DECRYPTO_TEAMS.map((team) => ({
    flag: DECRYPTO_TEAM_TONES[team],
    label: DECRYPTO_TEAM_NAMES[team],
    value: `拦截 ${game.interceptions[team]} · 误解 ${game.miscommunications[team]}`,
  }));
}

/** Builds the review document after terminal settlement; incomplete state is an error. */
export function toDecryptoReviewDocument(input: {
  readonly state: DecryptoState;
  readonly roomCode: string;
}): RoomReviewDocument {
  const { state, roomCode } = input;
  if (state.phase.kind !== 'ended') {
    throw new Error(`[FAIL-FAST] Decrypto review built in phase ${state.phase.kind}`);
  }
  const game = state.phase.game;
  if (game.outcome === null || game.keywords === null)
    throw new Error('[FAIL-FAST] Decrypto ended review is missing its outcome or keywords');
  const { keywords } = game;
  const history = roundTimeline(game);
  const tiebreak = tiebreakTimeline(game);
  if (tiebreak !== null) history.push(tiebreak);
  return {
    presentation: 'journal',
    roundKey: `game-${state.gameSequence}`,
    kicker: `解码战 · 第 ${state.gameSequence} 局`,
    fileStem: `${DECRYPTO_GAME_TYPE}-${roomCode}-${state.gameSequence}`,
    footer: REVIEW_GENERATED_FOOTER,
    pages: [
      {
        key: 'result',
        label: null,
        blocks: [
          {
            kind: 'hero',
            illustration: gameGuideCover('decrypto'),
            headline: [{ kind: 'text', text: outcomeText(game.outcome) }],
            tone: game.outcome === 'shared' ? 'highlight' : DECRYPTO_TEAM_TONES[game.outcome],
            stamps: [],
            byline: `共进行 ${game.round} 轮`,
          },
          {
            kind: 'stats',
            items: scoreItems(game),
          },
          { kind: 'section', title: '两队关键词', illustration: lock },
          {
            kind: 'facts',
            layout: {
              columns: keywords.blue.length,
              headings: DECRYPTO_TEAMS.map((team) => DECRYPTO_TEAM_NAMES[team]),
            },
            items: DECRYPTO_TEAMS.flatMap((team) =>
              keywords[team].map((word, index) => ({
                label: `${DECRYPTO_TEAM_NAMES[team]}关键词 ${index + 1}`,
                number: index + 1,
                tone: DECRYPTO_TEAM_TONES[team],
                value: word,
              })),
            ),
          },
          { kind: 'section', title: '对局记录', illustration: book },
          { kind: 'timeline', steps: history },
          { kind: 'section', title: '参与者', illustration: medal },
          { kind: 'roster', columns: 1, rows: participantRows(state, game) },
        ],
      },
    ],
  };
}
