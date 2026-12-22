/** Exercises Story Relay through authoritative commands, never injecting progressed state. */

import { createEngineSession } from '../../../platform/engine/__tests__/engineSession';
import type { StoryRelayCommand } from '../commands/types';
import { getStoryRelayTaskForSeat, projectStoryRelayStateForUser } from '../domain/relay';
import { storyRelayEngine } from '../engine';
import { STORY_RELAY_VIEW_CODEC } from '../state/codec';
import { parseStoryRelayState } from '../state/parseState';
import { DEFAULT_STORY_RELAY_CONFIG, truncateStoryRelayText } from '../state/types';

function game(
  numberOfPlayers = 4,
  galleryItemDurationSeconds: 10 | null = null,
  writingDurationSeconds = DEFAULT_STORY_RELAY_CONFIG.writingDurationSeconds,
  humanCount = 1,
) {
  const session = createEngineSession(storyRelayEngine, {
    config: {
      ...DEFAULT_STORY_RELAY_CONFIG,
      wordSource: 'free',
      numberOfPlayers,
      transitionDurationSeconds: 0,
      galleryItemDurationSeconds,
      writingDurationSeconds,
    },
    parse: parseStoryRelayState,
    randomSeed: 'round',
  });
  const send = (command: StoryRelayCommand, seat: number | null = null) =>
    seat !== null && seat < humanCount
      ? session.send(command, `u${seat}`)
      : session.send(command, 'host', seat);
  send({ type: 'room.seat.take', seat: 0, profile: { displayName: 'Host' } });
  for (let seat = 1; seat < humanCount; seat += 1) {
    session.send(
      { type: 'room.seat.take', seat, profile: { displayName: `P${seat}` } },
      `u${seat}`,
    );
  }
  send({ type: 'room.seat.fillBots' });
  send({ type: 'storyrelay.game.begin' });
  return {
    get state() {
      return session.state;
    },
    effects: session.effects,
    context: (seat: number | null = null) => session.context('host', seat),
    send,
    advanceTime(milliseconds: number) {
      session.advance(milliseconds);
    },
    task(seat: number) {
      const task = getStoryRelayTaskForSeat(session.state, seat);
      if (task === null) throw new Error('Missing task');
      return { roundId: task.roundId, stepIndex: task.stepIndex, chainId: task.chainId };
    },
    finish() {
      for (let seat = 0; seat < numberOfPlayers; seat += 1)
        send(
          { type: 'storyrelay.task.ready.set', ...this.task(seat), isReady: true },
          seat === 0 ? null : seat,
        );
    },
    expire() {
      if (session.state.deadlineAt === null) throw new Error('Missing deadline');
      session.setNow(session.state.deadlineAt);
      return session.sendAs(
        { type: 'storyrelay.phase.settleExpired' },
        session.systemContext('settle'),
      );
    },
  };
}

describe('Story Relay engine', () => {
  it('recovers a failed deal, checks the selected literal and keeps prompts private', () => {
    const session = createEngineSession(storyRelayEngine, {
      config: {
        ...DEFAULT_STORY_RELAY_CONFIG,
        numberOfPlayers: 4,
        wordSource: 'absurd',
        includesAdultWords: true,
      },
      parse: parseStoryRelayState,
    });
    session.send({ type: 'room.seat.take', seat: 0, profile: { displayName: 'Host' } });
    session.send({ type: 'room.seat.take', seat: 1, profile: { displayName: 'Other' } }, 'other');
    session.send({ type: 'room.seat.fillBots' });
    session.send({ type: 'storyrelay.game.begin' });
    const failed = { type: 'storyrelay.words.failed', roundId: session.state.roundId! } as const;
    session.sendAs(failed, session.systemContext('failure'));
    expect(session.state).toMatchObject({ phase: 'lobby', dealFailed: true, roundId: null });
    session.send({ type: 'storyrelay.game.begin' });
    expect(session.state.dealFailed).toBe(false);
    expect(session.decideAs(failed, session.systemContext('old')).kind).toBe('reject');
    const roundId = session.state.roundId!;
    expect(session.effects.at(-1)).toMatchObject({
      type: 'storyrelay.words.deal',
      payload: {
        roundId,
        wordSource: 'absurd',
        includesAdultWords: true,
        count: 12,
        participantUserIds: ['host', 'other'],
      },
    });
    const words = Array.from({ length: 12 }, (_, i) => `词${i}`);
    const dealt = { type: 'storyrelay.words.dealt', roundId, words } as const;
    expect(
      session.decideAs(
        { ...dealt, words: words.with(1, '词0') },
        session.systemContext('duplicate'),
      ).kind,
    ).toBe('reject');
    session.sendAs(dealt, session.systemContext('deal'));
    const view = (userId: string) =>
      STORY_RELAY_VIEW_CODEC.parse(projectStoryRelayStateForUser(session.state, userId));
    expect(getStoryRelayTaskForSeat(view('host'), 3)?.promptChoices).toEqual(words.slice(9));
    expect(view('other').promptWords.filter(Boolean)).toEqual(words.slice(3, 6));
    expect(() =>
      parseStoryRelayState({ ...session.state, promptWords: words.with(3, '词0') }),
    ).toThrow();
    const expire = () => {
      session.setNow(session.state.deadlineAt!);
      session.sendAs({ type: 'storyrelay.phase.settleExpired' }, session.systemContext('clock'));
    };
    expire();
    const submit = (seat: number, text: string) => ({
      type: 'storyrelay.text.submit' as const,
      roundId,
      stepIndex: session.state.stepIndex,
      chainId: getStoryRelayTaskForSeat(session.state, seat)!.chainId,
      text,
    });
    const opening = submit(0, `🦉${'字'.repeat(46)}词0。`);
    session.expectReject(opening, 'storyrelay_text_invalid');
    session.expectReject({ ...opening, prompt: '词1' }, 'storyrelay_text_invalid');
    session.expectReject({ ...submit(0, '词3'), prompt: '词3' }, 'storyrelay_text_invalid');
    session.expectReject(
      { ...opening, text: `${opening.text}!`, prompt: '词0' },
      'storyrelay_text_invalid',
    );
    session.send({ ...opening, prompt: '词0' });
    expect(JSON.stringify(view('other'))).not.toContain('词0');
    for (let seat = 1; seat < 4; seat++) {
      const prompt = words[seat * 3]!;
      session.send(
        { ...submit(seat, prompt), prompt },
        seat === 1 ? 'other' : 'host',
        seat === 1 ? null : seat,
      );
    }
    expire();
    expect(getStoryRelayTaskForSeat(view('other'), 1)?.promptChoices).toEqual([]);
    expire();
    session.expectReject({ ...submit(0, '词0'), prompt: '词0' }, 'storyrelay_text_invalid');
    session.send(submit(0, '续写不再需要题词'));
  });

  it('truncates on grapheme boundaries under both limits', () => {
    expect(truncateStoryRelayText('🦉'.repeat(51))).toBe('🦉'.repeat(50));
    expect(truncateStoryRelayText(`文a${'\u0301'.repeat(511)}`)).toBe('文');
  });

  it('does not reward a restart before reveal', () => {
    const session = game(4, null, DEFAULT_STORY_RELAY_CONFIG.writingDurationSeconds, 4);
    for (let step = 0; step < 4; step += 1) {
      session.finish();
      for (let seat = 0; seat < 4; seat += 1) {
        session.send(
          { type: 'storyrelay.text.submit', ...session.task(seat), text: `段落 ${seat}` },
          seat === 0 ? null : seat,
        );
      }
      if (step < 3) session.expire();
    }
    const before = session.state;
    expect(before.phase).toBe('transition');
    expect(before.revealSettlementPending).toBe(true);
    expect(session.effects.some((effect) => effect.type === 'storyrelay.game.completed')).toBe(
      false,
    );
    session.send({ type: 'storyrelay.game.restart', phaseRevision: before.phaseRevision });
    expect(session.state.phase).toBe('lobby');
    expect(session.effects.some((effect) => effect.type === 'storyrelay.game.completed')).toBe(
      false,
    );
  });

  it.each([4, 5, 6, 20])(
    'completes exactly %i turns but only settles all-human games',
    (numberOfPlayers) => {
      const session = game(
        numberOfPlayers,
        null,
        DEFAULT_STORY_RELAY_CONFIG.writingDurationSeconds,
        4,
      );
      expect(session.state.startedAt).toBe(1000);
      for (let stepIndex = 0; stepIndex < numberOfPlayers; stepIndex += 1) {
        expect(session.state.stepIndex).toBe(stepIndex);
        for (let seat = 0; seat < numberOfPlayers; seat += 1) {
          const task = getStoryRelayTaskForSeat(session.state, seat)!;
          expect(task).not.toHaveProperty('chain');
          expect(task.previousEntry === null).toBe(stepIndex === 0);
          if (task.previousEntry !== null)
            expect(Object.keys(task.previousEntry).sort()).toEqual(['kind', 'text']);
        }
        session.finish();
        for (let seat = 0; seat < numberOfPlayers; seat += 1)
          session.send(
            {
              type: 'storyrelay.text.submit',
              ...session.task(seat),
              text: `  turn ${stepIndex}\nseat ${seat}  `,
            },
            seat === 0 ? null : seat,
          );
        expect(session.state.phase).toBe('transition');
        expect(
          session.effects.filter((effect) => effect.type === 'storyrelay.game.completed'),
        ).toHaveLength(0);
        session.expire();
      }
      expect(session.state.phase).toBe('gallery');
      expect(session.state.chains).toHaveLength(numberOfPlayers);
      for (const chain of session.state.chains) {
        expect(chain.entries).toHaveLength(numberOfPlayers);
        expect(new Set(chain.entries.map((entry) => entry.authorSeat)).size).toBe(numberOfPlayers);
        expect(chain.entries[0]).toMatchObject({
          kind: 'text',
          text: `  turn 0\nseat ${chain.originSeat}  `,
        });
      }
      const completion = session.effects.find(
        (effect) => effect.type === 'storyrelay.game.completed',
      );
      if (numberOfPlayers > 4) expect(completion).toBeUndefined();
      else
        expect(completion?.payload).toMatchObject({
          completionVersion: 2,
          participantUserIds: ['host', 'u1', 'u2', 'u3'],
          stats: ['host', 'u1', 'u2', 'u3'].map((userId) => ({
            userId,
            gamesPlayed: 1,
            paragraphsSubmitted: numberOfPlayers,
          })),
        });
      session.send({
        type: 'storyrelay.gallery.advance',
        phaseRevision: session.state.phaseRevision,
      });
      session.send({
        type: 'storyrelay.gallery.rewind',
        phaseRevision: session.state.phaseRevision,
      });
      expect(session.state.gallery).toMatchObject({ position: 0, revealedPosition: 1 });
      session.send({
        type: 'storyrelay.gallery.finish',
        phaseRevision: session.state.phaseRevision,
      });
      expect(session.state.phase).toBe('ended');
      expect(
        session.effects.filter((effect) => effect.type === 'storyrelay.game.completed'),
      ).toHaveLength(numberOfPlayers === 4 ? 1 : 0);
      expect(
        storyRelayEngine.decide(
          session.state,
          { type: 'storyrelay.game.begin' },
          session.context(null),
        ).kind,
      ).toBe('reject');
      session.send({ type: 'storyrelay.game.restart', phaseRevision: session.state.phaseRevision });
      session.send({ type: 'storyrelay.game.begin' });
      expect(session.state).toMatchObject({ phase: 'answering', stepIndex: 0, completedAt: null });
      expect(session.state.chains.every((chain) => chain.entries.length === 0)).toBe(true);
    },
  );

  it.each([3, 4])('gates %i humans before applying the paragraph-author filter', (humanCount) => {
    const session = game(4, null, DEFAULT_STORY_RELAY_CONFIG.writingDurationSeconds, humanCount);
    for (let step = 0; step < 4; step += 1) {
      session.finish();
      for (let seat = 0; seat < 4; seat += 1) {
        session.send(
          seat === 0
            ? { type: 'storyrelay.text.submit', ...session.task(seat), text: 'A paragraph' }
            : { type: 'storyrelay.task.empty.submit', ...session.task(seat) },
          seat === 0 ? null : seat,
        );
      }
      session.expire();
    }
    const completions = session.effects.filter(
      (effect) => effect.type === 'storyrelay.game.completed',
    );
    expect(completions).toHaveLength(humanCount === 4 ? 1 : 0);
    if (humanCount === 4) {
      expect(completions[0]?.payload).toMatchObject({
        completionVersion: 2,
        participantUserIds: ['host'],
        history: {
          practice: false,
          players: [4, 0, 0, 0].map((paragraphsSubmitted, seat) => ({
            seat,
            details: { paragraphsSubmitted },
          })),
        },
        stats: [{ userId: 'host', gamesPlayed: 1, paragraphsSubmitted: 4 }],
      });
    }
  });

  it('collects empty tasks and rejects duplicate and late submissions', () => {
    const session = game();
    const oldTask = session.task(1);
    session.finish();
    session.send({ type: 'storyrelay.task.empty.submit', ...session.task(0) });
    expect(session.state.phase).toBe('settling');
    session.send({ type: 'storyrelay.task.empty.submit', ...oldTask }, 1);
    expect(
      storyRelayEngine.decide(
        session.state,
        { type: 'storyrelay.text.submit', ...oldTask, text: 'late' },
        session.context(1),
      ).kind,
    ).toBe('reject');
    for (const seat of [2, 3])
      session.send({ type: 'storyrelay.task.empty.submit', ...session.task(seat) }, seat);
    expect(
      session.state.chains
        .flatMap((chain) => chain.entries)
        .map((entry) => entry.kind)
        .sort(),
    ).toEqual(['empty', 'empty', 'empty', 'empty']);
    session.expire();
    expect(
      storyRelayEngine.decide(
        session.state,
        { type: 'storyrelay.task.ready.set', ...oldTask, isReady: true },
        session.context(1),
      ).kind,
    ).toBe('reject');
    expect(getStoryRelayTaskForSeat(session.state, 0)!.previousEntry!.kind).toBe('empty');
    session.send({ type: 'storyrelay.game.restart', phaseRevision: session.state.phaseRevision });
    expect(session.state.phase).toBe('lobby');
    expect(
      session.effects.filter((effect) => effect.type === 'storyrelay.game.completed'),
    ).toHaveLength(0);
  });

  it.each([null, DEFAULT_STORY_RELAY_CONFIG.writingDurationSeconds])(
    'collects only after all seats are ready with writing duration %s and rejects invalid text',
    (writingDurationSeconds) => {
      const session = game(4, null, writingDurationSeconds);
      session.send({ type: 'storyrelay.task.ready.set', ...session.task(0), isReady: true });
      session.send({ type: 'storyrelay.task.ready.set', ...session.task(0), isReady: false });
      expect(session.state.readySeats).toEqual([]);
      for (let seat = 0; seat < 3; seat += 1)
        session.send(
          { type: 'storyrelay.task.ready.set', ...session.task(seat), isReady: true },
          seat === 0 ? null : seat,
        );
      expect(session.state.phase).toBe('answering');
      session.send({ type: 'storyrelay.task.ready.set', ...session.task(3), isReady: true }, 3);
      expect(session.state.phase).toBe('settling');
      for (const text of ['   ', 'x'.repeat(51), 'a' + '\u0301'.repeat(512)])
        expect(
          storyRelayEngine.decide(
            session.state,
            { type: 'storyrelay.text.submit', ...session.task(0), text },
            session.context(),
          ).kind,
        ).toBe('reject');
      expect(
        storyRelayEngine.decide(
          session.state,
          { type: 'storyrelay.text.submit', ...session.task(0), text: 'impersonation' },
          session.context(0),
        ).kind,
      ).toBe('reject');
    },
  );

  it('enters collection when the system settles the writing deadline without ready players', () => {
    const session = game();
    expect(session.state.readySeats).toEqual([]);
    session.expire();
    expect(session.state.phase).toBe('settling');
    expect(session.state.deadlineAt).toBeNull();
    expect(session.state.chains.every((chain) => chain.entries.length === 0)).toBe(true);
  });

  it('preserves remaining playback time across pause and resume', () => {
    const session = game(4, 10);
    for (let stepIndex = 0; stepIndex < 4; stepIndex += 1) {
      session.finish();
      session.send({ type: 'storyrelay.task.empty.submit', ...session.task(0) });
      for (const seat of [1, 2, 3])
        session.send({ type: 'storyrelay.task.empty.submit', ...session.task(seat) }, seat);
      session.expire();
    }
    session.advanceTime(3000);
    session.send({ type: 'storyrelay.gallery.pause', phaseRevision: session.state.phaseRevision });
    expect(session.state.gallery!.remainingMs).toBe(7000);
    session.advanceTime(5000);
    session.send({ type: 'storyrelay.gallery.resume', phaseRevision: session.state.phaseRevision });
    expect(session.state.deadlineAt).toBe(session.context().nowMs + 7000);
  });
});
