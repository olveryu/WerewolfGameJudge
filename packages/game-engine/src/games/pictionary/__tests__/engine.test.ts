/**
 * Pictionary engine mainline (AU-44): lobby → relay steps →
 * gallery → ended, driven through authoritative commands on the
 * shared session harness.
 *
 * Pictionary commands are seat-bound before decide (the game's
 * public inputs carry no seat), so this suite binds each input
 * through createPictionaryCommand exactly like the worker does;
 * the session supplies state plumbing, the parser round-trip,
 * the clock, and effect collection. Edge cases live in the
 * topic suites (taskSequence, botControl, stateParsing).
 */

import { describe, expect, it } from 'vitest';

import { createEngineSession } from '../../../platform/engine/__tests__/engineSession';
import type { PictionaryCommandInput, PictionaryInternalCommand } from '../commands/types';
import { REASON_PICTIONARY_ROOM_NOT_FULL } from '../domain/reasons';
import { getPictionaryTaskForSeat, projectPictionaryStateForUser } from '../domain/visibility';
import { pictionaryEngine } from '../engine';
import { PICTIONARY_VIEW_CODEC } from '../state/codec';
import { parsePictionaryState } from '../state/parseState';
import {
  DEFAULT_PICTIONARY_CONFIG,
  getPictionaryExpectedKind,
  PICTIONARY_DRAWING_HEIGHT,
  PICTIONARY_DRAWING_WIDTH,
  type PictionaryMedia,
  type PictionaryState,
} from '../state/types';
import { bindPictionaryCommand } from './commandBinding';

type PictionaryInput = PictionaryCommandInput | PictionaryInternalCommand;

const bind = bindPictionaryCommand;

function game(
  numberOfPlayers = 4,
  humanCount = numberOfPlayers,
  wordSource: 'normal' | 'free' = 'free',
) {
  const session = createEngineSession(pictionaryEngine, {
    config: { ...DEFAULT_PICTIONARY_CONFIG, numberOfPlayers, wordSource },
    create: { hostUserId: 'user-0', roomCode: '2468' },
    parse: parsePictionaryState,
  });
  const send = (input: PictionaryInput, userId = 'user-0') => {
    const seat = Number(userId.slice('user-'.length));
    const context = seat >= humanCount ? session.context('user-0', seat) : session.context(userId);
    return session.sendAs(bind(session.state, input, context), context);
  };
  const takeAllSeats = () => {
    for (let seat = 0; seat < humanCount; seat += 1) {
      send(
        { type: 'room.seat.take', seat, profile: { displayName: `玩家 ${seat + 1}` } },
        `user-${seat}`,
      );
    }
    if (humanCount < numberOfPlayers) send({ type: 'room.seat.fillBots' });
  };
  const phaseNow = (): PictionaryState['phase'] => session.state.phase;
  // D3: the public expire command is deleted; the phase is settled
  // by the internal command on the system channel, as the scheduled
  // settle.due effect dispatches it.
  const expireCurrentPhase = () => {
    const state = session.state;
    if (state.deadlineAt === null) throw new Error(`Expected ${state.phase} to have a deadline`);
    session.setNow(state.deadlineAt);
    const context = session.systemContext('settle');
    return session.sendAs(
      bind(session.state, { type: 'pictionary.phase.settleExpired' }, context),
      context,
    );
  };
  /** Authors real content for every seat, so all seats earn the completion roster. */
  const completeCurrentStep = () => {
    const stepIndex = session.state.stepIndex;
    for (let seat = 0; seat < numberOfPlayers; seat += 1) {
      if (getPictionaryExpectedKind(stepIndex) === 'text') {
        send(
          { type: 'pictionary.text.submit', text: `第${stepIndex}步${seat}号的文字` },
          `user-${seat}`,
        );
      } else {
        send({ type: 'pictionary.drawing.reserve' }, `user-${seat}`);
        const reservation = session.state.reservations.find((item) => item.authorSeat === seat);
        if (reservation === undefined) throw new Error(`Missing reservation for seat ${seat}`);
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
          },
          session.systemContext('drawing-upload'),
        );
      }
    }
    expireCurrentPhase();
    if (phaseNow() !== 'transition') throw new Error('Expected transition');
    expireCurrentPhase();
  };
  return { session, send, takeAllSeats, expireCurrentPhase, completeCurrentStep };
}

describe('Pictionary engine', () => {
  it('deals private opening choices and arms settlement only after all seats choose', () => {
    const { session, send, takeAllSeats, expireCurrentPhase } = game(4, 2, 'normal');
    takeAllSeats();
    send({ type: 'pictionary.game.begin' });
    const roundId = session.state.roundId!;
    expect(session.state).toMatchObject({ phase: 'dealing', deadlineAt: null });
    expect(session.effects).toEqual([
      {
        type: 'pictionary.words.deal',
        payload: {
          roundId,
          wordSource: 'normal',
          includesAdultWords: false,
          count: 12,
          participantUserIds: ['user-0', 'user-1'],
        },
      },
    ]);
    const words = Array.from({ length: 12 }, (_, index) => `谜题(${index})`);
    const dealt = { type: 'pictionary.words.dealt', roundId, words } as const;
    expect(session.decide(dealt, 'user-0').kind).toBe('reject');
    expect(
      session.decideAs({ ...dealt, words: words.slice(1) }, session.systemContext('deal')),
    ).toEqual({ kind: 'reject', reason: 'pictionary_text_invalid' });
    session.advance(7000);
    session.sendAs(dealt, session.systemContext('deal'));
    expect(session.state.deadlineAt).toBeNull();
    expect(session.decideAs(dealt, session.systemContext('deal')).kind).toBe('reject');
    const view = (userId: string) =>
      PICTIONARY_VIEW_CODEC.parse(projectPictionaryStateForUser(session.state, userId));
    expect(getPictionaryTaskForSeat(view('user-0'), 2)?.promptChoices).toEqual(words.slice(6, 9));
    expect(getPictionaryTaskForSeat(view('user-0'), 1)?.promptChoices).toEqual([]);
    expect(view('user-1').promptWords.filter(Boolean)).toEqual(words.slice(3, 6));
    expect(view('spectator').promptWords.filter(Boolean)).toEqual([]);
    expect(() => parsePictionaryState(view('user-1'))).toThrow();
    const actor = session.context('user-0');
    expect(
      session.decideAs(bind(session.state, { type: 'pictionary.task.empty.submit' }, actor), actor)
        .kind,
    ).toBe('reject');
    for (const text of [words[3]!, `${words[0]}!`]) {
      const context = session.context('user-0');
      expect(
        session.decideAs(
          bind(session.state, { type: 'pictionary.text.submit', text }, context),
          context,
        ).kind,
      ).toBe('reject');
    }
    send({ type: 'pictionary.text.submit', text: words[1]! });
    expect(JSON.stringify(view('user-1'))).not.toContain(words[1]);
    for (let seat = 1; seat < 4; seat++)
      send({ type: 'pictionary.text.submit', text: words[seat * 3]! }, `user-${seat}`);
    expect(session.state.deadlineAt).toBe(session.now() + 5000);
    expireCurrentPhase();
    expect(getPictionaryTaskForSeat(view('user-1'), 1)?.promptChoices).toEqual([]);
    expireCurrentPhase();
    expect(getPictionaryTaskForSeat(view('user-1'), 1)?.previousEntry?.kind).toBe('text');
    send({ type: 'pictionary.game.restart' });
    expect(session.state.promptWords).toEqual([]);
    send({ type: 'pictionary.game.begin' });
    expect(session.decideAs(dealt, session.systemContext('stale'))).toEqual({
      kind: 'reject',
      reason: 'pictionary_phase_invalid',
    });
  });

  it('rejects starting before the room is full', () => {
    const { session, send } = game();
    send({ type: 'room.seat.take', seat: 0, profile: { displayName: '玩家 1' } });
    const context = session.context('user-0');
    const decision = session.decideAs(
      bind(session.state, { type: 'pictionary.game.begin' }, context),
      context,
    );
    expect(decision).toEqual({ kind: 'reject', reason: REASON_PICTIONARY_ROOM_NOT_FULL });
    expect(session.state.phase).toBe('lobby');
  });

  it('runs the full relay into the gallery and completes exactly once', () => {
    const { session, send, takeAllSeats, completeCurrentStep } = game();
    takeAllSeats();
    send({ type: 'pictionary.game.begin' });
    expect(session.state.phase).toBe('answering');
    expect(session.state.stepIndex).toBe(0);

    // Each seat holds a distinct chain task for the step.
    const chainIds = new Set(
      Array.from(
        { length: 4 },
        (_, seat) => getPictionaryTaskForSeat(session.state, seat)?.chain.id,
      ),
    );
    expect(chainIds.size).toBe(4);

    for (let step = 0; step < 4; step += 1) completeCurrentStep();
    expect(session.state.phase).toBe('gallery');

    send({ type: 'pictionary.gallery.finish' });
    expect(session.state.phase).toBe('ended');
    const completions = session.effects.filter(
      (effect) => effect.type === 'pictionary.game.completed',
    );
    expect(completions).toHaveLength(1);
    expect(completions[0]?.payload.participantUserIds).toEqual([
      'user-0',
      'user-1',
      'user-2',
      'user-3',
    ]);
    expect(completions[0]?.payload).toMatchObject({
      completionVersion: 2,
      stats: Array.from({ length: 4 }, (_, seat) => ({
        userId: `user-${seat}`,
        gamesPlayed: 1,
        textSubmissions: 2,
        drawingSubmissions: 2,
      })),
    });

    const context = session.context('user-0');
    expect(
      session.decideAs(bind(session.state, { type: 'pictionary.game.begin' }, context), context)
        .kind,
    ).toBe('reject');
    send({ type: 'pictionary.game.restart' });
    expect(session.state.phase).toBe('lobby');
    expect(session.state.participants).toEqual([]);
  });

  it.each([3, 4])('gates relay completion at four humans (%i humans)', (humanCount) => {
    const { session, send, takeAllSeats, completeCurrentStep } = game(4, humanCount);
    takeAllSeats();
    send({ type: 'pictionary.game.begin' });
    for (let step = 0; step < 4; step += 1) completeCurrentStep();
    expect(session.state.phase).toBe('gallery');
    const completions = session.effects.filter(
      (effect) => effect.type === 'pictionary.game.completed',
    );
    expect(completions).toHaveLength(humanCount === 4 ? 1 : 0);
  });

  it('settles when the gallery opens, not when the final drawing lands', () => {
    const { session, send, takeAllSeats, expireCurrentPhase, completeCurrentStep } = game();
    takeAllSeats();
    send({ type: 'pictionary.game.begin' });
    for (let step = 0; step < 3; step += 1) completeCurrentStep();

    // The final step (step 3) is a drawing step: its entries land
    // through drawing commits, whose landing tail is the shared
    // task machine's.
    expect(session.state.stepIndex).toBe(3);
    for (let seat = 0; seat < 4; seat += 1) {
      send({ type: 'pictionary.drawing.reserve' }, `user-${seat}`);
      const reservation = session.state.reservations.find((item) => item.authorSeat === seat);
      if (reservation === undefined) throw new Error(`Missing reservation for seat ${seat}`);
      session.sendAs(
        {
          type: 'pictionary.drawing.commit',
          submissionId: reservation.submissionId,
          media: {
            objectKey: `test/final-drawing-${seat}.png`,
            contentType: 'image/png',
            replay: null,
            width: PICTIONARY_DRAWING_WIDTH,
            height: PICTIONARY_DRAWING_HEIGHT,
            byteLength: 1024,
            sha256: 'test-sha',
          },
        },
        session.systemContext('drawing-upload'),
      );
    }

    expireCurrentPhase();
    expect(session.state.phase).toBe('transition');
    expect(
      session.effects.filter((effect) => effect.type === 'pictionary.game.completed'),
    ).toHaveLength(0);

    expireCurrentPhase();
    expect(session.state.phase).toBe('gallery');
    const completions = session.effects.filter(
      (effect) => effect.type === 'pictionary.game.completed',
    );
    expect(completions).toHaveLength(1);
    expect(completions[0]?.payload.participantUserIds).toEqual([
      'user-0',
      'user-1',
      'user-2',
      'user-3',
    ]);
  });

  it('accepts replacement drawings up to the deadline and discards pending uploads on expiry', () => {
    const { session, send, takeAllSeats, expireCurrentPhase, completeCurrentStep } = game();
    takeAllSeats();
    send({ type: 'pictionary.game.begin' });
    completeCurrentStep();

    const mediaFor = (seat: number): PictionaryMedia => ({
      objectKey: `test/sequence-drawing-${seat}.png`,
      contentType: 'image/png',
      replay: null,
      width: PICTIONARY_DRAWING_WIDTH,
      height: PICTIONARY_DRAWING_HEIGHT,
      byteLength: 1024,
      sha256: 'test-sha',
    });
    const commitFor = (seat: number) => {
      send({ type: 'pictionary.drawing.reserve' }, `user-${seat}`);
      const reservation = session.state.reservations.find((item) => item.authorSeat === seat);
      if (reservation === undefined) throw new Error(`Missing reservation for seat ${seat}`);
      return {
        type: 'pictionary.drawing.commit' as const,
        submissionId: reservation.submissionId,
        media: mediaFor(seat),
      };
    };
    const land = (command: ReturnType<typeof commitFor>) =>
      session.sendAs(command, session.systemContext('drawing-upload'));

    expect(session.state.stepIndex).toBe(1);
    const firstCommand = commitFor(0);
    const first = session.decideAs(firstCommand, session.systemContext('drawing-upload'));
    if (first.kind !== 'commit') throw new Error('Expected a commit decision');
    expect(first.events.map((event) => event.type)).toEqual(['pictionary.task.submitted']);
    expect(first.effects).toEqual([]);
    land(firstCommand);
    for (const seat of [1, 2]) land(commitFor(seat));
    const stepLastCommand = commitFor(3);
    const stepLast = session.decideAs(stepLastCommand, session.systemContext('drawing-upload'));
    if (stepLast.kind !== 'commit') throw new Error('Expected a commit decision');
    expect(stepLast.events.map((event) => event.type)).toEqual([
      'pictionary.task.submitted',
      'pictionary.phase.changed',
    ]);
    const transition = stepLast.events[1];
    if (transition?.type !== 'pictionary.phase.changed') {
      throw new Error('Expected the transition event');
    }
    // The transition writes a deadline, so it arms exactly one
    // settle effect pinned to the evolved phase identity.
    expect(stepLast.effects).toEqual([
      {
        type: 'pictionary.settle.due',
        payload: {
          roundId: session.state.roundId,
          phaseRevision: session.state.phaseRevision + 1,
          stepIndex: transition.stepIndex,
          deadlineAt: transition.deadlineAt,
        },
      },
    ]);
    expect(transition.phase).toBe('answering');
    land(stepLastCommand);
    const deadline = session.state.deadlineAt!;
    expect(session.state.phase).toBe('answering');
    expect(session.state.readySeats).toEqual([0, 1, 2, 3]);
    const obsolete = commitFor(0);
    const replacement = commitFor(0);
    expect(session.decideAs(obsolete, session.systemContext('drawing-upload')).kind).toBe('reject');
    session.setNow(deadline - 1);
    land({ ...replacement, media: { ...replacement.media, objectKey: 'new.png' } });
    expect(session.state.deadlineAt).toBe(deadline);
    const pending = commitFor(0);
    session.setNow(deadline);
    expect(session.decideAs(pending, session.systemContext('drawing-upload')).kind).toBe('reject');
    expireCurrentPhase();
    expect(session.state.reservations).toEqual([]);
    expect(getPictionaryTaskForSeat(session.state, 0)?.chain.entries[1]).toMatchObject({
      kind: 'drawing',
      media: { objectKey: 'new.png' },
    });
    expect(session.state.chains.every((chain) => chain.entries.length === 2)).toBe(true);
    expireCurrentPhase();
    completeCurrentStep();
    expect(session.state.stepIndex).toBe(3);
    for (const seat of [0, 1, 2]) land(commitFor(seat));
    const finalLast = session.decideAs(commitFor(3), session.systemContext('drawing-upload'));
    if (finalLast.kind !== 'commit') throw new Error('Expected a commit decision');
    expect(finalLast.events.map((event) => event.type)).toEqual([
      'pictionary.task.submitted',
      'pictionary.phase.changed',
    ]);
    expect(finalLast.effects.map((effect) => effect.type)).toEqual(['pictionary.settle.due']);
  });

  it('keeps the completion-moment settlement population through the gallery', () => {
    const { session, send, takeAllSeats, expireCurrentPhase } = game(5);
    takeAllSeats();
    send({ type: 'pictionary.game.begin' });

    const authorContent = (seat: number) => {
      const stepIndex = session.state.stepIndex;
      if (getPictionaryExpectedKind(stepIndex) === 'text') {
        send(
          { type: 'pictionary.text.submit', text: `step-${stepIndex}-seat-${seat}` },
          `user-${seat}`,
        );
        return;
      }
      send({ type: 'pictionary.drawing.reserve' }, `user-${seat}`);
      const reservation = session.state.reservations.find((item) => item.authorSeat === seat);
      if (reservation === undefined) throw new Error(`Missing reservation for seat ${seat}`);
      session.sendAs(
        {
          type: 'pictionary.drawing.commit',
          submissionId: reservation.submissionId,
          media: {
            objectKey: `test/snapshot-drawing-${stepIndex}-${seat}.png`,
            contentType: 'image/png',
            replay: null,
            width: PICTIONARY_DRAWING_WIDTH,
            height: PICTIONARY_DRAWING_HEIGHT,
            byteLength: 1024,
            sha256: 'test-sha',
          },
        },
        session.systemContext('drawing-upload'),
      );
    };

    // Seat 4 authors nothing countable (empty submissions only);
    // every other seat authors real content in every step.
    for (let step = 0; step < 5; step += 1) {
      for (let seat = 0; seat < 5; seat += 1) {
        if (seat === 4) {
          send({ type: 'pictionary.task.empty.submit' }, 'user-4');
        } else {
          authorContent(seat);
        }
      }
      expireCurrentPhase();
      expect(session.state.phase).toBe('transition');
      if (step < 4) expireCurrentPhase();
    }

    expect(
      session.effects.filter((effect) => effect.type === 'pictionary.game.completed'),
    ).toHaveLength(0);
    expireCurrentPhase();
    expect(session.state.phase).toBe('gallery');
    // Seat 4 is seated but authored no content and earns nothing.
    const completions = session.effects.filter(
      (effect) => effect.type === 'pictionary.game.completed',
    );
    expect(completions).toHaveLength(1);
    expect(completions[0]?.payload.participantUserIds).toEqual([
      'user-0',
      'user-1',
      'user-2',
      'user-3',
    ]);

    // Traversing the gallery neither re-settles nor rewrites the
    // emitted population.
    send({ type: 'pictionary.gallery.finish' });
    expect(session.state.phase).toBe('ended');
    const afterGallery = session.effects.filter(
      (effect) => effect.type === 'pictionary.game.completed',
    );
    expect(afterGallery).toHaveLength(1);
    expect(afterGallery[0]?.payload).toEqual(completions[0]?.payload);
  });
});
