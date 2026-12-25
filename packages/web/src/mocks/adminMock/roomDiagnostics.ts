/**
 * Local mock of the room diagnostics logs: a seven-player drawbluff room with its connection,
 * narration and command checkpoints, enough rows that the client log spans two pages, and a
 * deleted code whose look-up crosses two room instances while the server log times out.
 */
import type {
  RoomCheckpoint,
  RoomDiagnosticsPage,
  RoomLogSource,
} from '@/features/admin/model/roomDiagnostics';

export const DIAGNOSED_ROOM_CODE = '2705';
export const DIAGNOSED_ROOM_ID = '7f3c9a1e5b2d4c6f8a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f';
/** 2026-12-21 04:31:00 UTC. */
export const DIAGNOSED_CREATED_AT = Date.UTC(2026, 11, 21, 4, 31, 0);
/** A code no longer listed, used by two room instances two days apart. */
export const DELETED_ROOM_CODE = '9579';
const DELETED_ROOM_IDS = [
  '1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f809',
  '9e8d7c6b5a49382716051f2e3d4c5b6a798897a6b5c4d3e2f1a0b9c8d7e6f5a4',
] as const;
/** How far back a look-up by code reads. */
export const DIAGNOSTICS_LOOKBACK_MS = 7 * 86_400_000;
/** The rows one page carries, as the real providers ask for. */
const DIAGNOSTICS_PAGE_SIZE = 100;

export const DIAGNOSED_PLAYERS = [
  { userId: 'u-host-linjian', displayName: '林间听雨（房主）' },
  { userId: 'u-anshan-laotie', displayName: '鞍山老铁今晚必赢不吃狼刀' },
  { userId: 'u-shenyang-xia', displayName: '沈阳小龙虾配哈尔滨啤酒' },
  { userId: 'u-shanghai-cat', displayName: '上海外滩看夜景的猫' },
  { userId: 'u-soul-painter', displayName: '画画全靠灵魂' },
  { userId: 'u-anon-3f2a', displayName: null },
  { userId: 'u-salted-fish', displayName: '一只路过的咸鱼' },
] as const;

function uuid(seed: number): string {
  const hex = (n: number, len: number) =>
    Math.abs(Math.imul(n + 7, 2654435761) >>> 0)
      .toString(16)
      .padStart(8, '0')
      .repeat(4)
      .slice(0, len);
  return `${hex(seed, 8)}-${hex(seed + 1, 4)}-4${hex(seed + 2, 3)}-a${hex(seed + 3, 3)}-${hex(seed + 4, 12)}`;
}

function buildRoomTimeline(roomId: string, start: number) {
  const client: RoomCheckpoint[] = [];
  const server: RoomCheckpoint[] = [];
  let t = start + 4000;
  let revision = 1;
  let commandSeed = 100;
  const at = (seconds: number) => (t += seconds * 1000);
  const user = (index: number) => {
    const player = DIAGNOSED_PLAYERS[index];
    if (player === undefined) throw new Error(`[FAIL-FAST] No mock player ${index}`);
    return { userId: player.userId };
  };
  type Facts = Partial<Omit<RoomCheckpoint, 'time' | 'event' | 'roomId'>>;
  const c = (index: number, event: RoomCheckpoint['event'], extra: Facts = {}) =>
    client.push({ roomId, time: t, event, ...user(index), ...extra });
  const s = (index: number | null, event: RoomCheckpoint['event'], extra: Facts = {}) =>
    server.push({ roomId, time: t + 40, event, ...(index === null ? {} : user(index)), ...extra });

  // Everyone joins.
  for (let i = 0; i < 7; i += 1) {
    at(i === 0 ? 0 : 23);
    c(i, 'room.link.changed', { phase: 'connecting' });
    at(0.4);
    c(i, 'room.link.changed', { phase: 'live' });
    c(i, 'room.sync.completed', { revision, durationMs: 380 + i * 41 });
  }
  // Host starts: command decided, delivered to 7.
  const command = (
    index: number,
    outcome: NonNullable<RoomCheckpoint['outcome']> = 'success',
    extra: { readonly phaseChanged?: boolean; readonly delivered?: number } = {},
  ) => {
    const commandId = uuid((commandSeed += 5));
    at(2);
    c(index, 'room.command.sent', { commandId, revision });
    s(index, 'room.command.decided', {
      commandId,
      outcome,
      revision: outcome === 'success' ? revision + 1 : revision,
      phaseChanged: outcome === 'success' && extra.phaseChanged !== false,
      shouldBroadcast: outcome === 'success',
      durationMs: 18,
    });
    if (outcome === 'success') {
      revision += 1;
      s(null, 'room.state.delivery', { revision, delivered: extra.delivered ?? 7 });
    }
    at(0.3);
    c(index, 'room.command.settled', { commandId, outcome });
  };
  at(30);
  command(0);
  // Narration batch 1.
  at(1);
  c(0, 'room.audio.started', { audioBatchId: 1 });
  for (let i = 1; i < 7; i += 1) c(i, 'room.action.blocked', { reason: 'narration' });
  at(8);
  c(0, 'room.audio.completed', { audioBatchId: 1, durationMs: 7920 });
  c(0, 'room.audio.ackRequested', { audioBatchId: 1 });
  command(0);
  at(0.2);
  c(0, 'room.audio.acknowledged', { audioBatchId: 1 });
  for (let i = 0; i < 7; i += 1) c(i, 'room.action.ready', { revision });

  // Drawing phase: phones go background, one reconnects with 1006.
  at(41);
  c(1, 'room.visibility.changed', { visible: false });
  at(3);
  s(1, 'room.socket.closed', { code: 1006 });
  c(1, 'room.link.changed', { phase: 'waiting', cause: 'hidden' });
  at(36);
  c(1, 'room.visibility.changed', { visible: true });
  c(1, 'room.link.changed', { phase: 'connecting', cause: 'backoff' });
  at(1.2);
  c(1, 'room.link.changed', { phase: 'live' });
  c(1, 'room.sync.completed', { revision, durationMs: 1240 });
  at(12);
  s(2, 'room.socket.closed', { code: 1006 });
  c(2, 'room.link.changed', { phase: 'waiting', cause: 'network' });
  at(4.5);
  c(2, 'room.link.changed', { phase: 'connecting', cause: 'backoff' });
  at(6);
  c(2, 'room.link.changed', { phase: 'connecting', cause: 'timeout' });
  at(5.4);
  c(2, 'room.link.changed', { phase: 'live' });
  c(2, 'room.sync.completed', { revision, durationMs: 2210 });
  s(null, 'room.delivery.skipped', { revision });

  // Submissions, one by one.
  for (const i of [3, 0, 4, 6, 1, 5, 2]) {
    at(i === 2 ? 95 : 21 + i * 3);
    command(i, 'success', { phaseChanged: false, delivered: 7 });
  }
  // Replay after a stall.
  at(4);
  const replayId = uuid(999);
  const replayTask = uuid(1000);
  c(5, 'room.interaction.checkpoint', { taskId: replayTask, revision, stage: 'mounted' });
  c(5, 'room.interaction.checkpoint', { taskId: replayTask, revision, stage: 'reading' });
  c(5, 'room.action.blocked', { taskId: replayTask, revision, reason: 'disabled' });
  at(2);
  c(5, 'room.action.ready', { taskId: replayTask, revision });
  c(5, 'room.interaction.checkpoint', { taskId: replayTask, revision, stage: 'confirm' });
  at(0.1);
  c(5, 'room.interaction.checkpoint', { taskId: replayTask, revision, stage: 'guarded' });
  at(0.3);
  c(5, 'room.interaction.checkpoint', { taskId: replayTask, revision, stage: 'armed' });
  at(1);
  c(5, 'room.command.sent', { taskId: replayTask, commandId: replayId });
  at(6);
  c(5, 'room.command.replayed', { taskId: replayTask, commandId: replayId });
  s(5, 'room.command.decided', {
    commandId: replayId,
    outcome: 'success',
    revision,
    isReplay: true,
    phaseChanged: false,
    shouldBroadcast: false,
  });
  at(0.3);
  c(5, 'room.command.settled', {
    taskId: replayTask,
    commandId: replayId,
    outcome: 'undelivered',
    cause: 'timeout',
  });
  // Countdown settles.
  at(5);
  command(0);
  // Fake answers.
  for (const i of [6, 3, 0, 1, 4, 2]) {
    at(18 + i * 2);
    command(i, 'success', { phaseChanged: false });
  }
  at(3);
  command(5, 'domainRejected');
  at(4);
  s(5, 'room.command.throttled');
  at(2);
  command(5);
  at(5);
  command(0);
  // Vote.
  for (const i of [0, 1, 2, 3, 4, 5, 6]) {
    at(3 + i);
    command(i, 'success', { phaseChanged: false });
  }
  at(1);
  c(4, 'room.visibility.changed', { visible: false });
  at(20);
  c(4, 'room.visibility.changed', { visible: true });
  at(5);
  command(0);
  at(1);
  c(0, 'room.audio.started', { audioBatchId: 2 });
  const resumeTask = uuid(1001);
  c(0, 'room.interaction.checkpoint', { taskId: resumeTask, revision, stage: 'resume' });
  c(0, 'room.action.blocked', { taskId: resumeTask, revision, reason: 'narration' });
  at(6);
  c(0, 'room.audio.completed', { audioBatchId: 2, durationMs: 6110 });
  c(0, 'room.audio.ackRequested', { audioBatchId: 2 });
  command(0);
  c(0, 'room.audio.acknowledged', { audioBatchId: 2 });
  c(0, 'room.action.ready', { taskId: resumeTask, revision });

  const newestFirst = (a: RoomCheckpoint, b: RoomCheckpoint) => b.time - a.time;
  return { client: client.reverse().sort(newestFirst), server: server.reverse().sort(newestFirst) };
}

const DAY_MS = 86_400_000;
const listed = buildRoomTimeline(DIAGNOSED_ROOM_ID, DIAGNOSED_CREATED_AT);
const [newer, older] = DELETED_ROOM_IDS.map((roomId, index) =>
  buildRoomTimeline(roomId, DIAGNOSED_CREATED_AT - index * 2 * DAY_MS),
);
if (newer === undefined || older === undefined) throw new Error('[FAIL-FAST] Two deleted rooms');
/** The newer instance keeps its last 70 client rows, so the first page spans both instances. */
const NEWER_CLIENT_ROWS = 70;
const deleted = [{ ...newer, client: newer.client.slice(0, NEWER_CLIENT_ROWS) }, older];

/**
 * One page of a source, as the worker answers it: newest first, `cursor` the rows already read.
 * The log is fixed, so the window is echoed, not applied.
 */
export function diagnosticsPage(input: {
  readonly roomCode: string;
  readonly roomId: string | null;
  readonly source: RoomLogSource;
  readonly from: number;
  readonly to: number;
  readonly cursor: string | null;
}): RoomDiagnosticsPage {
  const { roomCode, roomId, source, from, to } = input;
  const base = { roomCode, roomId, from, to, source };
  if (roomCode === DELETED_ROOM_CODE && source === 'server')
    return { ...base, status: 'timeout', events: [], oldest: null, next: null };
  const timelines =
    roomCode === DIAGNOSED_ROOM_CODE ? [listed] : roomCode === DELETED_ROOM_CODE ? deleted : [];
  const rows = timelines
    .flatMap((timeline) => timeline[source])
    .filter((row) => roomId === null || row.roomId === roomId)
    .toSorted((a, b) => b.time - a.time);
  const offset = input.cursor === null ? 0 : Number(input.cursor);
  if (!Number.isSafeInteger(offset) || offset < 0)
    throw new Error(`[FAIL-FAST] Invalid mock diagnostics cursor ${input.cursor}`);
  const end = offset + DIAGNOSTICS_PAGE_SIZE;
  const events = rows.slice(offset, end);
  return {
    ...base,
    status: 'ok',
    events,
    oldest: events.at(-1)?.time ?? null,
    next: end < rows.length ? String(end) : null,
  };
}
