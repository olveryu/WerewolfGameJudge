/**
 * createStoryRelayHostManagement characterization (AU-31): phase × host
 * snapshots from real engine states; a finished round closes on the
 * shared review.
 */
import {
  DEFAULT_STORY_RELAY_CONFIG,
  getStoryRelayTaskForSeat,
  parseStoryRelayState,
  type StoryRelayCommand,
  storyRelayEngine,
  type StoryRelayState,
} from '@game-judge/game-engine/games/storyrelay/public';

import {
  createRoomSetupCapabilities,
  type RoomCapabilities,
} from '@/features/room/model/RoomCapabilities';
import { hostTaskAction } from '@/test-utils/hostTask';
import { assertRoomKeyKind, pressRoomKey, roomKeyState } from '@/test-utils/keyGroup';

import { createStoryRelayHostManagement } from '../storyRelayRoomAdapter';

type CommandContext = Parameters<typeof storyRelayEngine.decide>[2];

function capabilities(
  isSetup: boolean,
): Pick<RoomCapabilities, 'canConfigureGame' | 'canFillBots' | 'canClearSeats' | 'canShareRoom'> {
  return createRoomSetupCapabilities({
    isSetup,
    isHost: true,
    mySeat: 0,
    supportsBots: true,
    hasOccupiedSeats: true,
    isRoomFull: false,
    requestTakeSeat: vi.fn(),
    requestMoveSeat: vi.fn(),
    leaveSeat: vi.fn(),
    kickSeat: vi.fn(),
    clearSeats: vi.fn(),
    fillBots: vi.fn(),
    configureGame: vi.fn(),
    shareRoom: vi.fn(),
  });
}

const submit = vi.fn(async () => true);

function build(state: StoryRelayState, isSetup: boolean) {
  return createStoryRelayHostManagement({
    state,
    capabilities: capabilities(isSetup),
    submit,
  });
}

function session() {
  let nowMs = 1000;
  let commandNumber = 0;
  let state: StoryRelayState = storyRelayEngine.createInitialState(
    { ...DEFAULT_STORY_RELAY_CONFIG, numberOfPlayers: 4, transitionDurationSeconds: 0 },
    { roomCode: '1234', hostUserId: 'host', nowMs, commandId: 'create' },
  );
  const send = (command: StoryRelayCommand, controlledSeat: number | null = null) => {
    const context: CommandContext = {
      actor: { kind: 'user', userId: 'host' },
      controlledSeat,
      nowMs,
      commandId: `command:${commandNumber++}`,
      randomSeed: 'round',
    };
    const decision = storyRelayEngine.decide(state, command, context);
    if (decision.kind === 'reject') throw new Error(`rejected: ${decision.reason}`);
    state = parseStoryRelayState(
      JSON.parse(
        JSON.stringify(
          storyRelayEngine.normalize(decision.events.reduce(storyRelayEngine.evolve, state)),
        ),
      ),
    );
  };
  const sendSystem = (command: StoryRelayCommand) => {
    const context: CommandContext = {
      actor: { kind: 'system', effectId: 'effect:1' },
      controlledSeat: null,
      nowMs,
      commandId: `command:${commandNumber++}`,
      randomSeed: 'round',
    };
    const decision = storyRelayEngine.decide(state, command, context);
    if (decision.kind === 'reject') throw new Error(`rejected: ${decision.reason}`);
    state = parseStoryRelayState(
      JSON.parse(
        JSON.stringify(
          storyRelayEngine.normalize(decision.events.reduce(storyRelayEngine.evolve, state)),
        ),
      ),
    );
  };
  const settleAtDeadline = () => {
    if (state.deadlineAt === null) throw new Error('Missing deadline');
    nowMs = state.deadlineAt;
    sendSystem({ type: 'storyrelay.phase.settleExpired' });
  };
  return {
    get state() {
      return state;
    },
    send,
    seatHost() {
      send({ type: 'room.seat.take', seat: 0, profile: { displayName: '房主' } });
    },
    fillAndStart() {
      send({ type: 'room.seat.fillBots' });
      send({ type: 'storyrelay.game.begin' });
    },
    finishStep() {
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
          seat === 0 ? null : seat,
        );
      }
      // Every seat ready armed the 5 s countdown; its expiry opens the collection.
      settleAtDeadline();
      for (let seat = 0; seat < 4; seat += 1) {
        const task = getStoryRelayTaskForSeat(state, seat);
        if (task === null) throw new Error('Missing task');
        send(
          {
            type: 'storyrelay.text.submit',
            roundId: task.roundId,
            stepIndex: task.stepIndex,
            chainId: task.chainId,
            text: `第 ${task.stepIndex} 棒 ${seat} 号`,
          },
          seat === 0 ? null : seat,
        );
      }
    },
    settle: settleAtDeadline,
    playToGallery() {
      for (let step = 0; step < 4; step += 1) {
        this.finishStep();
        this.settle();
      }
    },
  };
}

describe('createStoryRelayHostManagement', () => {
  it('pins the lobby panel: start gated on a full room, room trio present', () => {
    const game = session();
    game.seatHost();
    const model = build(game.state, true);
    expect(model?.pendingActionKeys).toEqual(['start-game']);
    const start = model?.actions[0];
    expect(start).toMatchObject({
      key: 'start-game',
      testID: 'start-game-button',
      press: { kind: 'blocked', reason: '座位尚未坐满（还差 3 人）' },
    });
    game.send({ type: 'room.seat.fillBots' });
    expect(roomKeyState(build(game.state, true)?.actions[0])).toMatchObject({ kind: 'ready' });
  });

  it('derives the task body from the lobby start gate', () => {
    const game = session();
    game.seatHost();
    const blocked = hostTaskAction(build(game.state, true));
    expect(blocked).toMatchObject({ key: 'start-game', label: '开始游戏' });
    if (blocked === null) throw new Error('expected an action task body');
    expect(roomKeyState(blocked)).toEqual({
      kind: 'blocked',
      reason: '座位尚未坐满（还差 3 人）',
    });

    game.send({ type: 'room.seat.fillBots' });
    const ready = hostTaskAction(build(game.state, true));
    assertRoomKeyKind(ready, 'ready');
  });

  it('offers a confirmed restart during writing without an advancement task', async () => {
    const game = session();
    game.seatHost();
    game.fillAndStart();
    expect(game.state.phase).toBe('answering');
    const model = build(game.state, false);
    expect(model.task).toBeNull();
    expect(model.actions.map((action) => action.key)).toEqual(['restart']);
    const action = model.actions[0]!;
    expect(action).toMatchObject({
      key: 'restart',
      category: 'danger',
      press: { kind: 'submit' },
    });
    if (roomKeyState(action).kind !== 'ready') throw new Error('expected an enabled restart');
    submit.mockClear();
    expect(action.confirmation).toMatchObject({ tone: 'danger', confirmLabel: '重新开始' });
    expect(action.confirmation?.body).toContain('不结算完成奖励');
    pressRoomKey(action);
    expect(submit).toHaveBeenCalledWith(
      '重新开始',
      {
        type: 'storyrelay.game.restart',
        phaseRevision: game.state.phaseRevision,
      },
      { actionKey: 'restart' },
    );
  });

  it('keeps only the abort action outside answering while the round can abort', () => {
    const game = session();
    game.seatHost();
    game.fillAndStart();
    game.finishStep();
    expect(game.state.phase).toBe('transition');
    const model = build(game.state, false);
    expect(model?.actions.map((action) => action.key)).toEqual(['restart']);
  });

  it('warns that restarting the final transition does not settle rewards', () => {
    const game = session();
    game.seatHost();
    game.fillAndStart();
    for (let step = 0; step < 4; step += 1) {
      game.finishStep();
      if (step < 3) game.settle();
    }
    expect(game.state.completedAt).not.toBeNull();
    const action = build(game.state, false).actions[0];
    assertRoomKeyKind(action, 'ready');
    expect(action.confirmation?.body).toContain('不结算完成奖励');
  });

  it('allows restart during the already-settled gallery', () => {
    const game = session();
    game.seatHost();
    game.fillAndStart();
    game.playToGallery();
    expect(game.state.phase).toBe('gallery');
    const model = build(game.state, false);
    expect(model.task).toBeNull();
    const action = model.actions[0];
    assertRoomKeyKind(action, 'ready');
    expect(action.confirmation?.body).toContain('本局已结算');
  });

  it('pins the ended terminal on the shared builders', () => {
    const game = session();
    game.seatHost();
    game.fillAndStart();
    game.playToGallery();
    game.send({ type: 'storyrelay.gallery.finish', phaseRevision: game.state.phaseRevision });
    expect(game.state.phase).toBe('ended');
    const model = build(game.state, false);
    const actions = model?.actions ?? [];
    expect(actions.map((action) => action.key)).toEqual(['restart']);
    expect(actions.map((action) => action.testID)).toEqual(['restart-button']);
    expect(model.task).toEqual({
      kind: 'moves',
      moves: [{ actionKey: 'restart', standing: 'available' }],
    });
    expect(model.pendingActionKeys).toEqual([]);
  });
});
