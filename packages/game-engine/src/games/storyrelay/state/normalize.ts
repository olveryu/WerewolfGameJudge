/** Story Relay semantic invariants; invalid persisted or evolved states fail explicitly. */

import {
  assertStateIdentity,
  createStateInvariant,
  type StateInvariant,
} from '../../../platform/protocol/stateInvariant';
import { assertRelaySubmissions } from '../../../platform/room/relay/evolve';
import { assertRelayWords, relayPromptChoices } from '../../../platform/room/relay/words';
import { countOccupiedSeats, isBotOccupant, isBotSeat } from '../../../platform/room/seating';
import {
  isValidStoryRelayConfig,
  isValidStoryRelayText,
  type StoryRelayHumanSeat,
  type StoryRelayState,
} from './types';

const invariant: StateInvariant = createStateInvariant('Story Relay');

/** Validates authoritative state without repairing or dropping submitted stories. */
export function normalizeStoryRelayState(state: StoryRelayState): StoryRelayState {
  assertStateIdentity(state, 'storyrelay', 'Story Relay');
  invariant(isValidStoryRelayConfig(state.config), 'configuration');
  const count = state.config.numberOfPlayers;
  const isSeat = (seat: number) => Number.isSafeInteger(seat) && seat >= 0 && seat < count;
  invariant(
    Number.isSafeInteger(state.phaseRevision) && state.phaseRevision >= 0,
    'phase revision',
  );
  invariant(Number.isSafeInteger(state.roundNumber) && state.roundNumber >= 0, 'round number');
  invariant(
    state.deadlineAt === null || (Number.isSafeInteger(state.deadlineAt) && state.deadlineAt >= 0),
    'deadline',
  );
  const entries = Object.entries(state.roster);
  invariant(
    entries.every(
      ([seat, occupant]) =>
        occupant != null &&
        isSeat(Number(seat)) &&
        occupant.seat === Number(seat) &&
        (isBotOccupant(occupant) || occupant.profile.displayName.trim().length > 0),
    ),
    'roster seats',
  );
  const users = entries.filter(
    (entry): entry is [string, StoryRelayHumanSeat] => entry[1] != null && !isBotOccupant(entry[1]),
  );
  invariant(
    new Set(users.map(([, occupant]) => occupant.userId)).size === users.length,
    'duplicate user',
  );
  invariant(
    state.readySeats.every(isSeat) && new Set(state.readySeats).size === state.readySeats.length,
    'readiness',
  );
  invariant(
    !state.revealSettlementPending || state.phase === 'answering' || state.phase === 'transition',
    'settlement pending outside round',
  );
  assertRelayWords(state, isValidStoryRelayText);
  if (state.phase === 'lobby' || state.phase === 'dealing') {
    invariant(
      (state.phase === 'lobby'
        ? state.roundId === null
        : countOccupiedSeats(state.roster) === count) &&
        state.startedAt === null &&
        state.stepIndex === -1 &&
        state.chains.length === 0 &&
        state.participants.length === 0 &&
        state.seatOrder.length === 0 &&
        state.stepOffsets.length === 0,
      'lobby round data',
    );
    invariant(
      state.deadlineAt === null &&
        state.gallery === null &&
        state.completedAt === null &&
        state.readySeats.length === 0,
      'lobby progress',
    );
    return state;
  }
  invariant(state.roundId !== null && state.roundNumber > 0, 'round identity');
  invariant(
    state.startedAt !== null && Number.isSafeInteger(state.startedAt) && state.startedAt >= 0,
    'start time',
  );
  invariant(countOccupiedSeats(state.roster) === count, 'occupied seats');
  invariant(
    state.participants.length === count &&
      new Set(state.participants.map((participant) => participant.seat)).size === count &&
      state.participants.every((participant) => {
        const occupant = state.roster[participant.seat];
        return (
          isSeat(participant.seat) &&
          participant.displayName.trim().length > 0 &&
          (participant.userId === null
            ? isBotSeat(state.roster, participant.seat)
            : occupant != null &&
              !isBotOccupant(occupant) &&
              occupant.userId === participant.userId)
        );
      }),
    'participants',
  );
  invariant(
    state.seatOrder.length === count &&
      state.seatOrder.every(isSeat) &&
      new Set(state.seatOrder).size === count,
    'seat order',
  );
  invariant(
    state.stepOffsets.length === count &&
      state.stepOffsets[0] === 0 &&
      state.stepOffsets.every(isSeat) &&
      new Set(state.stepOffsets).size === count,
    'offsets',
  );
  invariant(
    Number.isSafeInteger(state.stepIndex) && state.stepIndex >= 0 && state.stepIndex < count,
    'step index',
  );
  invariant(
    state.chains.length === count && new Set(state.chains.map((chain) => chain.id)).size === count,
    'chains',
  );
  const entryIds = new Set<string>();
  state.chains.forEach((chain, chainIndex) => {
    invariant(chain.originSeat === state.seatOrder[chainIndex], 'origin');
    invariant(
      chain.entries.length >= state.stepIndex && chain.entries.length <= state.stepIndex + 1,
      'entry progress',
    );
    if (['transition', 'gallery', 'ended'].includes(state.phase))
      invariant(chain.entries.length === state.stepIndex + 1, 'settled entries');
    chain.entries.forEach((entry, entryIndex) => {
      invariant(
        entry.authorSeat === state.seatOrder[(chainIndex + state.stepOffsets[entryIndex]!) % count],
        'author',
      );
      invariant(!entryIds.has(entry.id), 'duplicate entry');
      entryIds.add(entry.id);
      invariant(
        Number.isSafeInteger(entry.submittedAt) && entry.submittedAt >= 0,
        'submitted time',
      );
      if (entry.kind === 'text') invariant(isValidStoryRelayText(entry.text), 'text');
      if (entry.kind === 'timeout') {
        invariant(
          state.config.stageLimitSeconds !== null &&
            (state.phase !== 'answering' || entryIndex < state.stepIndex),
          'timeout outside settled timed step',
        );
      } else if (entryIndex === 0) {
        const choices = relayPromptChoices(state, entry.authorSeat, entryIndex);
        invariant(
          choices.length === 0 ||
            (entry.kind === 'text' && choices.some((word) => entry.text.includes(word))),
          'opening prompt',
        );
      }
    });
  });
  if (state.phase === 'ended') invariant(state.deadlineAt === null, 'untimed phase');
  const isComplete =
    state.phase !== 'answering' &&
    state.stepIndex === count - 1 &&
    state.chains.every((chain) => chain.entries.length === count);
  invariant((state.completedAt !== null) === isComplete, 'completion');
  if (state.phase === 'gallery' || state.phase === 'ended') {
    invariant(isComplete && state.gallery !== null, 'gallery requires completed round');
    invariant(
      Number.isSafeInteger(state.gallery.position) &&
        state.gallery.position >= 0 &&
        state.gallery.position <= state.gallery.revealedPosition &&
        Number.isSafeInteger(state.gallery.revealedPosition) &&
        state.gallery.revealedPosition < count * count,
      'gallery position',
    );
    invariant(
      (state.gallery.revealStartedAt === null ||
        (Number.isSafeInteger(state.gallery.revealStartedAt) &&
          state.gallery.revealStartedAt >= 0)) &&
        Number.isSafeInteger(state.gallery.revealDurationMs) &&
        state.gallery.revealDurationMs >= 0,
      'gallery reveal timing',
    );
  } else invariant(state.gallery === null, 'unexpected gallery');
  assertRelaySubmissions(state);
  return state;
}
