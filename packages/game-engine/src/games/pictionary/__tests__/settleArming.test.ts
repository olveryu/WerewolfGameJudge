/**
 * Settle arming invariant — pictionary (phase-expiry redesign §5.1).
 *
 * Every decision that writes a deadline returns exactly one
 * settle.due effect whose pin equals the evolved state's phase
 * identity (round, revision, step, deadline); every decision that
 * writes no deadline (or a null deadline) returns none. The pin is
 * always read off the evolved state, never hand-computed in the
 * test, so a wrong +1 at any arming point fails here.
 */

import { describe, expect, it } from 'vitest';

import { createEngineSession } from '../../../platform/engine/__tests__/engineSession';
import type {
  PictionaryCommand,
  PictionaryCommandInput,
  PictionaryInternalCommand,
} from '../commands/types';
import { REASON_PICTIONARY_PHASE_NOT_EXPIRED } from '../domain/reasons';
import type { PictionaryEffect } from '../effects/types';
import { pictionaryEngine } from '../engine';
import { parsePictionaryState } from '../state/parseState';
import {
  DEFAULT_PICTIONARY_CONFIG,
  getPictionaryExpectedKind,
  PICTIONARY_DRAWING_HEIGHT,
  PICTIONARY_DRAWING_WIDTH,
} from '../state/types';
import { bindPictionaryCommand } from './commandBinding';

type PictionaryInput = PictionaryCommandInput | PictionaryInternalCommand;

const NUMBER_OF_PLAYERS = 4;

function game(stageLimitSeconds: number | null = null) {
  const session = createEngineSession(pictionaryEngine, {
    config: {
      ...DEFAULT_PICTIONARY_CONFIG,
      wordSource: 'free',
      stageLimitSeconds,
      numberOfPlayers: NUMBER_OF_PLAYERS,
      transitionDurationSeconds: 5,
      galleryItemDurationSeconds: 10,
    },
    create: { hostUserId: 'user-0', roomCode: '2468' },
    parse: parsePictionaryState,
  });
  const send = (input: PictionaryInput, userId = 'user-0') => {
    const context = session.context(userId);
    return session.sendAs(bindPictionaryCommand(session.state, input, context), context);
  };
  for (let seat = 0; seat < NUMBER_OF_PLAYERS; seat += 1) {
    send(
      { type: 'room.seat.take', seat, profile: { displayName: `玩家 ${seat + 1}` } },
      `user-${seat}`,
    );
  }
  const ready = (seat: number, value = true) =>
    session.send(
      {
        type: 'pictionary.task.ready',
        roundId: session.state.roundId!,
        stepIndex: session.state.stepIndex,
        ready: value,
      },
      `user-${seat}`,
    );
  const lock = () => {
    for (let seat = 0; seat < NUMBER_OF_PLAYERS; seat += 1) ready(seat);
    session.setNow(session.state.deadlineAt!);
    session.sendAs({ type: 'pictionary.phase.settleExpired' }, session.systemContext('lock'));
    expect(session.state.collecting).toBe(true);
  };
  return { session, send, ready, lock };
}

function effectsOf(
  session: ReturnType<typeof game>['session'],
  run: () => void,
): readonly PictionaryEffect[] {
  const before = session.effects.length;
  run();
  return session.effects.slice(before);
}

function expectSingleSettle(
  session: ReturnType<typeof game>['session'],
  effects: readonly PictionaryEffect[],
): void {
  const settles = effects.filter((effect) => effect.type === 'pictionary.settle.due');
  expect(settles).toHaveLength(1);
  const settle = settles[0];
  if (settle === undefined) throw new Error('Expected one settle effect');
  const state = session.state;
  if (state.roundId === null || state.deadlineAt === null) {
    throw new Error('Expected an armed phase identity after the decision');
  }
  expect(settle).toEqual({
    type: 'pictionary.settle.due',
    payload: {
      roundId: state.roundId,
      phaseRevision: state.phaseRevision,
      stepIndex: state.stepIndex,
      deadlineAt: state.deadlineAt,
    },
  });
}

function expectNoSettle(effects: readonly PictionaryEffect[]): void {
  expect(effects.filter((effect) => effect.type === 'pictionary.settle.due')).toHaveLength(0);
}

describe('Pictionary settle arming invariant', () => {
  it('collects after lock without inventing blanks and protects receipts from late skips', () => {
    const { session, send, ready } = game(30);
    const settle = () => {
      session.setNow(session.state.deadlineAt!);
      expectNoSettle(
        effectsOf(session, () => {
          session.sendAs(
            { type: 'pictionary.phase.settleExpired' },
            session.systemContext('settle'),
          );
        }),
      );
    };
    expectSingleSettle(
      session,
      effectsOf(session, () => send({ type: 'pictionary.game.begin' })),
    );
    expect(session.state.deadlineAt).toBe(session.now() + 30_000);
    ready(0);
    ready(0, false);
    expect(session.state.readySeats).toEqual([]);
    const skip = (seat: number) =>
      ({
        type: 'pictionary.task.skip',
        stepIndex: session.state.stepIndex,
        roundId: session.state.roundId!,
        seat,
      }) as const;
    expect(session.decide(skip(2), 'user-0').kind).toBe('reject');
    settle();
    expect(session.state.collecting).toBe(true);
    expect(session.state.chains.every((chain) => !chain.entries.length)).toBe(true);
    send({ type: 'pictionary.text.submit', text: 'last' });
    send({ type: 'pictionary.task.empty.submit' }, 'user-1');
    expect(session.decide(skip(0), 'user-0').kind).toBe('reject');
    expect(session.decide(skip(2), 'user-1').kind).toBe('reject');
    session.send(skip(2), 'user-0');
    const context = session.context('user-0');
    const late = bindPictionaryCommand(
      session.state,
      { type: 'pictionary.text.submit', text: 'late' },
      context,
    );
    expect(session.decideAs(late, context).kind).toBe('reject');
    session.send(skip(3), 'user-0');
    const entries = session.state.chains.map((chain) => chain.entries[0]);
    expect(entries).toContainEqual(expect.objectContaining({ authorSeat: 0, text: 'last' }));
    expect(entries.find((entry) => entry?.authorSeat === 1)).not.toHaveProperty('timedOut');
    expect(entries.filter((entry) => entry?.kind === 'missed' && entry.timedOut)).toHaveLength(2);
    session.setNow(session.state.deadlineAt!);
    session.sendAs({ type: 'pictionary.phase.settleExpired' }, session.systemContext('transition'));
    expect(session.state.deadlineAt).toBe(session.now() + 30_000);
    settle();
    send({ type: 'pictionary.drawing.reserve' });
    expect(session.state.reservations[0]?.uploadDeadlineAt).toBeNull();
    for (let seat = 0; seat < 4; seat += 1) session.send(skip(seat), 'user-0');
    expect(session.state.reservations).toEqual([]);
    for (const chain of session.state.chains) {
      expect(chain.entries[1]).toMatchObject({
        kind: 'missed',
        expectedKind: 'drawing',
        timedOut: true,
      });
    }
  });

  it('leaves answering untimed at round start', () => {
    const { session, send } = game();
    const effects = effectsOf(session, () => {
      send({ type: 'pictionary.game.begin' });
    });
    expectNoSettle(effects);
    expect(session.state.deadlineAt).toBeNull();
    expect(session.state.phase).toBe('answering');
    expect(session.state.stepIndex).toBe(0);
  });

  it('arms once on the last submission, not on replacement', () => {
    const { session, send, ready } = game();
    send({ type: 'pictionary.game.begin' });
    for (let seat = 0; seat < NUMBER_OF_PLAYERS - 1; seat += 1) {
      const effects = effectsOf(session, () => {
        ready(seat);
      });
      expectNoSettle(effects);
    }
    const effects = effectsOf(session, () => {
      ready(3);
    });
    expectSingleSettle(session, effects);
    expect(session.state.phase).toBe('answering');
    const deadline = session.state.deadlineAt!;
    session.setNow(deadline - 1);
    expectNoSettle(
      effectsOf(session, () => {
        expect(
          session.decide(
            {
              type: 'pictionary.task.ready',
              roundId: session.state.roundId!,
              stepIndex: 0,
              ready: false,
            },
            'user-0',
          ).kind,
        ).toBe('reject');
      }),
    );
    expect(session.state.deadlineAt).toBe(deadline);
  });

  it('leaves each new step untimed and arms transition and gallery on expiry', () => {
    const { session, send, lock } = game();
    send({ type: 'pictionary.game.begin' });

    const submitStep = (stepIndex: number) => {
      if (getPictionaryExpectedKind(stepIndex) === 'text') {
        for (let seat = 0; seat < NUMBER_OF_PLAYERS; seat += 1) {
          send(
            { type: 'pictionary.text.submit', text: `step-${stepIndex}-seat-${seat}` },
            `user-${seat}`,
          );
        }
        return;
      }
      for (let seat = 0; seat < NUMBER_OF_PLAYERS; seat += 1) {
        send({ type: 'pictionary.drawing.reserve' }, `user-${seat}`);
        const reservation = session.state.reservations.find((item) => item.authorSeat === seat);
        if (reservation === undefined) throw new Error('Missing reservation');
        session.sendAs(
          {
            type: 'pictionary.drawing.commit',
            submissionId: reservation.submissionId,
            media: {
              objectKey: `test/drawing-${stepIndex}-${seat}.png`,
              contentType: 'image/png',
              replay: null,
              width: PICTIONARY_DRAWING_WIDTH,
              height: PICTIONARY_DRAWING_HEIGHT,
              byteLength: 1024,
              sha256: 'test-sha',
            },
          } satisfies PictionaryCommand,
          session.systemContext('drawing-upload'),
        );
      }
    };

    const expireCurrentPhase = () => {
      const deadline = session.state.deadlineAt;
      if (deadline === null) throw new Error('Expected an armed deadline');
      session.setNow(deadline);
      return effectsOf(session, () => {
        session.sendAs(
          { type: 'pictionary.phase.settleExpired' } satisfies PictionaryCommand,
          session.systemContext('settle'),
        );
      });
    };

    lock();
    expectSingleSettle(
      session,
      effectsOf(session, () => submitStep(0)),
    );
    expect(session.state.phase).toBe('transition');
    expectNoSettle(expireCurrentPhase());
    expect(session.state.phase).toBe('answering');
    expect(session.state.stepIndex).toBe(1);

    // Step 1 (drawing): a mid-step drawing commit arms nothing.
    lock();
    send({ type: 'pictionary.drawing.reserve' }, 'user-0');
    const reservation = session.state.reservations.find((item) => item.authorSeat === 0);
    if (reservation === undefined) throw new Error('Missing reservation');
    const midEffects = effectsOf(session, () => {
      session.sendAs(
        {
          type: 'pictionary.drawing.commit',
          submissionId: reservation.submissionId,
          media: {
            objectKey: 'test/drawing-1-0.png',
            contentType: 'image/png',
            replay: null,
            width: PICTIONARY_DRAWING_WIDTH,
            height: PICTIONARY_DRAWING_HEIGHT,
            byteLength: 1024,
            sha256: 'test-sha',
          },
        } satisfies PictionaryCommand,
        session.systemContext('drawing-upload'),
      );
    });
    expectNoSettle(midEffects);

    for (let seat = 1; seat < NUMBER_OF_PLAYERS; seat += 1) {
      send({ type: 'pictionary.drawing.reserve' }, `user-${seat}`);
      const remaining = session.state.reservations.find((item) => item.authorSeat === seat);
      if (remaining === undefined) throw new Error('Missing reservation');
      session.sendAs(
        {
          type: 'pictionary.drawing.commit',
          submissionId: remaining.submissionId,
          media: {
            objectKey: `test/drawing-1-${seat}.png`,
            contentType: 'image/png',
            replay: null,
            width: PICTIONARY_DRAWING_WIDTH,
            height: PICTIONARY_DRAWING_HEIGHT,
            byteLength: 1024,
            sha256: 'test-sha',
          },
        } satisfies PictionaryCommand,
        session.systemContext('drawing-upload'),
      );
    }
    expect(session.state.phase).toBe('transition');
    expectNoSettle(expireCurrentPhase());
    expect(session.state.phase).toBe('answering');
    expect(session.state.stepIndex).toBe(2);

    lock();
    expectSingleSettle(
      session,
      effectsOf(session, () => submitStep(2)),
    );
    expectNoSettle(expireCurrentPhase());
    expect(session.state.stepIndex).toBe(3);

    lock();
    const finalEffects = effectsOf(session, () => {
      submitStep(3);
    });
    expect(
      finalEffects.filter((effect) => effect.type === 'pictionary.game.completed'),
    ).toHaveLength(0);
    expectSingleSettle(session, finalEffects);
    expect(session.state.phase).toBe('transition');

    // Expire the final transition -> gallery, armed with the gallery deadline.
    const galleryEffects = expireCurrentPhase();
    expectSingleSettle(session, galleryEffects);
    expect(
      galleryEffects.filter((effect) => effect.type === 'pictionary.game.completed'),
    ).toHaveLength(1);
    expect(session.state.phase).toBe('gallery');
    expect(session.state.gallery).not.toBeNull();
  });

  it('arms gallery advance and resume deadlines, and nothing on pause or finish', () => {
    const { session, send, lock } = game();
    send({ type: 'pictionary.game.begin' });

    const submitStep = (stepIndex: number) => {
      if (getPictionaryExpectedKind(stepIndex) === 'text') {
        for (let seat = 0; seat < NUMBER_OF_PLAYERS; seat += 1) {
          send(
            { type: 'pictionary.text.submit', text: `step-${stepIndex}-seat-${seat}` },
            `user-${seat}`,
          );
        }
        return;
      }
      for (let seat = 0; seat < NUMBER_OF_PLAYERS; seat += 1) {
        send({ type: 'pictionary.drawing.reserve' }, `user-${seat}`);
        const reservation = session.state.reservations.find((item) => item.authorSeat === seat);
        if (reservation === undefined) throw new Error('Missing reservation');
        session.sendAs(
          {
            type: 'pictionary.drawing.commit',
            submissionId: reservation.submissionId,
            media: {
              objectKey: `test/drawing-${stepIndex}-${seat}.png`,
              contentType: 'image/png',
              replay: null,
              width: PICTIONARY_DRAWING_WIDTH,
              height: PICTIONARY_DRAWING_HEIGHT,
              byteLength: 1024,
              sha256: 'test-sha',
            },
          } satisfies PictionaryCommand,
          session.systemContext('drawing-upload'),
        );
      }
    };
    const expireCurrentPhase = () => {
      const deadline = session.state.deadlineAt;
      if (deadline === null) throw new Error('Expected an armed deadline');
      session.setNow(deadline);
      session.sendAs(
        { type: 'pictionary.phase.settleExpired' } satisfies PictionaryCommand,
        session.systemContext('settle'),
      );
    };

    for (let stepIndex = 0; stepIndex < NUMBER_OF_PLAYERS; stepIndex += 1) {
      lock();
      submitStep(stepIndex);
      expireCurrentPhase();
    }
    expect(session.state.phase).toBe('gallery');
    const galleryDeadline = session.state.deadlineAt;
    if (galleryDeadline === null) throw new Error('Expected an armed gallery deadline');

    // Advance to the next cell: new deadline, new settle arming.
    session.setNow(galleryDeadline - 1000);
    expectSingleSettle(
      session,
      effectsOf(session, () => {
        send({ type: 'pictionary.gallery.advance' });
      }),
    );

    // Pause writes a null deadline: no arming.
    expectNoSettle(
      effectsOf(session, () => {
        send({ type: 'pictionary.gallery.pause' });
      }),
    );
    expect(session.state.deadlineAt).toBeNull();

    // Resume restores the remaining time: new deadline, new arming,
    // with a pin that differs from the pre-pause arming.
    const prePauseRevision = session.state.phaseRevision;
    const resumeEffects = effectsOf(session, () => {
      send({ type: 'pictionary.gallery.resume' });
    });
    expectSingleSettle(session, resumeEffects);
    expect(session.state.phaseRevision).toBe(prePauseRevision + 1);

    // Finish ends the gallery with a null deadline: no arming.
    expectNoSettle(
      effectsOf(session, () => {
        send({ type: 'pictionary.gallery.finish' });
      }),
    );
    expect(session.state.phase).toBe('ended');
  });

  it('arms nothing on restart, and rejects an early internal settle', () => {
    const { session, send } = game();
    send({ type: 'pictionary.game.begin' });
    for (let seat = 0; seat < NUMBER_OF_PLAYERS; seat++)
      session.send(
        {
          type: 'pictionary.task.ready',
          roundId: session.state.roundId!,
          stepIndex: 0,
          ready: true,
        },
        `user-${seat}`,
      );
    const deadline = session.state.deadlineAt;
    if (deadline === null) throw new Error('Missing answering deadline');

    const early = session.decideAs(
      { type: 'pictionary.phase.settleExpired' } satisfies PictionaryCommand,
      session.systemContext('settle'),
    );
    expect(early).toEqual({
      kind: 'reject',
      reason: REASON_PICTIONARY_PHASE_NOT_EXPIRED,
    });
    expect(session.state.phase).toBe('answering');

    expectNoSettle(
      effectsOf(session, () => {
        send({ type: 'pictionary.game.restart' });
      }),
    );
    expect(session.state.phase).toBe('lobby');
  });

  it('dispatches the internal settle at the deadline through the system channel', () => {
    const { session, send } = game();
    send({ type: 'pictionary.game.begin' });
    for (let seat = 0; seat < NUMBER_OF_PLAYERS; seat++)
      session.send(
        {
          type: 'pictionary.task.ready',
          roundId: session.state.roundId!,
          stepIndex: 0,
          ready: true,
        },
        `user-${seat}`,
      );
    const deadline = session.state.deadlineAt;
    if (deadline === null) throw new Error('Missing answering deadline');
    session.setNow(deadline);
    const decision = session.decideAs(
      { type: 'pictionary.phase.settleExpired' } satisfies PictionaryCommand,
      session.systemContext('settle'),
    );
    expect(decision.kind).toBe('commit');
    session.sendAs(
      { type: 'pictionary.phase.settleExpired' } satisfies PictionaryCommand,
      session.systemContext('settle'),
    );
    expect(session.state.collecting).toBe(true);
  });
});
