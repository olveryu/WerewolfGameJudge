/**
 * DrawGuess 终稿画作上传与读取路由（需登录）。
 *
 * PUT /:roomCode/submissions/:submissionId — 画手在 roundEnd 上传终稿 PNG，
 *   校验通过后写入 R2，再经内部命令 drawguess.drawing.committed 入册。
 * GET /:roomCode/media/:entryId — roundEnd 读取本轮已提交的终稿 PNG；
 *   ended 读取本局 turnHistory 内任一已提交终稿（本局复盘）。
 *
 * @throws 400 PNG 数据非法，401 未登录，403 无权访问，404 房间/媒体不存在，
 *   409 预留过期或内容冲突，410 已入册画作的 R2 对象已过生命周期，413 超过大小上限。
 */

import {
  DRAWGUESS_STATE_CODEC,
  type DrawGuessMedia,
  type DrawGuessState,
  getDrawGuessUserSeat,
  isBotSeat,
} from '@game-judge/game-engine/games/drawguess/public';
import { type DrawingReplay } from '@game-judge/game-engine/platform/drawing/replay';
import { canonicalJson } from '@game-judge/game-engine/platform/protocol/canonicalJson';
import { Hono } from 'hono';

import type { AppEnv } from '../../env';
import { requireAuth } from '../../features/auth/tokenAuth';
import { callDurableObject } from '../../platform/http/callDurableObject';
import {
  buildDrawingGetResponse,
  drawingCommitResponse,
  failMediaRequest,
  putImmutableDrawing,
  readDrawingUpload,
  STANDARD_DRAWING_UPLOAD_OPTIONS,
} from '../../platform/room/mediaDrawing';
import {
  commitWithReplay,
  matchingReplay,
  readStagedReplay,
  replayResponse,
  stageReplay,
} from '../../platform/room/mediaReplay';
import {
  createMediaRoomAccess,
  STANDARD_DRAWING_MEDIA_ROOM_REASONS,
} from '../../platform/room/mediaRoomAccess';
import type { ActiveRoomDirectoryEntry } from '../../platform/room/roomDirectory';

const mediaRoomAccess = createMediaRoomAccess({
  codec: DRAWGUESS_STATE_CODEC,
  getUserSeat: getDrawGuessUserSeat,
  isBotSeat: (state, seat) => isBotSeat(state.roster, seat),
  reasons: STANDARD_DRAWING_MEDIA_ROOM_REASONS,
});

function buildObjectKey(
  room: ActiveRoomDirectoryEntry,
  state: DrawGuessState,
  submissionId: string,
): string {
  if (state.phase.kind !== 'roundEnd') return failMediaRequest(409, '当前不是结算阶段');
  return `drawguess/${room.creationId}/${state.phaseRevision}/turn-${state.turnIndex}/${submissionId}.png`;
}

/**
 * The filed drawing an entry id may read: in roundEnd only the current
 * turn's, once ended any turn of the finished game's history; no other
 * phase serves a drawing.
 */
function findReadableDrawing(state: DrawGuessState, entryId: string): DrawGuessMedia | null {
  const phase = state.phase;
  if (phase.kind === 'roundEnd') {
    return phase.pngEntry !== null && phase.reservation?.entryId === entryId
      ? phase.pngEntry
      : null;
  }
  if (phase.kind !== 'ended') return null;
  const turn = state.turnHistory.find((record) => record.entryId === entryId);
  return turn === undefined ? null : turn.pngEntry;
}

export const drawGuessMediaRoutes = new Hono<AppEnv>();

drawGuessMediaRoutes.on(
  'PUT',
  ['/:roomCode/submissions/:submissionId', '/:roomCode/submissions/:submissionId/replay'],
  requireAuth,
  async (c) => {
    const roomContext = await mediaRoomAccess.readRoom(c.env, c.req.raw, c.req.param('roomCode'));
    const controlledSeat = mediaRoomAccess.parseControlledSeat(c.req.query('controlledSeat'));
    const seat = mediaRoomAccess.resolveSeat(roomContext.state, c.var.userId, controlledSeat);
    if (seat === null) return failMediaRequest(403, '请先入座');
    if (roomContext.state.phase.kind !== 'roundEnd')
      return failMediaRequest(409, '当前不是结算阶段');
    const submissionId = c.req.param('submissionId');
    const reservation = roomContext.state.phase.reservation;
    if (
      reservation === null ||
      reservation.submissionId !== submissionId ||
      reservation.authorSeat !== seat ||
      reservation.turnIndex !== roomContext.state.turnIndex
    ) {
      return failMediaRequest(409, '上传预留无效或已过期');
    }
    const objectKey = buildObjectKey(roomContext.room, roomContext.state, submissionId);
    const committed = roomContext.state.phase.pngEntry;
    const strokes = roomContext.state.phase.strokes;
    const verify = (value: DrawingReplay) =>
      canonicalJson(value.elements) ===
      canonicalJson(strokes.map(({ authorSeat: _seat, ...element }) => element));
    if (c.req.path.endsWith('/replay')) {
      await stageReplay(
        c.env.GAME_MEDIA,
        c.req.raw,
        objectKey,
        STANDARD_DRAWING_UPLOAD_OPTIONS,
        committed ? (committed.replay ?? null) : undefined,
        verify,
      );
      return c.json({ success: true as const });
    }
    const upload = await readDrawingUpload(c.req.raw, STANDARD_DRAWING_UPLOAD_OPTIONS);
    if ('status' in upload) {
      return failMediaRequest(upload.status, upload.reason);
    }
    if (
      committed &&
      (committed.objectKey !== objectKey ||
        committed.sha256 !== upload.sha256 ||
        committed.byteLength !== upload.bytes.byteLength)
    )
      return failMediaRequest(409, '已上传的画作内容不一致');
    if (!committed)
      await putImmutableDrawing(c.env.GAME_MEDIA, objectKey, reservation.entryId, upload, {
        conflictReason: '已上传的画作内容不一致',
        writeFailedMessage: 'R2 条件写入失败且无已存在对象',
      });

    const replay = committed
      ? committed.replay
      : await readStagedReplay(c.env.GAME_MEDIA, objectKey, verify);
    const dispatched = await commitWithReplay(
      roomContext,
      replay,
      (replay) =>
        callDurableObject(() =>
          roomContext.stub.dispatchInternalCommand({
            roomCode: roomContext.room.roomCode,
            roomId: roomContext.room.roomId,
            creationId: roomContext.room.creationId,
            commandId: `drawguess-media-commit:${submissionId}`,
            systemActorId: `drawguess-media-route:${submissionId}`,
            command: {
              type: 'drawguess.drawing.committed',
              turnIndex: roomContext.state.turnIndex,
              submissionId,
              objectKey,
              byteLength: upload.bytes.byteLength,
              sha256: upload.sha256,
              ...(replay !== undefined ? { replay } : {}),
            },
          }),
        ),
      (state) =>
        matchingReplay(
          findReadableDrawing(DRAWGUESS_STATE_CODEC.parse(state), reservation.entryId),
          objectKey,
          upload,
        ),
    );
    if (dispatched.kind === 'unavailable') {
      return c.json({ success: false as const, reason: dispatched.reason }, 404);
    }
    if (dispatched.result.kind === 'rejected') {
      return c.json(dispatched.result, 409);
    }
    return drawingCommitResponse(c, dispatched.result);
  },
);

drawGuessMediaRoutes.on(
  'GET',
  ['/:roomCode/media/:entryId', '/:roomCode/media/:entryId/replay'],
  requireAuth,
  async (c) => {
    const roomContext = await mediaRoomAccess.readRoom(c.env, c.req.raw, c.req.param('roomCode'));
    const controlledSeat = mediaRoomAccess.parseControlledSeat(c.req.query('controlledSeat'));
    const seat = mediaRoomAccess.resolveSeat(roomContext.state, c.var.userId, controlledSeat);
    if (seat === null) return failMediaRequest(403, '请先入座');
    const pngEntry = findReadableDrawing(roomContext.state, c.req.param('entryId'));
    if (pngEntry === null) return failMediaRequest(404, '画作不存在');
    if (c.req.path.endsWith('/replay')) {
      if (roomContext.state.phase.kind !== 'ended') return failMediaRequest(403, '终局后才可回放');
      if (!pngEntry.replay) return failMediaRequest(404, '回放不存在');
      return replayResponse(c.env.GAME_MEDIA, pngEntry.objectKey, pngEntry.replay);
    }
    const object = await c.env.GAME_MEDIA.get(pngEntry.objectKey);
    // 已入册的终稿过了 R2 生命周期：如实答复永久缺失，而非服务端错误。
    if (object === null) return failMediaRequest(410, '画作已过期');
    return buildDrawingGetResponse(object, c.req.header('if-none-match'));
  },
);
