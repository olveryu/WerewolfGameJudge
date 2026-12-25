/**
 * Identity Viewing Protocol — avalon scenario (P-1 batch C).
 *
 * Avalon follows the protocol: dealing (avalon.roles.assign) lands in
 * the viewing stage with an empty record (avalon.role.viewed,
 * idempotent), and play is gated at the host's begin command
 * (avalon.game.begin) — the night only opens once every seated
 * player has viewed their role. Bot seats count like everyone else;
 * the host fills their records with the scaffold action
 * (avalon.bots.markAllBotsViewed). Same-named scenario files live in
 * each compliant game's __tests__.
 */

import type { CommandContext } from '../../../platform/engine';
import { describeIdentityViewingProtocol } from '../../../platform/room/__tests__/identityViewingScenarios';
import { haveAllViewed, listUnviewedSeats } from '../../../platform/room/identityViewing';
import { isBotSeat } from '../../../platform/room/seating';
import type { AvalonCommand } from '../commands/types';
import { AVALON_REASONS, type AvalonEffect } from '../domain/decision';
import { getAvalonNightParticipants } from '../domain/nightSteps';
import { getAvalonViewModel } from '../domain/visibility';
import { avalonEngine } from '../engine';
import { parseAvalonState } from '../state/parseState';
import {
  AVALON_NIGHT_STEPS,
  type AvalonConfig,
  type AvalonState,
  DEFAULT_AVALON_CONFIG,
  getAvalonViewingParticipants,
} from '../state/types';
import { viewNight } from './avalonNightDriver';

function game(configOverrides: Partial<AvalonConfig> = {}, humanCount?: number) {
  const nowMs = 1000;
  let commandNumber = 0;
  const numberOfPlayers = configOverrides.numberOfPlayers ?? DEFAULT_AVALON_CONFIG.numberOfPlayers;
  let state: AvalonState = avalonEngine.createInitialState(
    { ...DEFAULT_AVALON_CONFIG, ...configOverrides },
    { roomCode: '1234', hostUserId: 'host', nowMs, commandId: 'create' },
  );
  const effects: AvalonEffect[] = [];
  const context = (userId: string, controlledSeat: number | null = null): CommandContext => ({
    actor: { kind: 'user', userId },
    controlledSeat,
    nowMs,
    commandId: `command:${commandNumber++}`,
    randomSeed: `seed:${commandNumber}`,
  });
  const apply = (command: AvalonCommand, ctx: CommandContext) => {
    const decision = avalonEngine.decide(state, command, ctx);
    if (decision.kind === 'reject') throw new Error(`rejected: ${decision.reason}`);
    state = parseAvalonState(
      JSON.parse(
        JSON.stringify(avalonEngine.normalize(decision.events.reduce(avalonEngine.evolve, state))),
      ),
    );
    effects.push(...decision.effects);
    return state;
  };
  const send = (command: AvalonCommand, userId = 'host', controlledSeat: number | null = null) =>
    apply(command, context(userId, controlledSeat));
  const decideAs = (
    command: AvalonCommand,
    userId = 'host',
    controlledSeat: number | null = null,
  ) => avalonEngine.decide(state, command, context(userId, controlledSeat));
  const seatUser = (seat: number) => (seat === 0 ? 'host' : `u${seat}`);
  /** The host ack for the batch currently queued in the harness state. */
  const currentAck = (): AvalonCommand => ({
    type: 'avalon.audio.ack',
    audioBatchId: state.audioBatchId,
  });
  const seatCount = humanCount ?? numberOfPlayers;
  for (let seat = 0; seat < seatCount; seat += 1) {
    send({ type: 'room.seat.take', seat, profile: { displayName: `P${seat}` } }, seatUser(seat));
  }
  if (humanCount !== undefined && humanCount < numberOfPlayers) {
    send({ type: 'room.seat.fillBots' });
  }

  const api = {
    get state() {
      return state;
    },
    effects,
    send,
    decideAs,
    seatUser,
    currentAck,
    startGame() {
      send({ type: 'avalon.roles.assign', gameSequence: state.gameSequence });
    },
    /** Begins play from the viewing stage; acks the opening narration. */
    begin() {
      send({ type: 'avalon.game.begin', gameSequence: state.gameSequence });
      if (state.isAudioPlaying) send(currentAck(), 'host');
    },
    view(seat: number) {
      send({ type: 'avalon.role.viewed', gameSequence: state.gameSequence }, seatUser(seat));
    },
    viewAllHumans() {
      for (let seat = 0; seat < numberOfPlayers; seat += 1) {
        if (!isBotSeat(state.roster, seat)) api.view(seat);
      }
    },
    markAllBotsViewed() {
      send({ type: 'avalon.bots.markAllBotsViewed', gameSequence: state.gameSequence }, 'host');
    },
    /** Confirms every night step's participants, in order. */
    walkNight() {
      for (const step of AVALON_NIGHT_STEPS) {
        if (state.phase.kind !== 'night') break;
        if (state.isAudioPlaying) send(currentAck(), 'host');
        const participants = getAvalonNightParticipants(state.roles, step);
        for (const seat of participants) {
          if (isBotSeat(state.roster, seat)) {
            send(viewNight(state), 'host', seat);
          } else {
            send(viewNight(state), seatUser(seat));
          }
        }
      }
      if (state.isAudioPlaying) send(currentAck(), 'host');
    },
    seatOfRole(role: string): number {
      const seat = Object.keys(state.roles).find((key) => state.roles[Number(key)] === role);
      if (seat === undefined) throw new Error(`role ${role} not dealt`);
      return Number(seat);
    },
  };
  return api;
}

describe('Identity Viewing Protocol — avalon record and pre-quest checkpoint', () => {
  it('rejects role.viewed in the lobby', () => {
    const session = game({ numberOfPlayers: 5 });
    const decision = session.decideAs(
      { type: 'avalon.role.viewed', gameSequence: session.state.gameSequence },
      session.seatUser(1),
    );
    expect(decision.kind).toBe('reject');
    if (decision.kind === 'reject') expect(decision.reason).toBe(AVALON_REASONS.phase);
  });

  it('still confirms an already-viewed seat after play began (D-2)', () => {
    const session = game({ numberOfPlayers: 5 });
    session.startGame();
    session.viewAllHumans();
    session.begin();
    expect(session.state.phase.kind).toBe('night');
    const decision = session.decideAs(
      { type: 'avalon.role.viewed', gameSequence: session.state.gameSequence },
      session.seatUser(2),
    );
    expect(decision.kind).toBe('commit');
    if (decision.kind === 'commit') expect(decision.events).toEqual([]);
  });

  it('rejects a confirmation replayed from an earlier deal', () => {
    const session = game({ numberOfPlayers: 5 });
    session.startGame();
    const previous = session.state.gameSequence;
    session.send({ type: 'avalon.game.restart', gameSequence: previous, wasEnded: false });
    session.startGame();
    const decision = session.decideAs(
      { type: 'avalon.role.viewed', gameSequence: previous },
      session.seatUser(2),
    );
    expect(decision.kind).toBe('reject');
    if (decision.kind === 'reject') expect(decision.reason).toBe(AVALON_REASONS.phase);
  });

  it('records views idempotently and projects them per viewer', () => {
    const session = game({ numberOfPlayers: 5 });
    session.startGame();
    expect(session.state.roleViewedSeats).toEqual([]);

    session.view(2);
    expect(session.state.roleViewedSeats).toEqual([2]);
    session.view(2);
    expect(session.state.roleViewedSeats).toEqual([2]);
    session.view(0);
    expect(session.state.roleViewedSeats).toEqual([0, 2]);

    expect(getAvalonViewModel(session.state, 2).hasViewedRole).toBe(true);
    expect(getAvalonViewModel(session.state, 1).hasViewedRole).toBe(false);
    expect(getAvalonViewModel(session.state, 1).unviewedRoleSeats).toEqual([1, 3, 4]);
    expect(
      listUnviewedSeats(
        getAvalonViewingParticipants(session.state),
        session.state.roleViewedSeats,
      ).map((participant) => participant.seat),
    ).toEqual([1, 3, 4]);
  });

  it('holds the game in the viewing stage until the last human views, then begin opens the night', () => {
    const session = game({ numberOfPlayers: 5 });
    session.startGame();
    expect(session.state.phase.kind).toBe('viewing');
    // Dealing queues no audio and opens no night (the reported bug).
    expect(session.state.isAudioPlaying).toBe(false);
    expect(session.state.pendingAudioEffects).toEqual([]);
    // A loyal servant has no night step; leave exactly that seat unviewed.
    const servant = session.seatOfRole('loyalServant');
    for (let seat = 0; seat < 5; seat += 1) {
      if (seat !== servant) session.view(seat);
    }
    expect(
      haveAllViewed(getAvalonViewingParticipants(session.state), session.state.roleViewedSeats),
    ).toBe(false);

    const blocked = session.decideAs({
      type: 'avalon.game.begin',
      gameSequence: session.state.gameSequence,
    });
    expect(blocked.kind).toBe('reject');
    if (blocked.kind === 'reject') expect(blocked.reason).toBe(AVALON_REASONS.notAllViewed);
    expect(session.state.phase.kind).toBe('viewing');

    session.view(servant);
    session.send({ type: 'avalon.game.begin', gameSequence: session.state.gameSequence });
    expect(session.state.phase.kind).toBe('night');
    // The opening narration is queued by begin, and only by begin.
    expect(session.state.pendingAudioEffects.map((effect) => effect.audioKey)).toEqual([
      'night',
      'evil_reveal',
    ]);
    session.send(session.currentAck(), 'host');
    session.walkNight();
    expect(session.state.phase.kind).toBe('nominate');
    expect(
      haveAllViewed(getAvalonViewingParticipants(session.state), session.state.roleViewedSeats),
    ).toBe(true);
  });

  it('blocks begin on unmarked bot seats until the host marks them', () => {
    const session = game({ numberOfPlayers: 5 }, 1);
    session.startGame();
    session.viewAllHumans();
    // Every human has viewed; the bot seats are the remaining blockers.
    expect(getAvalonViewModel(session.state, 0).unviewedRoleSeats).toEqual([1, 2, 3, 4]);
    const blocked = session.decideAs({
      type: 'avalon.game.begin',
      gameSequence: session.state.gameSequence,
    });
    expect(blocked.kind).toBe('reject');
    if (blocked.kind === 'reject') expect(blocked.reason).toBe(AVALON_REASONS.notAllViewed);
    session.markAllBotsViewed();
    session.begin();
    expect(session.state.phase.kind).toBe('night');
    session.walkNight();
    expect(session.state.phase.kind).toBe('nominate');
  });

  it('records nothing at deal time; the host scaffold action records the bot seats', () => {
    const session = game({ numberOfPlayers: 5 }, 3);
    session.startGame();
    expect(session.state.roleViewedSeats).toEqual([]);
    session.markAllBotsViewed();
    expect(session.state.roleViewedSeats).toEqual([3, 4]);
    // A human viewing afterwards joins the same record.
    session.view(1);
    expect(session.state.roleViewedSeats).toEqual([1, 3, 4]);
  });

  it('rejects the scaffold action from a non-host', () => {
    const session = game({ numberOfPlayers: 5 }, 3);
    session.startGame();
    const decision = session.decideAs(
      { type: 'avalon.bots.markAllBotsViewed', gameSequence: session.state.gameSequence },
      session.seatUser(1),
    );
    expect(decision.kind).toBe('reject');
    if (decision.kind === 'reject') expect(decision.reason).toBe(AVALON_REASONS.notHostMarkBots);
  });

  it('records nothing at deal time in an all-human room', () => {
    const session = game({ numberOfPlayers: 5 });
    session.startGame();
    expect(session.state.roleViewedSeats).toEqual([]);
  });

  it('holds begin until humans viewed AND bots are marked, in either order', () => {
    const humansFirst = game({ numberOfPlayers: 5 }, 3);
    humansFirst.startGame();
    humansFirst.viewAllHumans();
    // Humans alone do not release the checkpoint.
    expect(
      humansFirst.decideAs({
        type: 'avalon.game.begin',
        gameSequence: humansFirst.state.gameSequence,
      }).kind,
    ).toBe('reject');
    humansFirst.markAllBotsViewed();
    expect(
      humansFirst.decideAs({
        type: 'avalon.game.begin',
        gameSequence: humansFirst.state.gameSequence,
      }).kind,
    ).toBe('commit');

    const botsFirst = game({ numberOfPlayers: 5 }, 3);
    botsFirst.startGame();
    botsFirst.markAllBotsViewed();
    // Bots alone do not release the checkpoint either.
    expect(
      botsFirst.decideAs({ type: 'avalon.game.begin', gameSequence: botsFirst.state.gameSequence })
        .kind,
    ).toBe('reject');
    botsFirst.viewAllHumans();
    expect(
      botsFirst.decideAs({ type: 'avalon.game.begin', gameSequence: botsFirst.state.gameSequence })
        .kind,
    ).toBe('commit');
  });

  it('rejects first delivery of the previous host requests after restart and a fresh deal', () => {
    const session = game({ numberOfPlayers: 5 }, 3);
    const deal = { type: 'avalon.roles.assign', gameSequence: session.state.gameSequence } as const;
    session.startGame();
    session.viewAllHumans();
    session.markAllBotsViewed();
    const begin = { type: 'avalon.game.begin', gameSequence: session.state.gameSequence } as const;
    session.send({
      type: 'avalon.game.restart',
      gameSequence: begin.gameSequence,
      wasEnded: false,
    });
    const stale = { kind: 'reject', reason: AVALON_REASONS.phase };
    expect(session.decideAs(deal)).toEqual(stale);
    session.startGame();
    expect(
      session.decideAs({ type: 'avalon.bots.markAllBotsViewed', gameSequence: begin.gameSequence }),
    ).toEqual(stale);
    expect(session.state.roleViewedSeats).toEqual([]);
    session.markAllBotsViewed();
    expect(session.state.roleViewedSeats).toEqual([3, 4]);
    session.viewAllHumans();
    expect(session.decideAs(begin)).toEqual(stale);
    expect(session.state.pendingAudioEffects).toEqual([]);
    session.begin();
    expect(session.state.phase.kind).toBe('night');
  });

  it('rejects a second begin after the night has opened, queuing no extra audio', () => {
    const session = game({ numberOfPlayers: 5 });
    session.startGame();
    session.viewAllHumans();
    session.send({ type: 'avalon.game.begin', gameSequence: session.state.gameSequence });
    expect(session.state.phase.kind).toBe('night');
    expect(session.state.pendingAudioEffects.map((effect) => effect.audioKey)).toEqual([
      'night',
      'evil_reveal',
    ]);
    // The opening narration holds the table first; once it has played the phase refuses.
    expect(
      session.decideAs({ type: 'avalon.game.begin', gameSequence: session.state.gameSequence }),
    ).toMatchObject({
      kind: 'reject',
      reason: AVALON_REASONS.audioPlaying,
    });
    expect(session.state.pendingAudioEffects.map((effect) => effect.audioKey)).toEqual([
      'night',
      'evil_reveal',
    ]);
    session.send({ type: 'avalon.audio.ack', audioBatchId: session.state.audioBatchId });
    expect(
      session.decideAs({ type: 'avalon.game.begin', gameSequence: session.state.gameSequence }),
    ).toMatchObject({
      kind: 'reject',
      reason: AVALON_REASONS.phase,
    });
  });

  it('rejects begin from a non-host and outside the viewing stage', () => {
    const session = game({ numberOfPlayers: 5 });
    const inLobby = session.decideAs({
      type: 'avalon.game.begin',
      gameSequence: session.state.gameSequence,
    });
    expect(inLobby.kind).toBe('reject');
    if (inLobby.kind === 'reject') expect(inLobby.reason).toBe(AVALON_REASONS.phase);
    session.startGame();
    session.viewAllHumans();
    const nonHost = session.decideAs(
      { type: 'avalon.game.begin', gameSequence: session.state.gameSequence },
      session.seatUser(1),
    );
    expect(nonHost.kind).toBe('reject');
    if (nonHost.kind === 'reject') expect(nonHost.reason).toBe(AVALON_REASONS.notHostBegin);
  });
});

describeIdentityViewingProtocol({
  game: 'avalon',
  seating: 'humansAndBots',
  makeSession: () => {
    const session = game({ numberOfPlayers: 5 }, 3);
    session.startGame();
    return {
      viewedSeats: () => session.state.roleViewedSeats,
      participants: () => getAvalonViewingParticipants(session.state),
      view: (seat) => {
        // Bot seats have no user to view with; the driver marks them
        // through the host scaffold action (all bots at once).
        if (isBotSeat(session.state.roster, seat)) session.markAllBotsViewed();
        else session.view(seat);
      },
      markAllBotsViewed: () => session.markAllBotsViewed(),
      isCheckpointOpen: () => {
        // The checkpoint is the host's begin gate: probe it with a
        // non-mutating decide so the shared scenarios can ask at any
        // point without consuming the transition.
        return (
          session.decideAs(
            { type: 'avalon.game.begin', gameSequence: session.state.gameSequence },
            'host',
          ).kind === 'commit'
        );
      },
    };
  },
});
