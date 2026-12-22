import { ROOM_CODE_PATTERN } from '@game-judge/game-engine/platform/protocol/roomCode';
import * as z from 'zod/mini';

export const eventLabels = {
  'room.link.changed': '连接变化',
  'room.visibility.changed': '页面可见性变化',
  'room.sync.completed': '客户端已同步',
  'room.command.sent': '命令已发送',
  'room.command.replayed': '命令重发',
  'room.command.settled': '客户端命令结果',
  'room.action.ready': '操作已就绪',
  'room.action.blocked': '操作受阻',
  'room.audio.started': '语音开始',
  'room.audio.completed': '语音播放完成',
  'room.audio.ackRequested': '请求确认语音',
  'room.audio.acknowledged': '语音确认成功',
  'room.bgm.changed': '背景音乐状态变化',
  'room.bgm.released': '背景音乐资源释放',
  'room.socket.closed': '连接关闭',
  'room.command.decided': '服务端命令结果',
  'room.command.unavailable': '命令不可用',
  'room.state.delivery': '状态已投递至套接字',
  'room.command.throttled': '命令限流',
  'room.delivery.skipped': '连接已离开，跳过投递',
} as const;

const integer = z.int().check(z.nonnegative());
const checkpoint = z.strictObject({
  time: integer,
  event: z.custom<keyof typeof eventLabels>(
    (value) => typeof value === 'string' && Object.hasOwn(eventLabels, value),
  ),
  roomId: z.nullish(z.string().check(z.regex(/^[0-9a-f]{64}$/i))),
  commandId: z.optional(z.uuidv4()),
  revision: z.nullish(integer),
  outcome: z.nullish(z.string()),
  phase: z.nullish(z.string()),
  cause: z.nullish(z.string()),
  reason: z.nullish(z.string()),
  visible: z.nullish(z.boolean()),
  audioBatchId: z.nullish(integer),
  durationMs: z.nullish(integer),
  code: z.optional(integer),
  isReplay: z.optional(z.boolean()),
  phaseChanged: z.optional(z.boolean()),
  shouldBroadcast: z.optional(z.boolean()),
  delivered: z.optional(integer),
});
const source = z.strictObject({
  status: z.enum(['ok', 'unconfigured', 'denied', 'timeout', 'limited', 'invalid', 'unavailable']),
  events: z.array(checkpoint),
  truncated: z.boolean(),
});
export const roomDiagnosticsSchema = z.strictObject({
  roomCode: z.string().check(z.regex(ROOM_CODE_PATTERN)),
  from: integer,
  to: integer,
  client: source,
  server: source,
});
export type RoomTimeline = z.output<typeof roomDiagnosticsSchema>;
export type RoomCheckpoint = z.output<typeof checkpoint>;
