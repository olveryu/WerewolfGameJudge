/** Fail-fast Pictionary state invariant enforcement. */
import { MAX_REPLAY_BYTES } from '../../../platform/drawing/replay';
import { PICTIONARY_GAME_TYPE } from '../../../platform/protocol/gameTypes';
import { assertRelaySubmissions } from '../../../platform/room/relay/evolve';
import { assertRelayWords, relayPromptChoices } from '../../../platform/room/relay/words';
import { isBotOccupant } from '../../../platform/room/seating';
import {
  getPictionaryExpectedKind,
  getPictionaryRelayStepCount,
  isPictionaryRoomFull,
  isValidPictionaryConfig,
  isValidPictionaryText,
  PICTIONARY_DRAWING_HEIGHT,
  PICTIONARY_DRAWING_MAX_BYTES,
  PICTIONARY_DRAWING_WIDTH,
  type PictionaryEntry,
  type PictionaryState,
} from './types';

function assertNonEmpty(value: string, label: string): void {
  if (value.length === 0) throw new Error(`${label} must be non-empty`);
}

function assertSafeTimestamp(value: number | null, label: string): void {
  if (value !== null && (!Number.isSafeInteger(value) || value < 0)) {
    throw new Error(`${label} must be null or a non-negative safe integer`);
  }
}

function assertEntry(
  state: PictionaryState,
  entry: PictionaryEntry,
  chainIndex: number,
  entryIndex: number,
): void {
  const expectedKind = getPictionaryExpectedKind(entryIndex);
  const seatOffset = state.stepOffsets[entryIndex];
  if (seatOffset === undefined) throw new Error('Pictionary relay step offset is missing');
  const expectedAuthorSeat =
    state.seatOrder[(chainIndex + seatOffset) % state.config.numberOfPlayers];
  if (entry.authorSeat !== expectedAuthorSeat) {
    throw new Error('Pictionary entry author does not match relay assignment');
  }
  const timedOut = entry.kind === 'missed' && entry.timedOut;
  if (
    timedOut &&
    (state.config.stageLimitSeconds === null ||
      (state.phase === 'answering' && entryIndex === state.stepIndex))
  ) {
    throw new Error('Pictionary timeout requires a settled timed step');
  }
  if (entryIndex === 0 && !timedOut) {
    const choices = relayPromptChoices(state, entry.authorSeat, entryIndex);
    if (choices.length && (entry.kind !== 'text' || !choices.includes(entry.text)))
      throw new Error('Invalid opening prompt');
  }
  if (entry.kind === 'missed') {
    if (entry.expectedKind !== expectedKind) {
      throw new Error('Pictionary missed entry kind does not match relay step');
    }
    return;
  }
  if (entry.kind !== expectedKind) {
    throw new Error('Pictionary entry kind does not match relay step');
  }
  if (entry.kind === 'text' && !isValidPictionaryText(entry.text)) {
    throw new Error('Pictionary text entry is invalid');
  }
  if (entry.kind === 'drawing') {
    const { media } = entry;
    if (
      media.contentType !== 'image/png' ||
      media.width !== PICTIONARY_DRAWING_WIDTH ||
      media.height !== PICTIONARY_DRAWING_HEIGHT ||
      !Number.isSafeInteger(media.byteLength) ||
      media.byteLength <= 0 ||
      media.byteLength > PICTIONARY_DRAWING_MAX_BYTES
    ) {
      throw new Error('Pictionary drawing metadata is invalid');
    }
    assertNonEmpty(media.objectKey, 'Pictionary media objectKey');
    assertNonEmpty(media.sha256, 'Pictionary media sha256');
    if (media.replay !== null) {
      const replay = media.replay;
      if (
        !Number.isSafeInteger(replay.byteLength) ||
        replay.byteLength <= 0 ||
        replay.byteLength > MAX_REPLAY_BYTES ||
        !/^[a-f0-9]{64}$/.test(replay.sha256) ||
        !Number.isSafeInteger(replay.durationMs) ||
        replay.durationMs < 2000 ||
        replay.durationMs > 8000 ||
        replay.objectKey.length === 0
      ) {
        throw new Error('Pictionary replay metadata is invalid');
      }
    }
  }
}

function assertSeats(state: PictionaryState): void {
  const userIds = new Set<string>();
  for (const [rawSeat, occupant] of Object.entries(state.roster)) {
    const seat = Number(rawSeat);
    if (!Number.isSafeInteger(seat) || String(seat) !== rawSeat || seat < 0) {
      throw new Error(`Pictionary seat key ${rawSeat} is invalid`);
    }
    if (seat >= state.config.numberOfPlayers || occupant == null || occupant.seat !== seat) {
      throw new Error(`Pictionary seat ${rawSeat} is outside the configured room`);
    }
    if (isBotOccupant(occupant)) continue;
    assertNonEmpty(occupant.userId, `Pictionary seat ${seat} userId`);
    assertNonEmpty(occupant.profile.displayName, `Pictionary seat ${seat} displayName`);
    if (userIds.has(occupant.userId)) {
      throw new Error(`Pictionary user ${occupant.userId} occupies multiple seats`);
    }
    userIds.add(occupant.userId);
  }
}

function assertRound(state: PictionaryState): void {
  if (state.roundId === null) throw new Error('Pictionary active phase requires a roundId');
  if (!isPictionaryRoomFull(state)) throw new Error('Pictionary active phase requires a full room');
  const numberOfPlayers = state.config.numberOfPlayers;
  if (
    state.participants.length !== numberOfPlayers ||
    new Set(state.participants.map((participant) => participant.seat)).size !== numberOfPlayers
  ) {
    throw new Error('Pictionary participants must snapshot every seat');
  }
  for (const participant of state.participants) {
    if (!state.seatOrder.includes(participant.seat))
      throw new Error('Pictionary participant seat is invalid');
    assertNonEmpty(participant.displayName, 'Pictionary participant name');
    const occupant = state.roster[participant.seat];
    const human = occupant != null && !isBotOccupant(occupant) ? occupant : null;
    if (participant.userId !== (human?.userId ?? null))
      throw new Error('Pictionary participant identity changed');
  }
  if (
    state.seatOrder.length !== numberOfPlayers ||
    new Set(state.seatOrder).size !== numberOfPlayers
  ) {
    throw new Error('Pictionary seatOrder must contain every configured seat exactly once');
  }
  if (state.chains.length !== numberOfPlayers) {
    throw new Error('Pictionary round must contain one chain per player');
  }
  const relayStepCount =
    state.phase === 'gallery' || state.phase === 'ended'
      ? state.stepIndex + 1
      : getPictionaryRelayStepCount(numberOfPlayers);
  if (
    state.stepOffsets.length !== relayStepCount ||
    state.stepOffsets[0] !== 0 ||
    state.stepOffsets.some(
      (offset) => !Number.isSafeInteger(offset) || offset < 0 || offset >= numberOfPlayers,
    ) ||
    new Set(state.stepOffsets.slice(0, numberOfPlayers)).size !== numberOfPlayers
  ) {
    throw new Error('Pictionary stepOffsets must visit every seat once before repeating');
  }
  state.chains.forEach((chain, chainIndex) => {
    if (chain.originSeat !== state.seatOrder[chainIndex]) {
      throw new Error('Pictionary chain order must match seatOrder');
    }
    if (
      chain.entries.length < state.stepIndex ||
      chain.entries.length > state.stepIndex + 1 ||
      (state.phase === 'transition' && chain.entries.length !== state.stepIndex + 1)
    )
      throw new Error('Pictionary entry progress is invalid');
    if (chain.entries.length > relayStepCount) {
      throw new Error('Pictionary chain exceeds the relay length');
    }
    chain.entries.forEach((entry, entryIndex) => assertEntry(state, entry, chainIndex, entryIndex));
  });
}

export function normalizePictionaryState(state: PictionaryState): PictionaryState {
  if (state.gameType !== PICTIONARY_GAME_TYPE) {
    throw new Error(`Pictionary gameType must be ${PICTIONARY_GAME_TYPE}`);
  }
  assertNonEmpty(state.roomCode, 'Pictionary roomCode');
  assertNonEmpty(state.hostUserId, 'Pictionary hostUserId');
  if (!isValidPictionaryConfig(state.config)) throw new Error('Pictionary config is invalid');
  if (!Number.isSafeInteger(state.phaseRevision) || state.phaseRevision < 0) {
    throw new Error('Pictionary phaseRevision must be a non-negative safe integer');
  }
  if (!Number.isSafeInteger(state.roundNumber) || state.roundNumber < 0) {
    throw new Error('Pictionary roundNumber must be a non-negative safe integer');
  }
  assertSafeTimestamp(state.deadlineAt, 'Pictionary deadlineAt');
  assertSeats(state);
  assertRelayWords(state, isValidPictionaryText);
  if (
    state.revealSettlementPending &&
    state.phase !== 'answering' &&
    state.phase !== 'transition'
  ) {
    throw new Error('Pictionary settlement can only be pending before the gallery');
  }

  if (state.phase === 'lobby' || state.phase === 'dealing') {
    if (
      (state.phase === 'lobby' ? state.roundId !== null : !isPictionaryRoomFull(state)) ||
      state.participants.length > 0 ||
      state.seatOrder.length > 0 ||
      state.stepOffsets.length > 0 ||
      state.stepIndex !== -1 ||
      state.deadlineAt !== null ||
      state.readySeats.length > 0 ||
      state.reservations.length > 0 ||
      state.chains.length > 0 ||
      state.gallery !== null
    ) {
      throw new Error('Pictionary lobby cannot carry round state');
    }
    return state;
  }

  assertRound(state);
  const relayStepCount =
    state.phase === 'gallery' || state.phase === 'ended'
      ? state.stepIndex + 1
      : getPictionaryRelayStepCount(state.config.numberOfPlayers);
  if (state.stepIndex < 0 || state.stepIndex >= relayStepCount) {
    throw new Error('Pictionary stepIndex is outside the round');
  }
  if (state.phase === 'gallery' || state.phase === 'ended') {
    if (state.chains.some((chain) => chain.entries.length !== relayStepCount)) {
      throw new Error('Pictionary gallery requires complete chains');
    }
    if (state.gallery === null) throw new Error('Pictionary gallery state is required');
    const position = state.gallery.chainIndex * relayStepCount + state.gallery.entryIndex;
    if (
      state.gallery.chainIndex < 0 ||
      state.gallery.chainIndex >= state.chains.length ||
      state.gallery.entryIndex < 0 ||
      state.gallery.entryIndex >= relayStepCount ||
      state.gallery.revealedPosition < position ||
      state.gallery.revealedPosition >= state.chains.length * relayStepCount
    ) {
      throw new Error('Pictionary gallery position is invalid');
    }
    assertSafeTimestamp(state.gallery.remainingMs, 'Pictionary gallery remaining time');
    assertSafeTimestamp(state.gallery.revealStartedAt, 'Pictionary gallery reveal start');
    assertSafeTimestamp(state.gallery.revealDurationMs, 'Pictionary gallery reveal duration');
  } else if (state.gallery !== null) {
    throw new Error('Pictionary gallery state is only valid during reveal');
  }
  const reservedSeats = new Set<number>();
  for (const reservation of state.reservations) {
    const chainIndex = state.chains.findIndex((chain) => chain.id === reservation.chainId);
    if (
      state.phase !== 'answering' ||
      getPictionaryExpectedKind(state.stepIndex) !== 'drawing' ||
      chainIndex < 0 ||
      state.seatOrder[
        (chainIndex + state.stepOffsets[state.stepIndex]!) % state.config.numberOfPlayers
      ] !== reservation.authorSeat ||
      reservedSeats.has(reservation.authorSeat)
    ) {
      throw new Error('Pictionary reservation must match a unique current drawing task');
    }
    reservedSeats.add(reservation.authorSeat);
  }
  assertRelaySubmissions(state);
  return state;
}
