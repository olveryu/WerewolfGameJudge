/**
 * Relay event application: the shared landing shapes for round
 * events.
 *
 * Each applier returns the round-slice fields an event changes; the
 * game spreads them into its own state and lands its game-owned
 * fields (timestamps, roster, config) itself. Phase changes are the
 * only round-slice writers of phaseRevision besides round start and
 * return-to-lobby, which is what keeps the revision
 * contract: exactly those events advance the revision.
 */

import type { RelayChain, RelayParticipant, RelayPhase, RelayRoundSlice } from './types';

/** The round fields a round-started event carries into the slice. */
export interface RelayRoundStartFields<TEntry> {
  readonly participants: readonly RelayParticipant[];
  readonly seatOrder: readonly number[];
  readonly stepOffsets: readonly number[];
  readonly chains: readonly RelayChain<TEntry>[];
  readonly deadlineAt: number | null;
}

/** Clears every round-owned field back to the lobby shape, advancing the revision. */
export function clearRelayRound<TEntry>(slice: { readonly phaseRevision: number }): {
  readonly skippedSeats: readonly number[];
  readonly collecting: boolean;
  readonly phase: RelayPhase;
  readonly phaseRevision: number;
  readonly roundId: null;
  readonly promptWords: readonly [];
  readonly participants: readonly [];
  readonly seatOrder: readonly number[];
  readonly stepOffsets: readonly number[];
  readonly stepIndex: number;
  readonly deadlineAt: null;
  readonly readySeats: readonly number[];
  readonly chains: readonly RelayChain<TEntry>[];
  readonly gallery: null;
} {
  return {
    skippedSeats: [],
    collecting: false,
    phase: 'lobby',
    phaseRevision: slice.phaseRevision + 1,
    roundId: null,
    promptWords: [],
    participants: [],
    seatOrder: [],
    stepOffsets: [],
    stepIndex: -1,
    deadlineAt: null,
    readySeats: [],
    chains: [],
    gallery: null,
  };
}

/** Lands a round start on top of a cleared round, entering the first answering step. */
export function applyRelayRoundStarted<TEntry, TRound extends RelayRoundStartFields<TEntry>>(
  slice: { readonly phaseRevision: number; readonly roundNumber: number },
  round: TRound,
): TRound & {
  readonly skippedSeats: readonly number[];
  readonly collecting: boolean;
  readonly phase: RelayPhase;
  readonly phaseRevision: number;
  readonly stepIndex: number;
  readonly roundNumber: number;
  readonly readySeats: readonly number[];
  readonly gallery: null;
} {
  const cleared = clearRelayRound<TEntry>(slice);
  return {
    ...round,
    skippedSeats: [],
    collecting: false,
    phase: 'answering',
    phaseRevision: cleared.phaseRevision,
    stepIndex: 0,
    roundNumber: slice.roundNumber + 1,
    readySeats: [],
    gallery: null,
  };
}

/** Keep exactly one accepted entry per chain and derive the public submission order. */
export function applyRelayEntryAppended<
  TEntry extends { readonly authorSeat: number; readonly kind: string },
>(
  state: { readonly chains: readonly RelayChain<TEntry>[]; readonly stepIndex: number },
  chainId: string,
  entry: TEntry,
) {
  const chains = state.chains.map((chain) =>
    chain.id === chainId
      ? { ...chain, entries: [...chain.entries.slice(0, state.stepIndex), entry] }
      : chain,
  );
  const readySeats = relaySubmittedSeats(chains, state.stepIndex);
  return { chains, readySeats, skippedSeats: relaySkippedSeats(chains, state.stepIndex) };
}

/** Compute before projection: a hidden entry may look empty to another seat. */
function relaySkippedSeats<TEntry extends { readonly authorSeat: number; readonly kind: string }>(
  chains: readonly RelayChain<TEntry>[],
  stepIndex: number,
) {
  return chains
    .flatMap((chain) => {
      const entry = chain.entries[stepIndex];
      return entry &&
        (entry.kind === 'missed' || entry.kind === 'timeout' || entry.kind === 'empty')
        ? [entry.authorSeat]
        : [];
    })
    .sort((a, b) => a - b);
}

function relaySubmittedSeats<TEntry extends { readonly authorSeat: number }>(
  chains: readonly RelayChain<TEntry>[],
  stepIndex: number,
) {
  return chains
    .flatMap((chain) => {
      const entry = chain.entries[stepIndex];
      return entry === undefined ? [] : [entry.authorSeat];
    })
    .sort((a, b) => a - b);
}

export function assertRelaySubmissions<
  TEntry extends { readonly authorSeat: number; readonly kind: string },
>(
  state: Pick<
    RelayRoundSlice<TEntry>,
    'phase' | 'readySeats' | 'chains' | 'stepIndex' | 'deadlineAt' | 'collecting' | 'seatOrder'
  > & {
    readonly skippedSeats: readonly number[];
    readonly config: { readonly stageLimitSeconds: number | null };
  },
): void {
  const skipped = state.collecting ? relaySkippedSeats(state.chains, state.stepIndex) : [];
  if (
    state.skippedSeats.length !== skipped.length ||
    skipped.some((seat, index) => seat !== state.skippedSeats[index])
  )
    throw new Error('Relay skipped seats must match current entries');
  if (state.phase !== 'answering') {
    if (state.collecting) throw new Error('Relay collection outside answering');
    if (state.readySeats.length > 0) throw new Error('Relay submissions outside answering');
    if (state.phase === 'transition' && state.deadlineAt === null)
      throw new Error('Relay transition deadline missing');
    return;
  }
  const submitted = relaySubmittedSeats(state.chains, state.stepIndex);
  if (!state.collecting) {
    if (
      submitted.length ||
      new Set(state.readySeats).size !== state.readySeats.length ||
      state.readySeats.some((seat) => !state.seatOrder.includes(seat)) ||
      state.readySeats.length === state.chains.length ||
      (state.deadlineAt !== null) !== (state.config.stageLimitSeconds !== null)
    )
      throw new Error('Invalid relay preparation');
    return;
  }
  if (
    submitted.length !== state.readySeats.length ||
    submitted.some((seat, index) => state.readySeats[index] !== seat) ||
    state.deadlineAt !== null
  ) {
    throw new Error('Relay submitted seats and deadline must match current entries');
  }
}

/**
 * Lands a phase change: new phase fields, revision advanced, submissions
 * cleared when leaving answering. The gallery is opaque cargo for this applier — it is carried
 * from the event into the slice untouched, so each game passes (and
 * persists) its own gallery shape.
 */
export function applyRelayPhaseChanged<TGallery>(
  slice: { readonly phaseRevision: number; readonly readySeats: readonly number[] },
  event: {
    readonly phase: RelayPhase;
    readonly stepIndex: number;
    readonly deadlineAt: number | null;
    readonly gallery: TGallery;
  },
): {
  readonly skippedSeats: readonly number[];
  readonly collecting: boolean;
  readonly phase: RelayPhase;
  readonly phaseRevision: number;
  readonly stepIndex: number;
  readonly deadlineAt: number | null;
  readonly gallery: TGallery;
  readonly readySeats: readonly number[];
} {
  return {
    phase: event.phase,
    skippedSeats: [],
    collecting: false,
    phaseRevision: slice.phaseRevision + 1,
    stepIndex: event.stepIndex,
    deadlineAt: event.deadlineAt,
    gallery: event.gallery,
    readySeats: event.phase === 'answering' ? slice.readySeats : [],
  };
}
