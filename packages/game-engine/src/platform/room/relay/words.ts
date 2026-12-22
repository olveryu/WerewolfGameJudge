/** Private relay opening prompts, in contiguous groups by seat (including bot seats). */
import { ADULT_WORDS_FIELD, DEFAULT_INCLUDES_ADULT_WORDS } from '../../config/configSchema';
import { type CommandContext, resolveSystemActorEffectId } from '../../engine';
import { DRAWING_WORD_CHOICE_COUNT } from '../drawingWordChoices';
import {
  findRosterSeatByUserId,
  getBotSeats,
  getHumanSeatMap,
  type RosterMap,
  type SeatOccupant,
} from '../seating';
import type { RelayChain, RelayPhase } from './types';

export interface RelayWordConfig {
  readonly wordSource: 'normal' | 'absurd' | 'free';
  readonly includesAdultWords: boolean;
}

export const RELAY_WORD_DEFAULTS = {
  wordSource: 'normal',
  includesAdultWords: DEFAULT_INCLUDES_ADULT_WORDS,
} as const;

export function relayWordFields(freeLabel: string) {
  return {
    wordSource: {
      kind: 'choice',
      label: '题目来源',
      options: [
        { value: 'normal', label: '正常' },
        { value: 'absurd', label: '离谱' },
        { value: 'free', label: freeLabel },
      ],
    },
    includesAdultWords: ADULT_WORDS_FIELD,
  } as const;
}

interface RelayWordState {
  readonly config: RelayWordConfig & { readonly numberOfPlayers: number };
  readonly phase: RelayPhase;
  readonly roundId: string | null;
  readonly promptWords: readonly string[];
  readonly dealFailed: boolean;
}

export type RelayWordCommand<TGame extends string> =
  | {
      readonly type: `${TGame}.words.dealt`;
      readonly roundId: string;
      readonly words: readonly string[];
    }
  | { readonly type: `${TGame}.words.failed`; readonly roundId: string };

export type RelayDealEffect<TGame extends string> = {
  readonly type: `${TGame}.words.deal`;
  readonly payload: {
    readonly roundId: string;
    readonly wordSource: 'normal' | 'absurd';
    readonly includesAdultWords: boolean;
    readonly count: number;
    readonly participantUserIds: readonly string[];
  };
};

export function relayDealEffect<TGame extends string>(
  state: RelayWordState & { readonly gameType: TGame; readonly roster: RosterMap<SeatOccupant> },
  roundId: string,
): RelayDealEffect<TGame> | null {
  const { wordSource, includesAdultWords, numberOfPlayers } = state.config;
  if (wordSource === 'free') return null;
  return {
    type: `${state.gameType}.words.deal`,
    payload: {
      roundId,
      wordSource,
      includesAdultWords,
      count: numberOfPlayers * DRAWING_WORD_CHOICE_COUNT,
      participantUserIds: Object.values(getHumanSeatMap(state.roster, numberOfPlayers)).map(
        ({ userId }) => userId,
      ),
    },
  };
}

function validWords(words: readonly string[], accepts: (word: string) => boolean) {
  return (
    new Set(words).size === words.length &&
    words.every((word) => word.trim() === word && word.length > 0 && accepts(word))
  );
}

export function relayDealRejection(
  state: RelayWordState,
  command: RelayWordCommand<string>,
  context: CommandContext,
  accepts: (word: string) => boolean,
  invalidPhase: string,
  invalidText: string,
): string | null {
  const actor = resolveSystemActorEffectId(context);
  if (actor.kind === 'rejected') return actor.reason;
  if (state.phase !== 'dealing' || command.roundId !== state.roundId) return invalidPhase;
  if (
    'words' in command &&
    (command.words.length !== state.config.numberOfPlayers * DRAWING_WORD_CHOICE_COUNT ||
      !validWords(command.words, accepts))
  )
    return invalidText;
  return null;
}

export function assertRelayWords(
  state: RelayWordState & { readonly stepIndex: number },
  accepts: (word: string) => boolean,
  isView: boolean,
): void {
  const { wordSource, numberOfPlayers } = state.config;
  if (state.dealFailed && state.phase !== 'lobby') throw new Error('Stale relay deal failure');
  if (state.phase === 'dealing' && (wordSource === 'free' || !state.roundId))
    throw new Error('Relay deal requires a word bank and round identity');
  const needsWords = state.phase !== 'lobby' && state.phase !== 'dealing' && wordSource !== 'free';
  if (isView && needsWords && state.stepIndex === 0 && state.phase !== 'transition') {
    const visible = state.promptWords.filter((word) => word !== '');
    if (
      state.promptWords.length !== numberOfPlayers * DRAWING_WORD_CHOICE_COUNT ||
      !validWords(visible, accepts)
    )
      throw new Error('Invalid private relay prompts');
    for (let seat = 0; seat < numberOfPlayers; seat++) {
      const length = relayPromptChoices(state, seat, 0).length;
      if (length !== 0 && length !== DRAWING_WORD_CHOICE_COUNT)
        throw new Error('Incomplete private relay prompts');
    }
    return;
  }
  const expected = needsWords && !isView ? numberOfPlayers * DRAWING_WORD_CHOICE_COUNT : 0;
  if (state.promptWords.length !== expected || !validWords(state.promptWords, accepts))
    throw new Error('Invalid relay prompt words');
}

export function relayPromptChoices(state: RelayWordState, seat: number, stepIndex: number) {
  if (stepIndex !== 0) return [];
  const start = seat * DRAWING_WORD_CHOICE_COUNT;
  return state.promptWords.slice(start, start + DRAWING_WORD_CHOICE_COUNT).filter(Boolean);
}

/** Keep entry counts for progress, but never broadcast another seat's unrevealed work. */
export function projectRelayWork<TEntry>(
  state: RelayWordState & {
    readonly roster: RosterMap<SeatOccupant>;
    readonly hostUserId: string;
    readonly stepIndex: number;
    readonly stepOffsets: readonly number[];
    readonly seatOrder: readonly number[];
    readonly chains: readonly RelayChain<TEntry>[];
    readonly gallery: { readonly revealedPosition: number } | null;
  },
  userId: string,
  hide: (entry: TEntry) => TEntry,
) {
  const count = state.config.numberOfPlayers;
  const seat = findRosterSeatByUserId(state.roster, count, userId);
  const seats = new Set(userId === state.hostUserId ? getBotSeats(state.roster) : []);
  if (seat !== null) seats.add(seat);
  const promptWords =
    state.stepIndex === 0 && state.phase !== 'transition'
      ? state.promptWords.map((word, index) =>
          seats.has(Math.floor(index / DRAWING_WORD_CHOICE_COUNT)) ? word : '',
        )
      : [];
  const chains = state.chains.map((chain, index) => {
    const offset = state.stepOffsets[state.stepIndex];
    if (offset === undefined) throw new Error('Missing relay task assignment');
    const authorSeat = state.seatOrder[(index + offset) % count];
    const controlsTask = authorSeat !== undefined && seats.has(authorSeat);
    return {
      ...chain,
      entries: chain.entries.map((entry, step) => {
        const visible =
          state.gallery === null
            ? controlsTask && step >= state.stepIndex - 1
            : state.phase === 'ended' ||
              index * (state.stepIndex + 1) + step <= state.gallery.revealedPosition;
        return visible ? entry : hide(entry);
      }),
    };
  });
  return { promptWords, chains };
}
