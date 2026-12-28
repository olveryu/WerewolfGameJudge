import { EventEmitter } from 'node:events';

import {
  type CommittedCommandOutcome,
  createRoomCommandResult,
  type RoomCommandResult,
} from '@game-judge/game-engine/platform/protocol/commandResult';
import {
  createCommandDecidedFrame,
  createCommandFrame,
  createCommandThrottledFrame,
  createCommandUnavailableFrame,
  createRevisionReceipt,
} from '@game-judge/game-engine/platform/realtime/protocol';
import type { ElementHandle, Page } from '@playwright/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CLIENT_COMMAND_TIMEOUT_MS,
  durableCommitMs,
  POLL_INTERVAL_MS,
  RECONNECT_TIMEOUT_MS,
  REPLAY_LADDER_MS,
  UI_SETTLE_MS,
} from '../e2e/helpers/budgets';
import {
  awaitCommit,
  awaitNarrationReleased,
  commandFramesOf,
  installCommandFrames,
  takeTestObservations,
} from '../e2e/helpers/command-frames';
import { TESTIDS } from '../packages/web/src/testids';

const TEST_ID = vi.hoisted(() => 'e2e-await-commit-unit');

// awaitCommit runs inside a Playwright test step and registers pages with the running test;
// both need the Playwright runner, so the step runs its body directly here.
vi.mock('@playwright/test', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@playwright/test')>();
  return {
    ...actual,
    test: {
      info: () => ({ testId: TEST_ID }),
      step: <T>(_title: string, body: () => Promise<T>) => body(),
    },
  };
});

const ROOM_CODE = '1234';
const ROOM_ID = 'room-1234';
const COMMAND_TYPE = 'werewolf.role.viewed';
const GUESS = 'drawguess.guess.submit';
const COMMAND_ID = 'cmd-1';
const LABEL = 'HOST';
// Polls of the connection banner after a close until the reconnect budget has passed.
const RECONNECT_POLLS = Math.floor(RECONNECT_TIMEOUT_MS / POLL_INTERVAL_MS) + 1;
// The banner renders a moment after the socket's close (a React commit after the link reducer).
const BANNER_RENDER_MS = 100;
// A new socket connects and syncs before the link goes live and the banner goes (linkReducer.ts
// SYNC_RESULT). One poll interval: the poll that follows the socket's opening reads the recovery.
const SYNC_MS = POLL_INTERVAL_MS;

interface RoomState {
  readonly gameType: 'werewolf';
  readonly roomCode: string;
  readonly hostUserId: string;
}

const STATE: RoomState = { gameType: 'werewolf', roomCode: ROOM_CODE, hostUserId: 'host-user' };

function committedSuccess(): RoomCommandResult<RoomState> {
  return createRoomCommandResult({
    kind: 'committed',
    commandId: COMMAND_ID,
    state: STATE,
    revision: 2,
    outcome: { kind: 'success' },
  });
}

function committedDomainRejected(reason: string): RoomCommandResult<RoomState> {
  return createRoomCommandResult({
    kind: 'committed',
    commandId: COMMAND_ID,
    state: STATE,
    revision: 2,
    outcome: { kind: 'domainRejected', reason },
  });
}

function rejected(reason: string): RoomCommandResult<RoomState> {
  return createRoomCommandResult({ kind: 'rejected', commandId: COMMAND_ID, reason });
}

function revisionReceipt(outcome: CommittedCommandOutcome = { kind: 'success' }) {
  const result = createRoomCommandResult({
    kind: 'committed',
    commandId: COMMAND_ID,
    state: { ...STATE, gameType: 'drawguess' },
    revision: 9,
    outcome,
  });
  if (result.kind !== 'committed') throw new Error('Expected a commit');
  return createRevisionReceipt(ROOM_ID, result);
}

/**
 * A room page as the observation and awaitCommit read it: room sockets announced through
 * `websocket`, frames through each socket's `framesent` / `framereceived` / `close`, and the
 * connection banner (shown whenever the link is not live) through its test ID. As in the product,
 * opening a socket and the link going live (the banner going) are separate steps.
 */
function roomPage(commandType = COMMAND_TYPE) {
  const pageEvents = new EventEmitter();
  const link = { isBannerVisible: false };
  let socket = new EventEmitter();
  const page = {
    on: (event: string, listener: (...args: unknown[]) => void) => pageEvents.on(event, listener),
    getByTestId: (testId: string) => {
      if (testId !== TESTIDS.connectionStatusContainer) {
        throw new Error(`Unexpected test ID in the fake page: ${testId}`);
      }
      return { isVisible: async () => link.isBannerVisible };
    },
  } as unknown as Page;

  const openSocket = (): void => {
    socket = new EventEmitter();
    const announced = Object.assign(socket, {
      url: () => `ws://127.0.0.1:8787/ws?roomCode=${ROOM_CODE}&roomId=${ROOM_ID}`,
    });
    pageEvents.emit('websocket', announced);
  };
  // The key awaitCommit presses: its page task reads the banner, then clicks (pressReadingLink).
  const key = {
    waitForElementState: async () => undefined,
    evaluate: async () => link.isBannerVisible,
  } as unknown as ElementHandle;
  return {
    page,
    key,
    openSocket,
    /** The new socket synced: the link is live and the banner goes. */
    goLive: (): void => {
      link.isBannerVisible = false;
    },
    /**
     * The product replaces the socket (a resume, or a failed attempt): the banner is up and the
     * new socket opens; the old socket's close event arrives when the returned function runs.
     */
    replaceSocket: (): (() => void) => {
      const old = socket;
      link.isBannerVisible = true;
      openSocket();
      return () => old.emit('close');
    },
    sendCommand: (commandId = COMMAND_ID): void => {
      const frame = createCommandFrame(
        STATE.gameType,
        commandId,
        ROOM_CODE,
        { type: commandType },
        null,
      );
      socket.emit('framesent', { payload: JSON.stringify(frame) });
    },
    receive: (frame: unknown): void => {
      socket.emit('framereceived', { payload: JSON.stringify(frame) });
    },
    /** The socket closes and the product shows the connection banner. */
    closeSocket: (): void => {
      link.isBannerVisible = true;
      socket.emit('close');
    },
    /** The socket closes; the banner renders `bannerDelayMs` later. */
    closeSocketBeforeBanner: (bannerDelayMs: number): void => {
      socket.emit('close');
      setTimeout(() => {
        link.isBannerVisible = true;
      }, bannerDelayMs);
    },
  };
}

type FakeRoom = ReturnType<typeof roomPage>;

/** Install the observation, open the room socket, and send the first COMMAND at time 0. */
function startCommand(commandType = COMMAND_TYPE): { room: FakeRoom; commit: Promise<unknown> } {
  const room = roomPage(commandType);
  installCommandFrames(room.page, LABEL);
  room.openSocket();
  room.goLive();
  const since = commandFramesOf(room.page).mark();
  room.sendCommand();
  const commit = awaitCommit(room.page, commandType, { since, emitBudgetMs: UI_SETTLE_MS }).then(
    (receipt) => receipt,
    (error: unknown) => error,
  );
  return { room, commit };
}

/** Run `action` at `atMs` (time since the first send) on the fake clock. */
function at(atMs: number, action: () => void): void {
  setTimeout(action, atMs);
}

/** A new socket opens `SYNC_MS` before `liveAtMs`, and the link goes live at `liveAtMs`. */
function reconnect(room: FakeRoom, liveAtMs: number): void {
  at(liveAtMs - SYNC_MS, room.openSocket);
  at(liveAtMs, room.goLive);
}

interface ParsedFailure {
  readonly name: string;
  readonly reason: string;
  readonly detail: Record<string, unknown>;
}

/** CommitFailure's message: `[label] reason`, the JSON detail, then the recent frames. */
function parseFailure(error: unknown): ParsedFailure {
  if (!(error instanceof Error)) throw new Error(`Expected a CommitFailure, got ${String(error)}`);
  const [headline, detailLine] = error.message.split('\n');
  const prefix = `[${LABEL}] `;
  if (headline === undefined || !headline.startsWith(prefix) || detailLine === undefined) {
    throw new Error(`Unexpected failure message: ${error.message}`);
  }
  const detail: unknown = JSON.parse(detailLine);
  if (typeof detail !== 'object' || detail === null) throw new Error(`No detail: ${detailLine}`);
  return {
    name: error.name,
    reason: headline.slice(prefix.length),
    detail: { ...detail },
  };
}

async function settle(commit: Promise<unknown>): Promise<unknown> {
  await vi.runAllTimersAsync();
  return commit;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
});

afterEach(() => {
  // The fixture teardown releases each test's observations; so does every case here.
  takeTestObservations(TEST_ID);
  vi.useRealTimers();
});

describe('awaitCommit decision', () => {
  it('returns the receipt for a committed success within the client timeout', async () => {
    const { room, commit } = startCommand();
    at(CLIENT_COMMAND_TIMEOUT_MS - 1, () =>
      room.receive(createCommandDecidedFrame(COMMAND_ID, committedSuccess())),
    );

    const receipt = await settle(commit);

    expect(receipt).toMatchObject({
      commandType: COMMAND_TYPE,
      commandId: COMMAND_ID,
      attempts: 1,
      elapsedMs: CLIENT_COMMAND_TIMEOUT_MS - 1,
      revision: 2,
      state: STATE,
    });
  });

  it('returns a version and UI diagnostic, not a snapshot, for the guess receipt', async () => {
    const room = roomPage(GUESS);
    const observation = installCommandFrames(room.page, LABEL);
    room.openSocket();
    const since = observation.mark();
    room.sendCommand();
    room.receive(revisionReceipt());
    const receipt = await awaitCommit(room.page, GUESS, { since, emitBudgetMs: UI_SETTLE_MS });
    expect(receipt).toMatchObject({ commandId: COMMAND_ID, revision: 9, attempts: 1, state: null });
    expect(receipt.uiMessage('the locked guess bar')).toContain('the locked guess bar');
  });

  it('accepts a revision-only guess after replay without inventing state or counting it twice', async () => {
    const { room, commit } = startCommand(GUESS);
    const observation = commandFramesOf(room.page);
    const replayAt = 50 + REPLAY_LADDER_MS[0];
    at(50, () => room.receive(createCommandUnavailableFrame(COMMAND_ID)));
    at(60, () => room.receive({ ...revisionReceipt(), commandId: 'unrelated' }));
    at(replayAt, room.sendCommand);
    at(replayAt + 20, () => {
      room.receive(revisionReceipt());
      room.receive(revisionReceipt());
    });
    const receipt = await settle(commit);
    expect(receipt).toMatchObject({
      commandId: COMMAND_ID,
      commandType: GUESS,
      revision: 9,
      state: null,
      attempts: 2,
      elapsedMs: replayAt + 20,
      next: { seq: observation.mark().seq - 1 },
    });
    expect(observation.timings()).toEqual({
      [GUESS]: { count: 1, replays: 1, decisionMs: [replayAt + 20] },
    });
    expect(observation.recent(1)).toMatchObject([
      { commandId: COMMAND_ID, outcome: 'committed', revision: 9, decision: 'committed success' },
    ]);
  });

  it('does not let a receipt on a replacement socket answer a send before replay', async () => {
    const { room, commit } = startCommand(GUESS);
    at(10, room.closeSocket);
    at(20, room.openSocket);
    at(30, room.goLive);
    at(40, () => room.receive(revisionReceipt()));
    at(50, room.sendCommand);
    at(70, () => room.receive(revisionReceipt({ kind: 'domainRejected', reason: 'locked' })));
    expect(parseFailure(await settle(commit))).toMatchObject({
      reason: 'the server decided committed domainRejected (locked)',
      detail: { attempts: 2, nonFinal: [], elapsedMs: 70 },
    });
    const observation = commandFramesOf(room.page);
    expect(observation.timings()[GUESS]?.decisionMs).toEqual([70]);
    expect(observation.recent(1)).toMatchObject([
      { decision: 'committed domainRejected (locked)' },
    ]);
  });

  it('rejects conflicting full and compact decisions for the same command', async () => {
    const { room, commit } = startCommand(GUESS);
    at(20, () => {
      room.receive(revisionReceipt());
      room.receive(createCommandDecidedFrame(COMMAND_ID, rejected('invalid_guess')));
    });
    expect(parseFailure(await settle(commit)).reason).toContain('two different final answers');
  });

  it.each([
    ['wrong room', { ...revisionReceipt(), roomId: 'different-room' }],
    ['wrong game', { ...revisionReceipt(), gameType: 'avalon' }],
    ['invalid version', { ...revisionReceipt(), revision: 0 }],
    ['missing rejection reason', { ...revisionReceipt(), decision: { kind: 'domainRejected' } }],
    [
      'extra decision field',
      { ...revisionReceipt(), decision: { kind: 'success', text: 'guess' } },
    ],
    ['mixed envelopes', { ...revisionReceipt(), result: committedSuccess() }],
    [
      'mismatched command',
      createCommandDecidedFrame(COMMAND_ID, { ...committedSuccess(), commandId: 'other' }),
    ],
    [
      'missing snapshot',
      {
        ...createCommandDecidedFrame(COMMAND_ID, committedSuccess()),
        result: { ...committedSuccess(), snapshot: undefined },
      },
    ],
  ] as const)('rejects an invalid COMMAND_RESULT: %s', async (_label, frame) => {
    const { room, commit } = startCommand(frame.outcome === 'decided' ? COMMAND_TYPE : GUESS);
    at(20, () => room.receive(frame));
    const failure = await settle(commit);
    expect(failure).toBeInstanceOf(Error);
    expect(failure).toHaveProperty(
      'message',
      expect.stringContaining('room socket protocol violation'),
    );
  });

  it.each([
    ['revision', revisionReceipt()],
    [
      'snapshot',
      createCommandDecidedFrame(
        COMMAND_ID,
        createRoomCommandResult({
          kind: 'committed',
          commandId: COMMAND_ID,
          state: { ...STATE, gameType: 'avalon', isAudioPlaying: false },
          revision: 9,
          outcome: { kind: 'success' },
        }),
      ),
    ],
  ] as const)(
    'cannot answer narration with another game’s %s under the same command ID',
    async (_mode, frame) => {
      const room = roomPage('werewolf.audio.ack');
      const observation = installCommandFrames(room.page, LABEL);
      room.openSocket();
      const since = observation.mark();
      room.sendCommand();
      room.receive(frame);
      await expect(awaitNarrationReleased(room.page, since)).rejects.toThrow(
        'game does not match werewolf.audio.ack',
      );
    },
  );

  it('does not treat a missing narration flag as released', async () => {
    const room = roomPage('werewolf.audio.ack');
    const observation = installCommandFrames(room.page, LABEL);
    room.openSocket();
    const since = observation.mark();
    room.sendCommand();
    room.receive(createCommandDecidedFrame(COMMAND_ID, committedSuccess()));
    await expect(awaitNarrationReleased(room.page, since)).rejects.toThrow(
      'without isAudioPlaying',
    );
  });

  it('reads each narration flag only from its matching committed snapshot', async () => {
    const room = roomPage('werewolf.audio.ack');
    const observation = installCommandFrames(room.page, LABEL);
    room.openSocket();
    const since = observation.mark();
    for (const [commandId, playing] of [
      ['first', true],
      ['second', false],
    ] as const) {
      room.sendCommand(commandId);
      room.receive(
        createCommandDecidedFrame(
          commandId,
          createRoomCommandResult({
            kind: 'committed',
            commandId,
            state: { ...STATE, isAudioPlaying: playing },
            revision: playing ? 2 : 3,
            outcome: { kind: 'success' },
          }),
        ),
      );
    }
    await awaitNarrationReleased(room.page, since);
    await expect(observation.waitForCommand('werewolf.audio.ack', since, 0)).rejects.toThrow(
      'no COMMAND',
    );
  });

  it('reports a server that never answered once the client gave up and nothing was replayed', async () => {
    const { commit } = startCommand();

    const failure = parseFailure(await settle(commit));

    // The client gives up at its timeout; the replay window after it is ladder step 0 + UI settle.
    const windowEnd = CLIENT_COMMAND_TIMEOUT_MS + REPLAY_LADDER_MS[0] + UI_SETTLE_MS;
    expect(failure).toEqual({
      name: 'CommitFailure',
      reason:
        'the server did not answer before the client gave up on the send; it was not replayed',
      detail: {
        commandType: COMMAND_TYPE,
        commandId: COMMAND_ID,
        attempts: 1,
        elapsedMs: windowEnd + 1,
        nonFinal: [],
        clientTimeoutMs: CLIENT_COMMAND_TIMEOUT_MS,
      },
    });
  });

  it('reports a final answer that arrived after the client gave up and was not replayed', async () => {
    const { room, commit } = startCommand();
    const lateByMs = 500;
    at(CLIENT_COMMAND_TIMEOUT_MS + lateByMs, () =>
      room.receive(createCommandDecidedFrame(COMMAND_ID, committedSuccess())),
    );

    const failure = parseFailure(await settle(commit));

    const windowEnd = CLIENT_COMMAND_TIMEOUT_MS + REPLAY_LADDER_MS[0] + UI_SETTLE_MS;
    expect(failure).toEqual({
      name: 'CommitFailure',
      reason: 'the final answer arrived after the client gave up on the send; it was not replayed',
      detail: {
        commandType: COMMAND_TYPE,
        commandId: COMMAND_ID,
        attempts: 1,
        elapsedMs: windowEnd + 1,
        nonFinal: [],
        lateByMs,
        decision: 'committed success',
      },
    });
  });

  it('reports a durable command whose sends all time out without a final answer', async () => {
    const { room, commit } = startCommand();
    // CommandOutbox replays after each timeout, waiting one ladder step per replay already made.
    const secondSend = CLIENT_COMMAND_TIMEOUT_MS + REPLAY_LADDER_MS[0];
    const thirdSend = secondSend + CLIENT_COMMAND_TIMEOUT_MS + REPLAY_LADDER_MS[1];
    at(secondSend, room.sendCommand);
    at(thirdSend, room.sendCommand);

    const failure = parseFailure(await settle(commit));

    expect(failure).toEqual({
      name: 'CommitFailure',
      reason: 'a durable command was replayed without a final answer',
      detail: {
        commandType: COMMAND_TYPE,
        commandId: COMMAND_ID,
        attempts: 3,
        elapsedMs: durableCommitMs(0) + 1,
        nonFinal: [],
        budgetMs: durableCommitMs(0),
        ladderSteps: 2,
        budgetFromMs: 0,
        recoveredMs: null,
      },
    });
  });

  it('lists the non-final answers of a durable command that never reached a final one', async () => {
    const { room, commit } = startCommand();
    // Each send is answered `throttled` at once and replayed after the next ladder step.
    const answerMs = 50;
    let sendAt = 0;
    for (const [index, stepMs] of REPLAY_LADDER_MS.entries()) {
      at(sendAt + answerMs, () => room.receive(createCommandThrottledFrame(COMMAND_ID)));
      sendAt += answerMs + stepMs;
      if (index < REPLAY_LADDER_MS.length - 1) at(sendAt, room.sendCommand);
    }

    const failure = parseFailure(await settle(commit));

    expect(failure).toEqual({
      name: 'CommitFailure',
      reason: 'a durable command was replayed without a final answer',
      detail: {
        commandType: COMMAND_TYPE,
        commandId: COMMAND_ID,
        attempts: REPLAY_LADDER_MS.length,
        elapsedMs: durableCommitMs(0) + 1,
        nonFinal: REPLAY_LADDER_MS.map(() => 'throttled'),
        budgetMs: durableCommitMs(0),
        ladderSteps: REPLAY_LADDER_MS.length - 1,
        budgetFromMs: 0,
        recoveredMs: null,
      },
    });
  });

  it.each([
    ['throttled', createCommandThrottledFrame],
    ['unavailable', createCommandUnavailableFrame],
  ] as const)(
    'reports a non-durable command answered %s that was not replayed',
    async (outcome, nonFinalFrame) => {
      const { room, commit } = startCommand();
      const answerMs = 50;
      at(answerMs, () => room.receive(nonFinalFrame(COMMAND_ID)));

      const failure = parseFailure(await settle(commit));

      // CommandOutbox ends a non-durable command at a non-final answer; the helper waits the
      // window a durable replay would take (ladder step 0 + UI settle) before saying so.
      const windowEnd = answerMs + REPLAY_LADDER_MS[0] + UI_SETTLE_MS;
      expect(failure).toEqual({
        name: 'CommitFailure',
        reason: `the server answered ${outcome} and the command was not replayed`,
        detail: {
          commandType: COMMAND_TYPE,
          commandId: COMMAND_ID,
          attempts: 1,
          elapsedMs: windowEnd + 1,
          nonFinal: [outcome],
        },
      });
    },
  );

  it.each([
    ['rejected', rejected('seat_taken'), 'rejected (seat_taken)'],
    [
      'committed without success',
      committedDomainRejected('not_your_turn'),
      'committed domainRejected (not_your_turn)',
    ],
  ] as const)('reports a final answer %s', async (_case, result, decision) => {
    const { room, commit } = startCommand();
    const answerMs = 100;
    at(answerMs, () => room.receive(createCommandDecidedFrame(COMMAND_ID, result)));

    const failure = parseFailure(await settle(commit));

    expect(failure).toEqual({
      name: 'CommitFailure',
      reason: `the server decided ${decision}`,
      detail: {
        commandType: COMMAND_TYPE,
        commandId: COMMAND_ID,
        attempts: 1,
        elapsedMs: answerMs,
        nonFinal: [],
      },
    });
  });

  it('reports two different final answers for one commandId', async () => {
    const { room, commit } = startCommand();
    const answerMs = 100;
    at(answerMs, () => {
      room.receive(createCommandDecidedFrame(COMMAND_ID, rejected('seat_taken')));
      room.receive(createCommandDecidedFrame(COMMAND_ID, committedSuccess()));
    });

    const failure = parseFailure(await settle(commit));

    expect(failure).toEqual({
      name: 'CommitFailure',
      reason: 'two different final answers for one commandId (protocol violation)',
      detail: {
        commandType: COMMAND_TYPE,
        commandId: COMMAND_ID,
        attempts: 1,
        elapsedMs: answerMs,
        nonFinal: [],
        decisions: ['rejected (seat_taken)', 'committed success'],
      },
    });
  });

  describe('socket closed while the command is in flight', () => {
    const closeAt = 1_000;
    const recoverAt = 2_000;

    it('waits for a new socket when the banner renders after the close', async () => {
      const { room, commit } = startCommand();
      // Later than UI settle after the close: reading the close as a recovery would end the
      // replay window before this recovery.
      const lateRecovery = closeAt + UI_SETTLE_MS + 2_000;
      const replayAt = lateRecovery + 50;
      const answerAt = replayAt + 100;
      at(closeAt, () => room.closeSocketBeforeBanner(BANNER_RENDER_MS));
      reconnect(room, lateRecovery);
      at(replayAt, room.sendCommand);
      at(answerAt, () => room.receive(createCommandDecidedFrame(COMMAND_ID, committedSuccess())));

      const receipt = await settle(commit);

      expect(receipt).toMatchObject({ commandId: COMMAND_ID, attempts: 2, elapsedMs: answerAt });
    });

    it('reports a link that did not recover within the reconnect budget', async () => {
      const { room, commit } = startCommand();
      at(closeAt, room.closeSocket);

      const failure = parseFailure(await settle(commit));

      // The close wakes the wait at closeAt; the link is then polled until the budget passes.
      expect(failure).toEqual({
        name: 'CommitFailure',
        reason: 'the socket closed while the command was in flight; the link did not recover',
        detail: {
          commandType: COMMAND_TYPE,
          commandId: COMMAND_ID,
          attempts: 1,
          elapsedMs: closeAt + RECONNECT_POLLS * POLL_INTERVAL_MS,
          nonFinal: [],
          budgetMs: RECONNECT_TIMEOUT_MS,
          lastSendEndedBy: 'close',
          lastSendEndedMs: closeAt,
        },
      });
    });

    it('reports a command that was not replayed after the link recovered', async () => {
      const { room, commit } = startCommand();
      at(closeAt, room.closeSocket);
      reconnect(room, recoverAt);

      const failure = parseFailure(await settle(commit));

      // The new socket's opening wakes the wait and the poll after it reads the link live; the
      // outbox sends a cut command at once on the next live socket, so the window is UI settle.
      const windowEnd = recoverAt + UI_SETTLE_MS;
      expect(failure).toEqual({
        name: 'CommitFailure',
        reason: 'the socket closed while the command was in flight; it was not replayed',
        detail: {
          commandType: COMMAND_TYPE,
          commandId: COMMAND_ID,
          attempts: 1,
          elapsedMs: windowEnd + 1,
          nonFinal: [],
          recoveredMs: recoverAt,
        },
      });
    });

    it('commits a command replayed on the recovered link', async () => {
      const { room, commit } = startCommand();
      const replayAt = recoverAt + 50;
      const answerAt = replayAt + 100;
      at(closeAt, room.closeSocket);
      reconnect(room, recoverAt);
      at(replayAt, room.sendCommand);
      at(answerAt, () => room.receive(createCommandDecidedFrame(COMMAND_ID, committedSuccess())));

      const receipt = await settle(commit);

      expect(receipt).toMatchObject({ commandId: COMMAND_ID, attempts: 2, elapsedMs: answerAt });
    });

    it('takes no ladder step for the send the close cut short', async () => {
      const { room, commit } = startCommand();
      // Sent again at once on the recovered link; that send times out and nothing follows.
      const secondSend = recoverAt + 50;
      at(closeAt, room.closeSocket);
      reconnect(room, recoverAt);
      at(secondSend, room.sendCommand);

      const failure = parseFailure(await settle(commit));

      // The cut send took no ladder step, so the timed-out resend's replay was due after step 0;
      // with no ladder step taken the command is not known to be durable.
      const windowEnd = secondSend + CLIENT_COMMAND_TIMEOUT_MS + REPLAY_LADDER_MS[0] + UI_SETTLE_MS;
      expect(failure).toEqual({
        name: 'CommitFailure',
        reason:
          'the server did not answer before the client gave up on the send; it was not replayed',
        detail: {
          commandType: COMMAND_TYPE,
          commandId: COMMAND_ID,
          attempts: 2,
          elapsedMs: windowEnd + 1,
          nonFinal: [],
          clientTimeoutMs: CLIENT_COMMAND_TIMEOUT_MS,
        },
      });
    });

    it('starts the durable budget at the first send on the recovered link', async () => {
      const { room, commit } = startCommand();
      // Sent once, closed in flight, sent again at once on the recovered link, then replayed
      // after each timeout: the cut send took no ladder step, so the steps start at 0.
      const secondSend = recoverAt + 50;
      const thirdSend = secondSend + CLIENT_COMMAND_TIMEOUT_MS + REPLAY_LADDER_MS[0];
      const fourthSend = thirdSend + CLIENT_COMMAND_TIMEOUT_MS + REPLAY_LADDER_MS[1];
      at(closeAt, room.closeSocket);
      reconnect(room, recoverAt);
      at(secondSend, room.sendCommand);
      at(thirdSend, room.sendCommand);
      at(fourthSend, room.sendCommand);

      const failure = parseFailure(await settle(commit));

      // The budget runs from the first send on the recovered link, which no ladder step
      // preceded: the receipt deadline of the fourth send, the third from there.
      expect(failure).toEqual({
        name: 'CommitFailure',
        reason: 'a durable command was replayed without a final answer',
        detail: {
          commandType: COMMAND_TYPE,
          commandId: COMMAND_ID,
          attempts: 4,
          elapsedMs: secondSend + durableCommitMs(0) + 1,
          nonFinal: [],
          budgetMs: durableCommitMs(0),
          ladderSteps: 2,
          budgetFromMs: secondSend,
          recoveredMs: recoverAt,
        },
      });
    });

    describe('closed again while the replay is in flight', () => {
      const replayAt = recoverAt + 50;
      const secondClose = replayAt + closeAt;
      // Later than the replay window of the first recovery, within the reconnect budget.
      const secondRecovery = secondClose + RECONNECT_TIMEOUT_MS - 1_000;

      it('commits a command replayed after the second recovery', async () => {
        const { room, commit } = startCommand();
        const secondReplay = secondRecovery + 50;
        const answerAt = secondReplay + 100;
        at(closeAt, room.closeSocket);
        reconnect(room, recoverAt);
        at(replayAt, room.sendCommand);
        at(secondClose, room.closeSocket);
        reconnect(room, secondRecovery);
        at(secondReplay, room.sendCommand);
        at(answerAt, () => room.receive(createCommandDecidedFrame(COMMAND_ID, committedSuccess())));

        const receipt = await settle(commit);

        expect(receipt).toMatchObject({ commandId: COMMAND_ID, attempts: 3, elapsedMs: answerAt });
      });

      it('reports a link that did not recover from the second close', async () => {
        const { room, commit } = startCommand();
        at(closeAt, room.closeSocket);
        reconnect(room, recoverAt);
        at(replayAt, room.sendCommand);
        at(secondClose, room.closeSocket);

        const failure = parseFailure(await settle(commit));

        // The reconnect budget runs from the second close, which wakes the wait; the link is
        // then polled until the budget passes.
        expect(failure).toEqual({
          name: 'CommitFailure',
          reason: 'the socket closed while the command was in flight; the link did not recover',
          detail: {
            commandType: COMMAND_TYPE,
            commandId: COMMAND_ID,
            attempts: 2,
            elapsedMs: secondClose + RECONNECT_POLLS * POLL_INTERVAL_MS,
            nonFinal: [],
            budgetMs: RECONNECT_TIMEOUT_MS,
            lastSendEndedBy: 'close',
            lastSendEndedMs: secondClose,
          },
        });
      });
    });

    it('restarts the durable budget at recovery for a command already replayed', async () => {
      const { room, commit } = startCommand();
      // Durable before the close: the first send timed out and was replayed.
      const secondSend = CLIENT_COMMAND_TIMEOUT_MS + REPLAY_LADDER_MS[0];
      const secondClose = secondSend + closeAt;
      const secondRecovery = secondSend + recoverAt;
      // Sent again at once on the recovered link; the cut second send took no ladder step, so
      // the replays after each timeout continue from step 1.
      const thirdSend = secondRecovery + 50;
      const fourthSend = thirdSend + CLIENT_COMMAND_TIMEOUT_MS + REPLAY_LADDER_MS[1];
      const fifthSend = fourthSend + CLIENT_COMMAND_TIMEOUT_MS + REPLAY_LADDER_MS[2];
      at(secondSend, room.sendCommand);
      at(secondClose, room.closeSocket);
      reconnect(room, secondRecovery);
      at(thirdSend, room.sendCommand);
      at(fourthSend, room.sendCommand);
      at(fifthSend, room.sendCommand);

      const failure = parseFailure(await settle(commit));

      // The budget runs from the first send on the recovered link, which one ladder step
      // preceded: the receipt deadline of the fifth send, the third from there.
      expect(failure).toEqual({
        name: 'CommitFailure',
        reason: 'a durable command was replayed without a final answer',
        detail: {
          commandType: COMMAND_TYPE,
          commandId: COMMAND_ID,
          attempts: 5,
          elapsedMs: thirdSend + durableCommitMs(1) + 1,
          nonFinal: [],
          budgetMs: durableCommitMs(1),
          ladderSteps: 3,
          budgetFromMs: thirdSend,
          recoveredMs: secondRecovery,
        },
      });
    });
  });

  describe('socket closed after the send ended, before its replay', () => {
    // The first send times out at CLIENT_COMMAND_TIMEOUT_MS; the outbox would replay it one
    // ladder step later, but the link drops first and the outbox holds the replay until the
    // next live socket, where it sends it at once (CommandOutbox #advance / isDue).
    const closeAt = CLIENT_COMMAND_TIMEOUT_MS + 500;
    // Later than the timed-out send's replay window, within the reconnect budget.
    const recoverAt = closeAt + RECONNECT_TIMEOUT_MS - 10_000;

    it('commits a command replayed on the recovered link', async () => {
      const { room, commit } = startCommand();
      const replayAt = recoverAt + 50;
      const answerAt = replayAt + 100;
      at(closeAt, room.closeSocket);
      reconnect(room, recoverAt);
      at(replayAt, room.sendCommand);
      at(answerAt, () => room.receive(createCommandDecidedFrame(COMMAND_ID, committedSuccess())));

      const receipt = await settle(commit);

      expect(receipt).toMatchObject({ commandId: COMMAND_ID, attempts: 2, elapsedMs: answerAt });
    });

    it('reports a link that did not recover within the reconnect budget', async () => {
      const { room, commit } = startCommand();
      at(closeAt, room.closeSocket);

      const failure = parseFailure(await settle(commit));

      // The close wakes the wait at closeAt; the link is then polled until the budget passes.
      expect(failure).toEqual({
        name: 'CommitFailure',
        reason: 'the socket closed before the command was replayed; the link did not recover',
        detail: {
          commandType: COMMAND_TYPE,
          commandId: COMMAND_ID,
          attempts: 1,
          elapsedMs: closeAt + RECONNECT_POLLS * POLL_INTERVAL_MS,
          nonFinal: [],
          budgetMs: RECONNECT_TIMEOUT_MS,
          // The send had ended at its timeout; the close only held its replay.
          lastSendEndedBy: 'timeout',
          lastSendEndedMs: CLIENT_COMMAND_TIMEOUT_MS,
        },
      });
    });

    it('reports how the send ended when nothing was replayed after the recovery', async () => {
      const { room, commit } = startCommand();
      at(closeAt, room.closeSocket);
      reconnect(room, recoverAt);

      const failure = parseFailure(await settle(commit));

      // The new socket's open event wakes the wait, so recovery is seen at once; the outbox
      // sends a held replay at once on the next live socket, so the window is UI settle.
      const windowEnd = recoverAt + UI_SETTLE_MS;
      expect(failure).toEqual({
        name: 'CommitFailure',
        reason:
          'the server did not answer before the client gave up on the send; it was not replayed',
        detail: {
          commandType: COMMAND_TYPE,
          commandId: COMMAND_ID,
          attempts: 1,
          elapsedMs: windowEnd + 1,
          nonFinal: [],
          clientTimeoutMs: CLIENT_COMMAND_TIMEOUT_MS,
        },
      });
    });

    it('holds the durable budget while the link is down', async () => {
      const { room, commit } = startCommand();
      // Durable before the close: the first send timed out and was replayed; the replay timed
      // out too, and the link dropped before the next ladder step.
      const secondSend = CLIENT_COMMAND_TIMEOUT_MS + REPLAY_LADDER_MS[0];
      const secondClose = secondSend + CLIENT_COMMAND_TIMEOUT_MS + 500;
      const secondRecovery = secondClose + RECONNECT_TIMEOUT_MS - 1_000;
      const thirdSend = secondRecovery + 50;
      const answerAt = thirdSend + 100;
      at(secondSend, room.sendCommand);
      at(secondClose, room.closeSocket);
      reconnect(room, secondRecovery);
      at(thirdSend, room.sendCommand);
      at(answerAt, () => room.receive(createCommandDecidedFrame(COMMAND_ID, committedSuccess())));

      const receipt = await settle(commit);

      // Counted from the first send the budget would end before the recovery.
      expect(secondRecovery).toBeGreaterThan(durableCommitMs(0));
      expect(receipt).toMatchObject({ commandId: COMMAND_ID, attempts: 3, elapsedMs: answerAt });
    });

    it('holds a replay a later ladder step away when the link drops before it is due', async () => {
      const { room, commit } = startCommand();
      // Each send is answered `throttled` at once, so the third send ends at thirdAnswer and
      // its replay is due ladder step 2 later. The link drops after a step-0 window but before
      // that replay; a step-0 window would have ended before the recovery.
      const answerMs = 50;
      const secondSend = answerMs + REPLAY_LADDER_MS[0];
      const thirdSend = secondSend + answerMs + REPLAY_LADDER_MS[1];
      const thirdAnswer = thirdSend + answerMs;
      const dropAt = thirdAnswer + REPLAY_LADDER_MS[0] + UI_SETTLE_MS + 1_000;
      const recoveredAt = dropAt + RECONNECT_TIMEOUT_MS - 10_000;
      const fourthSend = recoveredAt + 50;
      const answerAt = fourthSend + 100;
      expect(dropAt).toBeLessThan(thirdAnswer + REPLAY_LADDER_MS[2]);
      expect(recoveredAt).toBeGreaterThan(thirdAnswer + REPLAY_LADDER_MS[2] + UI_SETTLE_MS);
      at(answerMs, () => room.receive(createCommandThrottledFrame(COMMAND_ID)));
      at(secondSend, room.sendCommand);
      at(secondSend + answerMs, () => room.receive(createCommandThrottledFrame(COMMAND_ID)));
      at(thirdSend, room.sendCommand);
      at(thirdAnswer, () => room.receive(createCommandThrottledFrame(COMMAND_ID)));
      at(dropAt, room.closeSocket);
      reconnect(room, recoveredAt);
      at(fourthSend, room.sendCommand);
      at(answerAt, () => room.receive(createCommandDecidedFrame(COMMAND_ID, committedSuccess())));

      const receipt = await settle(commit);

      expect(receipt).toMatchObject({ commandId: COMMAND_ID, attempts: 4, elapsedMs: answerAt });
    });

    describe('a close at the end of the replay window', () => {
      // The first send times out; its replay window ends ladder step 0 plus UI settle later.
      const windowEnd = CLIENT_COMMAND_TIMEOUT_MS + REPLAY_LADDER_MS[0] + UI_SETTLE_MS;

      it('holds the replay for a close at the window end', async () => {
        const { room, commit } = startCommand();
        at(windowEnd, room.closeSocket);

        const failure = parseFailure(await settle(commit));

        expect(failure).toEqual({
          name: 'CommitFailure',
          reason: 'the socket closed before the command was replayed; the link did not recover',
          detail: {
            commandType: COMMAND_TYPE,
            commandId: COMMAND_ID,
            attempts: 1,
            elapsedMs: windowEnd + RECONNECT_POLLS * POLL_INTERVAL_MS,
            nonFinal: [],
            budgetMs: RECONNECT_TIMEOUT_MS,
            lastSendEndedBy: 'timeout',
            lastSendEndedMs: CLIENT_COMMAND_TIMEOUT_MS,
          },
        });
      });

      it('ignores a close after the window end and reports how the send ended', async () => {
        const { room, commit } = startCommand();
        at(windowEnd + 1, room.closeSocket);

        const failure = parseFailure(await settle(commit));

        expect(failure).toEqual({
          name: 'CommitFailure',
          reason:
            'the server did not answer before the client gave up on the send; it was not replayed',
          detail: {
            commandType: COMMAND_TYPE,
            commandId: COMMAND_ID,
            attempts: 1,
            elapsedMs: windowEnd + 1,
            nonFinal: [],
            clientTimeoutMs: CLIENT_COMMAND_TIMEOUT_MS,
          },
        });
      });
    });
  });

  describe('pressed while the link was not live', () => {
    // The outbox holds the command and sends it at once when the link turns live, without a
    // ladder step (CommandOutbox setLiveGeneration / #advance); the replays after each timeout
    // start at step 0.
    const recoverAt = 2_000;
    const firstSend = recoverAt + 50;
    const secondSend = firstSend + CLIENT_COMMAND_TIMEOUT_MS + REPLAY_LADDER_MS[0];
    const thirdSend = secondSend + CLIENT_COMMAND_TIMEOUT_MS + REPLAY_LADDER_MS[1];

    /** Close the room socket, press the key at time 0 while the banner is up, then recover. */
    function pressWhileNotLive(sendAt: readonly number[]): {
      room: FakeRoom;
      commit: Promise<unknown>;
    } {
      const room = roomPage();
      installCommandFrames(room.page, LABEL);
      room.openSocket();
      room.goLive();
      room.closeSocket();
      const commit = awaitCommit(room.page, COMMAND_TYPE, room.key).then(
        (receipt) => receipt,
        (error: unknown) => error,
      );
      reconnect(room, recoverAt);
      for (const atMs of sendAt) at(atMs, room.sendCommand);
      return { room, commit };
    }

    it('commits a command whose replays follow the ladder from step 0', async () => {
      const { room, commit } = pressWhileNotLive([firstSend, secondSend, thirdSend]);
      const answerAt = thirdSend + 100;
      at(answerAt, () => room.receive(createCommandDecidedFrame(COMMAND_ID, committedSuccess())));

      const receipt = await settle(commit);

      expect(receipt).toMatchObject({
        commandId: COMMAND_ID,
        attempts: 3,
        elapsedMs: answerAt - firstSend,
      });
    });

    it('reports the durable budget counted from step 0', async () => {
      const { commit } = pressWhileNotLive([firstSend, secondSend, thirdSend]);

      const failure = parseFailure(await settle(commit));

      // The third send's receipt deadline from the first frame, which no ladder step preceded.
      expect(failure).toEqual({
        name: 'CommitFailure',
        reason: 'a durable command was replayed without a final answer',
        detail: {
          commandType: COMMAND_TYPE,
          commandId: COMMAND_ID,
          attempts: 3,
          elapsedMs: durableCommitMs(0) + 1,
          nonFinal: [],
          budgetMs: durableCommitMs(0),
          ladderSteps: 2,
          budgetFromMs: 0,
          recoveredMs: null,
        },
      });
    });

    it('reports a command not sent at once when the link recovered', async () => {
      const { commit } = pressWhileNotLive([recoverAt + UI_SETTLE_MS + 500]);

      const failure = parseFailure(await settle(commit));

      // The press was at time 0, so the time to recovery is the recovery time.
      expect(failure).toMatchObject({
        name: 'CommitFailure',
        reason: 'pressed while the link was not live; no command was sent after it recovered',
        detail: { match: COMMAND_TYPE, budgetMs: UI_SETTLE_MS, recoveredMs: recoverAt },
      });
    });

    it('holds a press made after a close the banner has not shown yet', async () => {
      const room = roomPage();
      installCommandFrames(room.page, LABEL);
      room.openSocket();
      room.goLive();
      room.closeSocketBeforeBanner(BANNER_RENDER_MS);
      const commit = awaitCommit(room.page, COMMAND_TYPE, room.key).then(
        (receipt) => receipt,
        (error: unknown) => error,
      );
      // Later than UI settle after the press: a press read as live would give up first.
      const lateRecovery = UI_SETTLE_MS + 2_000;
      const sendAt = lateRecovery + 50;
      const answerAt = sendAt + 100;
      reconnect(room, lateRecovery);
      at(sendAt, room.sendCommand);
      at(answerAt, () => room.receive(createCommandDecidedFrame(COMMAND_ID, committedSuccess())));

      const receipt = await settle(commit);

      expect(receipt).toMatchObject({ commandId: COMMAND_ID, attempts: 1, elapsedMs: 100 });
    });
  });

  describe("the product replaces the socket and the old socket's close arrives late", () => {
    // The product closes the active socket before it creates the next (SocketChannel open →
    // closeActive); the old socket's close event can still arrive after the new one opened.
    const replaceAt = 1_000;
    const lateCloseAt = replaceAt + 100;
    const liveAt = replaceAt + SYNC_MS;

    it('presses at once on the new live socket', async () => {
      const room = roomPage();
      installCommandFrames(room.page, LABEL);
      room.openSocket();
      room.goLive();
      const closeOld = room.replaceSocket();
      vi.advanceTimersByTime(lateCloseAt - replaceAt);
      closeOld();
      vi.advanceTimersByTime(liveAt - lateCloseAt);
      room.goLive();
      const commit = awaitCommit(room.page, COMMAND_TYPE, room.key).then(
        (receipt) => receipt,
        (error: unknown) => error,
      );
      // From the press: the command goes out on the new socket and is answered.
      at(50, room.sendCommand);
      at(150, () => room.receive(createCommandDecidedFrame(COMMAND_ID, committedSuccess())));

      const receipt = await settle(commit);

      expect(receipt).toMatchObject({ commandId: COMMAND_ID, attempts: 1, elapsedMs: 100 });
    });

    it('commits a cut command replayed on the new socket after the old close', async () => {
      const { room, commit } = startCommand();
      let closeOld = (): void => undefined;
      at(replaceAt, () => {
        closeOld = room.replaceSocket();
      });
      at(lateCloseAt, () => closeOld());
      at(liveAt, room.goLive);
      const replayAt = liveAt + 50;
      const answerAt = replayAt + 100;
      at(replayAt, room.sendCommand);
      at(answerAt, () => room.receive(createCommandDecidedFrame(COMMAND_ID, committedSuccess())));

      const receipt = await settle(commit);

      expect(receipt).toMatchObject({ commandId: COMMAND_ID, attempts: 2, elapsedMs: answerAt });
    });

    it('reports a cut command not replayed once the new socket is live', async () => {
      const { room, commit } = startCommand();
      let closeOld = (): void => undefined;
      at(replaceAt, () => {
        closeOld = room.replaceSocket();
      });
      at(lateCloseAt, () => closeOld());
      at(liveAt, room.goLive);

      const failure = parseFailure(await settle(commit));

      // The new socket is live from liveAt although the newest socket event is the old close;
      // that close woke the wait, so the poll after it reads the recovery.
      const recoveredAt = lateCloseAt + POLL_INTERVAL_MS;
      const windowEnd = recoveredAt + UI_SETTLE_MS;
      expect(failure).toEqual({
        name: 'CommitFailure',
        reason: 'the socket closed while the command was in flight; it was not replayed',
        detail: {
          commandType: COMMAND_TYPE,
          commandId: COMMAND_ID,
          attempts: 1,
          elapsedMs: windowEnd + 1,
          nonFinal: [],
          recoveredMs: recoveredAt,
        },
      });
    });

    it("counts the old socket's close after the replay as a cut of the first send only", async () => {
      const { room, commit } = startCommand();
      let closeOld = (): void => undefined;
      at(replaceAt, () => {
        closeOld = room.replaceSocket();
      });
      at(liveAt, room.goLive);
      const replayAt = liveAt + 50;
      at(replayAt, room.sendCommand);
      const lateAfterReplay = replayAt + 100;
      at(lateAfterReplay, () => closeOld());

      const failure = parseFailure(await settle(commit));

      // The first send was cut (no ladder step); the replay timed out on a socket that stayed
      // open, so its window is ladder step 0 + UI settle after its timeout.
      const windowEnd = replayAt + CLIENT_COMMAND_TIMEOUT_MS + REPLAY_LADDER_MS[0] + UI_SETTLE_MS;
      expect(failure).toEqual({
        name: 'CommitFailure',
        reason:
          'the server did not answer before the client gave up on the send; it was not replayed',
        detail: {
          commandType: COMMAND_TYPE,
          commandId: COMMAND_ID,
          attempts: 2,
          elapsedMs: windowEnd + 1,
          nonFinal: [],
          clientTimeoutMs: CLIENT_COMMAND_TIMEOUT_MS,
        },
      });
    });
  });
});
