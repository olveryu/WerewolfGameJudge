/**
 * Bot-takeover submissions: an unseated host writes drafts for bot seats through
 * controlledSeat. Exercises authoritative commands only, never injecting state.
 */

import type { CommandContext } from '../../../platform/engine';
import {
  REASON_CONTROLLED_SEAT_NOT_BOT,
  REASON_NOT_HOST,
} from '../../../platform/protocol/reasons';
import { getBotSeats } from '../../../platform/room/seating';
import type { StoryRelayCommand } from '../commands/types';
import { getStoryRelayTaskForSeat } from '../domain/relay';
import { storyRelayEngine } from '../engine';
import { parseStoryRelayState } from '../state/parseState';
import { DEFAULT_STORY_RELAY_CONFIG } from '../state/types';

/** Mirrors the e2e setup: the host never takes a seat, all seats are filled with bots. */
function botGame(seatHost: boolean) {
  const nowMs = 1000;
  let commandNumber = 0;
  let state = storyRelayEngine.createInitialState(
    {
      ...DEFAULT_STORY_RELAY_CONFIG,
      numberOfPlayers: 4,
      transitionDurationSeconds: 0,
    },
    { roomCode: '1234', hostUserId: 'host', nowMs, commandId: 'create' },
  );
  const context = (actorUserId: string, controlledSeat: number | null = null): CommandContext => ({
    actor: { kind: 'user', userId: actorUserId },
    controlledSeat,
    nowMs,
    commandId: `command:${commandNumber++}`,
    randomSeed: 'round',
  });
  const decide = (
    command: StoryRelayCommand,
    actorUserId = 'host',
    controlledSeat: number | null = null,
  ) => storyRelayEngine.decide(state, command, context(actorUserId, controlledSeat));
  const send = (
    command: StoryRelayCommand,
    actorUserId = 'host',
    controlledSeat: number | null = null,
  ) => {
    const decision = decide(command, actorUserId, controlledSeat);
    if (decision.kind === 'reject') throw new Error(decision.reason);
    state = parseStoryRelayState(
      JSON.parse(
        JSON.stringify(
          storyRelayEngine.normalize(decision.events.reduce(storyRelayEngine.evolve, state)),
        ),
      ),
    );
    return state;
  };
  if (seatHost) send({ type: 'room.seat.take', seat: 0, profile: { displayName: 'Host' } });
  send({ type: 'room.seat.fillBots' });
  send({ type: 'storyrelay.game.begin' });
  for (let seat = 0; seat < state.config.numberOfPlayers; seat += 1) {
    const task = getStoryRelayTaskForSeat(state, seat);
    if (task === null) throw new Error('Missing task');
    send(
      {
        type: 'storyrelay.task.ready.set',
        roundId: task.roundId,
        stepIndex: task.stepIndex,
        chainId: task.chainId,
        isReady: true,
      },
      'host',
      seatHost && seat === 0 ? null : seat,
    );
  }
  // Every seat done arms the 5 s settle countdown; its expiry opens collection.
  const countdown = state.deadlineAt;
  if (countdown === null) throw new Error('Missing settle countdown');
  const collected = storyRelayEngine.decide(
    state,
    { type: 'storyrelay.phase.settleExpired' },
    {
      actor: { kind: 'system', effectId: 'settle' },
      controlledSeat: null,
      nowMs: countdown,
      commandId: `command:${commandNumber++}`,
      randomSeed: 'round',
    },
  );
  if (collected.kind === 'reject') throw new Error(collected.reason);
  state = parseStoryRelayState(
    JSON.parse(
      JSON.stringify(
        storyRelayEngine.normalize(collected.events.reduce(storyRelayEngine.evolve, state)),
      ),
    ),
  );
  return {
    get state() {
      return state;
    },
    decide,
    send,
    task(seat: number) {
      const task = getStoryRelayTaskForSeat(state, seat);
      if (task === null) throw new Error('Missing task');
      return { roundId: task.roundId, stepIndex: task.stepIndex, chainId: task.chainId };
    },
  };
}

describe('Story Relay bot takeover', () => {
  it('lets an unseated host submit independent texts for every bot seat', () => {
    const session = botGame(false);
    expect(getBotSeats(session.state.roster)).toEqual([0, 1, 2, 3]);

    for (let seat = 0; seat < 4; seat += 1) {
      session.send(
        {
          type: 'storyrelay.text.submit',
          ...session.task(seat),
          text: `机器人${seat}的独立稿件`,
        },
        'host',
        seat,
      );
    }

    expect(session.state.phase).toBe('transition');
    for (const chain of session.state.chains) {
      expect(chain.entries).toHaveLength(1);
      const entry = chain.entries[0]!;
      expect(entry.kind).toBe('text');
      if (entry.kind !== 'text') throw new Error('Expected a text entry');
      expect(entry.authorSeat).toBe(chain.originSeat);
      expect(entry.text).toBe(`机器人${chain.originSeat}的独立稿件`);
    }
  });

  it('rejects controlled-seat submissions from a non-host actor', () => {
    const session = botGame(false);
    const decision = session.decide(
      {
        type: 'storyrelay.text.submit',
        ...session.task(0),
        text: 'intruder draft',
      },
      'intruder',
      0,
    );

    expect(decision.kind).toBe('reject');
    if (decision.kind !== 'reject') throw new Error('Expected rejection');
    expect(decision.reason).toBe(REASON_NOT_HOST);
  });

  it('rejects controlled-seat submissions targeting a real seat', () => {
    const session = botGame(true);
    expect(getBotSeats(session.state.roster)).toEqual([1, 2, 3]);
    const decision = session.decide(
      {
        type: 'storyrelay.text.submit',
        ...session.task(0),
        text: 'host draft for own seat via takeover',
      },
      'host',
      0,
    );

    expect(decision.kind).toBe('reject');
    if (decision.kind !== 'reject') throw new Error('Expected rejection');
    expect(decision.reason).toBe(REASON_CONTROLLED_SEAT_NOT_BOT);
  });

  it('clears submitted fragments when the host restarts the round', () => {
    const session = botGame(false);
    for (let seat = 0; seat < 4; seat += 1) {
      session.send(
        {
          type: 'storyrelay.text.submit',
          ...session.task(seat),
          text: `机器人${seat}的独立稿件`,
        },
        'host',
        seat,
      );
    }

    session.send({ type: 'storyrelay.game.restart', phaseRevision: session.state.phaseRevision });

    expect(session.state.phase).toBe('lobby');
    expect(session.state.chains).toEqual([]);
  });
});

describe('Story Relay unified roster rules', () => {
  function lobbyWithBots(numberOfPlayers = 4) {
    let state = storyRelayEngine.createInitialState(
      { ...DEFAULT_STORY_RELAY_CONFIG, numberOfPlayers, transitionDurationSeconds: 0 },
      { roomCode: '1234', hostUserId: 'host', nowMs: 1000, commandId: 'create' },
    );
    const context = (actorUserId: string): CommandContext => ({
      actor: { kind: 'user', userId: actorUserId },
      controlledSeat: null,
      nowMs: 1000,
      commandId: 'test',
      randomSeed: 'round',
    });
    const send = (command: StoryRelayCommand, actorUserId = 'host') => {
      const decision = storyRelayEngine.decide(state, command, context(actorUserId));
      if (decision.kind === 'reject') throw new Error(decision.reason);
      state = storyRelayEngine.normalize(decision.events.reduce(storyRelayEngine.evolve, state));
      return state;
    };
    send({ type: 'room.seat.take', seat: 0, profile: { displayName: 'Host' } });
    send({ type: 'room.seat.fillBots' });
    return {
      get state() {
        return state;
      },
      decide: (command: StoryRelayCommand, actorUserId = 'host') =>
        storyRelayEngine.decide(state, command, context(actorUserId)),
    };
  }

  it('rejects a human taking a bot seat (bots occupy seats like any player)', () => {
    const session = lobbyWithBots();
    expect(getBotSeats(session.state.roster)).toEqual([1, 2, 3]);
    const decision = session.decide(
      { type: 'room.seat.take', seat: 2, profile: { displayName: 'Guest' } },
      'guest',
    );
    expect(decision).toEqual({ kind: 'reject', reason: 'seat_taken' });
  });

  it('rejects a config shrink that would strand a bot seat', () => {
    const session = lobbyWithBots(5);
    expect(getBotSeats(session.state.roster)).toEqual([1, 2, 3, 4]);
    const decision = session.decide({
      type: 'storyrelay.config.update',
      config: { ...session.state.config, numberOfPlayers: 4 },
    });
    expect(decision.kind).toBe('reject');
    if (decision.kind !== 'reject') throw new Error('Expected rejection');
    expect(decision.reason).toBe('storyrelay_occupied_seat_out_of_range');
  });
});
