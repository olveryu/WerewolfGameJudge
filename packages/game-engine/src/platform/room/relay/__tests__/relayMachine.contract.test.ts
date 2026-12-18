/**
 * Relay Chain Machine — shared contract (E1).
 *
 * These propositions are the machine's contract for every relay
 * game: the rotation visits every chain exactly once per seat, the
 * task projection exposes only the immediately previous entry, the
 * gallery reveal never retreats and its timers freeze and restore
 * exactly, and only phase-bearing landings advance the revision.
 * Games pin their own assembly against the same machine in their
 * per-game contract files (storyrelay: relayChain.contract.test.ts).
 */

import { commit, type Decision, type GameCompletionPayload } from '../../../engine';
import { createRelayAssignment } from '../assignment';
import {
  applyRelayPhaseChanged,
  applyRelayRoundStarted,
  applyRelayTaskReady,
  clearRelayRound,
} from '../evolve';
import { controlRelayGallery, moveRelayGallery, relayTextRevealDuration } from '../gallery';
import { getRelayTaskForSeat } from '../tasks';
import type {
  RelayEventKit,
  RelayGalleryState,
  RelayPhase,
  RelayRoundSlice,
  RelayShape,
} from '../types';

interface TestEntry {
  readonly id: string;
  readonly authorSeat: number;
  readonly text: string;
}

type TestEvent =
  | {
      readonly type: 'phase.changed';
      readonly phase: RelayPhase;
      readonly stepIndex: number;
      readonly deadlineAt: number | null;
      readonly gallery: RelayGalleryState | null;
    }
  | { readonly type: 'task.ready'; readonly seat: number; readonly isReady: boolean }
  | { readonly type: 'entries.appended'; readonly chainId: string; readonly entry: TestEntry }
  | { readonly type: 'round.completed'; readonly completedAt: number };

interface TestEffect {
  readonly type: 'game.completed';
  readonly payload: GameCompletionPayload;
}

const REASONS = {
  phase: 'test_phase_invalid',
  task: 'test_task_changed',
  submitted: 'test_already_submitted',
  text: 'test_text_invalid',
  deadline: 'test_deadline_not_reached',
  manual: 'test_manual_paging',
} as const;

function testKit(shape: RelayShape): RelayEventKit<TestEntry, TestEvent, TestEffect> {
  return {
    reasons: REASONS,
    shape,
    revealDuration: (entry) => relayTextRevealDuration(entry.text),
    commit: (events, effects = []) => commit({ events, effects }),
    phaseChanged: (phase, deadlineAt, stepIndex, gallery) => ({
      type: 'phase.changed',
      phase,
      stepIndex,
      deadlineAt,
      gallery,
    }),
    taskReady: (seat, isReady) => ({ type: 'task.ready', seat, isReady }),
    entryAppended: (chainId, entry) => ({ type: 'entries.appended', chainId, entry }),
    roundCompleted: (completedAt) => ({ type: 'round.completed', completedAt }),
    completionEffect: (payload) => ({ type: 'game.completed', payload }),
  };
}

describe('relay rotation contract', () => {
  const options = {
    seedSuffix: ':contract',
    minPlayers: 4,
    maxPlayers: 20,
    rangeError: 'contract range',
  } as const;

  it.each([4, 5, 6, 9, 20])(
    'offsets are a permutation starting at 0 and every seat visits every chain once (N=%i)',
    (numberOfPlayers) => {
      const { seatOrder, stepOffsets } = createRelayAssignment(numberOfPlayers, 'seed', options);
      expect(new Set(seatOrder).size).toBe(numberOfPlayers);
      expect(stepOffsets).toHaveLength(numberOfPlayers);
      expect(stepOffsets[0]).toBe(0);
      expect(new Set(stepOffsets).size).toBe(numberOfPlayers);
      for (const offset of stepOffsets) {
        expect(offset).toBeGreaterThanOrEqual(0);
        expect(offset).toBeLessThan(numberOfPlayers);
      }
      for (let chainIndex = 0; chainIndex < numberOfPlayers; chainIndex += 1) {
        const authors = stepOffsets.map(
          (offset) => seatOrder[(chainIndex + offset) % numberOfPlayers],
        );
        expect(authors[0]).toBe(seatOrder[chainIndex]);
        expect(new Set(authors).size).toBe(numberOfPlayers);
      }
    },
  );
});

describe('relay task projection contract', () => {
  const entries: TestEntry[] = [0, 1, 2, 3].map((index) => ({
    id: `entry-${index}`,
    authorSeat: index,
    text: `secret-${index}`,
  }));
  const state: RelayRoundSlice<TestEntry> = {
    phase: 'settling',
    phaseRevision: 0,
    roundId: 'round-1',
    roundNumber: 1,
    participants: [],
    seatOrder: [0, 1, 2, 3],
    stepOffsets: [0, 1, 3, 2],
    stepIndex: 2,
    deadlineAt: null,
    readySeats: [],
    chains: [0, 1, 2, 3].map((chainIndex) => ({
      id: `chain-${chainIndex}`,
      originSeat: chainIndex,
      entries: chainIndex === 3 ? entries : [],
    })),
    gallery: null,
  };

  it('exposes only the immediately previous entry of the seat chain', () => {
    const seen: TestEntry[] = [];
    const task = getRelayTaskForSeat(state, 2, 4, (entry) => {
      seen.push(entry);
      return { text: entry.text };
    });
    if (task === null) throw new Error('Expected a task');
    expect(seen).toEqual([entries[1]]);
    expect(task.previousEntry).toEqual({ text: 'secret-1' });
    expect(task.chainId).toBe('chain-3');
    expect(task.isSubmitted).toBe(true);
  });

  it('exposes nothing at the first step', () => {
    const task = getRelayTaskForSeat({ ...state, stepIndex: 0 }, 2, 4, (entry) => ({
      text: entry.text,
    }));
    if (task === null) throw new Error('Expected a task');
    expect(task.previousEntry).toBeNull();
  });
});

describe('relay gallery contract', () => {
  const shape: RelayShape = {
    numberOfPlayers: 4,
    transitionDurationSeconds: 0,
    galleryItemDurationSeconds: 10,
  };

  function galleryState(gallery: RelayGalleryState, deadlineAt: number | null) {
    return {
      phase: 'gallery',
      phaseRevision: 0,
      roundId: 'round-1',
      roundNumber: 1,
      participants: [],
      seatOrder: [0, 1, 2, 3],
      stepOffsets: [0, 1, 3, 2],
      stepIndex: 3,
      deadlineAt,
      readySeats: [],
      chains: [0, 1, 2, 3].map((index) => ({
        id: `chain-${index}`,
        originSeat: index,
        entries: [0, 1, 2, 3].map((item) => ({
          id: `${index}-${item}`,
          authorSeat: item,
          text: 'hello',
        })),
      })),
      gallery,
    } satisfies RelayRoundSlice<TestEntry>;
  }

  function phaseEvent(decision: Decision<TestEvent, TestEffect>) {
    if (decision.kind !== 'commit') throw new Error('Expected a commit');
    const event = decision.events[0];
    if (event === undefined || event.type !== 'phase.changed')
      throw new Error('Expected a phase event');
    return event;
  }

  it('keeps the reveal monotonic across advance and rewind', () => {
    const kit = testKit(shape);
    const start = galleryState(
      {
        position: 0,
        revealedPosition: 0,
        isPlaying: true,
        remainingMs: null,
        revealStartedAt: 0,
        revealDurationMs: 400,
      },
      10_000,
    );
    const advanced = phaseEvent(moveRelayGallery(kit, start, 1, 0));
    expect(advanced.gallery).toMatchObject({ position: 1, revealedPosition: 1 });
    const rewound = phaseEvent(
      moveRelayGallery(
        kit,
        { ...start, gallery: advanced.gallery, deadlineAt: advanced.deadlineAt },
        -1,
        0,
      ),
    );
    expect(rewound.gallery).toMatchObject({
      position: 0,
      revealedPosition: 1,
      revealStartedAt: null,
      revealDurationMs: 0,
    });
  });

  it('freezes the remaining time on pause and restores it on resume', () => {
    const kit = testKit(shape);
    const playing = galleryState(
      {
        position: 1,
        revealedPosition: 1,
        isPlaying: true,
        remainingMs: null,
        revealStartedAt: null,
        revealDurationMs: 0,
      },
      14_000,
    );
    const paused = phaseEvent(controlRelayGallery(kit, playing, 'pause', 10_000));
    expect(paused.gallery).toMatchObject({ isPlaying: false, remainingMs: 4_000 });
    expect(paused.deadlineAt).toBeNull();
    const resumed = phaseEvent(
      controlRelayGallery(
        kit,
        { ...playing, gallery: paused.gallery, deadlineAt: null },
        'resume',
        90_000,
      ),
    );
    expect(resumed.gallery).toMatchObject({ isPlaying: true, remainingMs: null });
    expect(resumed.deadlineAt).toBe(94_000);
  });

  it('rejects resume in manual paging mode', () => {
    const kit = testKit({ ...shape, galleryItemDurationSeconds: null });
    const manual = galleryState(
      {
        position: 1,
        revealedPosition: 1,
        isPlaying: false,
        remainingMs: null,
        revealStartedAt: null,
        revealDurationMs: 0,
      },
      null,
    );
    expect(controlRelayGallery(kit, manual, 'resume', 0)).toEqual({
      kind: 'reject',
      reason: REASONS.manual,
    });
  });

  it('finishes at the final cell in the ended phase', () => {
    const kit = testKit(shape);
    const start = galleryState(
      {
        position: 3,
        revealedPosition: 3,
        isPlaying: true,
        remainingMs: null,
        revealStartedAt: null,
        revealDurationMs: 0,
      },
      10_000,
    );
    const finished = phaseEvent(controlRelayGallery(kit, start, 'finish', 0));
    expect(finished.phase).toBe('ended');
    expect(finished.gallery).toMatchObject({
      position: 15,
      revealedPosition: 15,
      revealStartedAt: null,
      revealDurationMs: 0,
    });
  });

  it('lets animation run while paused and freezes only the hold remainder', () => {
    const kit = testKit(shape);
    const start = galleryState(
      {
        position: 0,
        revealedPosition: 0,
        isPlaying: true,
        remainingMs: null,
        revealStartedAt: 0,
        revealDurationMs: 400,
      },
      10_400,
    );
    const paused = phaseEvent(controlRelayGallery(kit, start, 'pause', 100));
    expect(paused.gallery?.remainingMs).toBe(10_000);
    expect(paused.gallery).toMatchObject({ revealStartedAt: 0, revealDurationMs: 400 });
    const resumedEarly = phaseEvent(
      controlRelayGallery(
        kit,
        { ...start, gallery: paused.gallery, deadlineAt: null },
        'resume',
        200,
      ),
    );
    expect(resumedEarly.deadlineAt).toBe(10_400);
    const resumedLate = phaseEvent(
      controlRelayGallery(
        kit,
        { ...start, gallery: paused.gallery, deadlineAt: null },
        'resume',
        5_000,
      ),
    );
    expect(resumedLate.deadlineAt).toBe(15_000);
    const pausedAfterReveal = phaseEvent(controlRelayGallery(kit, start, 'pause', 4_400));
    expect(pausedAfterReveal.gallery?.remainingMs).toBe(6_000);
  });

  it('anchors only first reveals and never replays revisited items', () => {
    const kit = testKit(shape);
    const start = galleryState(
      {
        position: 0,
        revealedPosition: 0,
        isPlaying: true,
        remainingMs: null,
        revealStartedAt: 0,
        revealDurationMs: 400,
      },
      10_400,
    );
    const advanced = phaseEvent(moveRelayGallery(kit, start, 1, 500));
    expect(advanced.gallery).toMatchObject({
      position: 1,
      revealedPosition: 1,
      revealStartedAt: 500,
      revealDurationMs: 400,
    });
    expect(advanced.deadlineAt).toBe(10_900);
    const rewound = phaseEvent(
      moveRelayGallery(
        kit,
        { ...start, gallery: advanced.gallery, deadlineAt: advanced.deadlineAt },
        -1,
        600,
      ),
    );
    expect(rewound.gallery).toMatchObject({
      position: 0,
      revealedPosition: 1,
      revealStartedAt: null,
      revealDurationMs: 0,
    });
    expect(rewound.deadlineAt).toBe(10_600);
    const revisited = phaseEvent(
      moveRelayGallery(
        kit,
        { ...start, gallery: rewound.gallery, deadlineAt: rewound.deadlineAt },
        1,
        700,
      ),
    );
    expect(revisited.gallery).toMatchObject({
      position: 1,
      revealedPosition: 1,
      revealStartedAt: null,
      revealDurationMs: 0,
    });
    expect(revisited.deadlineAt).toBe(10_700);
    const pausedRevisit = phaseEvent(
      controlRelayGallery(
        kit,
        { ...start, gallery: revisited.gallery, deadlineAt: revisited.deadlineAt },
        'pause',
        800,
      ),
    );
    expect(pausedRevisit.gallery?.remainingMs).toBe(9_900);
    const next = phaseEvent(
      moveRelayGallery(
        kit,
        { ...start, gallery: revisited.gallery, deadlineAt: revisited.deadlineAt },
        1,
        900,
      ),
    );
    expect(next.gallery).toMatchObject({
      position: 2,
      revealedPosition: 2,
      revealStartedAt: 900,
      revealDurationMs: 400,
    });
    expect(next.deadlineAt).toBe(11_300);
  });

  it('does not replay the latest item after a rewind during its active reveal', () => {
    const kit = testKit(shape);
    const revealing = galleryState(
      {
        position: 1,
        revealedPosition: 1,
        isPlaying: true,
        remainingMs: null,
        revealStartedAt: 1_000,
        revealDurationMs: 400,
      },
      11_400,
    );
    const rewound = phaseEvent(moveRelayGallery(kit, revealing, -1, 1_100));
    expect(rewound.gallery).toMatchObject({
      position: 0,
      revealedPosition: 1,
      revealStartedAt: null,
      revealDurationMs: 0,
    });
    expect(rewound.deadlineAt).toBe(11_100);
    const forward = phaseEvent(
      moveRelayGallery(
        kit,
        { ...revealing, gallery: rewound.gallery, deadlineAt: rewound.deadlineAt },
        1,
        1_200,
      ),
    );
    expect(forward.gallery).toMatchObject({
      position: 1,
      revealedPosition: 1,
      revealStartedAt: null,
      revealDurationMs: 0,
    });
    expect(forward.deadlineAt).toBe(11_200);
  });

  it('counts text graphemes and clamps its reveal time', () => {
    expect(relayTextRevealDuration('')).toBe(0);
    expect(relayTextRevealDuration('👨‍👩‍👧‍👦')).toBe(400);
    expect(relayTextRevealDuration('x'.repeat(7))).toBe(560);
    expect(relayTextRevealDuration('x'.repeat(200))).toBe(8000);
  });
});

describe('relay revision contract', () => {
  it('advances the revision exactly on phase, start and clear landings', () => {
    const slice = { phaseRevision: 7, roundNumber: 2 };
    expect(
      applyRelayPhaseChanged(slice, {
        phase: 'settling',
        stepIndex: 0,
        deadlineAt: null,
        gallery: null,
      }).phaseRevision,
    ).toBe(8);
    expect(clearRelayRound(slice).phaseRevision).toBe(8);
    const started = applyRelayRoundStarted(slice, {
      roundId: 'round-2',
      participants: [],
      seatOrder: [0, 1, 2, 3],
      stepOffsets: [0, 1, 3, 2],
      chains: [],
    });
    expect(started.phaseRevision).toBe(8);
    expect(started.deadlineAt).toBeNull();
    expect(started.roundNumber).toBe(3);
    expect(applyRelayTaskReady([0], { seat: 1, isReady: true, deadlineAt: null })).toEqual({
      readySeats: [0, 1],
      deadlineAt: null,
    });
  });
});

describe('relay readySeats canonical order', () => {
  it('inserts a ready seat at its ascending position, not in arrival order', () => {
    expect(applyRelayTaskReady([2], { seat: 0, isReady: true, deadlineAt: null })).toEqual({
      readySeats: [0, 2],
      deadlineAt: null,
    });
    expect(applyRelayTaskReady([0, 2], { seat: 1, isReady: true, deadlineAt: null })).toEqual({
      readySeats: [0, 1, 2],
      deadlineAt: null,
    });
    expect(applyRelayTaskReady([0, 2], { seat: 3, isReady: true, deadlineAt: null })).toEqual({
      readySeats: [0, 2, 3],
      deadlineAt: null,
    });
    expect(applyRelayTaskReady([0, 1, 2], { seat: 1, isReady: false, deadlineAt: null })).toEqual({
      readySeats: [0, 2],
      deadlineAt: null,
    });
  });
});
