import { Buffer } from 'node:buffer';

import {
  DRAWBLUFF_STATE_CODEC,
  type DrawbluffMedia,
  type DrawbluffState,
  getDrawbluffUserSeat,
  isBotSeat,
} from '@game-judge/game-engine/games/drawbluff/public';
import { Hono } from 'hono';
import { PNG } from 'pngjs';

import type { AppEnv } from '../../env';
import { requireAuth } from '../../features/auth/tokenAuth';
import { callDurableObject } from '../../platform/http/callDurableObject';
import { createLogger } from '../../platform/observability/logger';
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
  replayKey,
  replayResponse,
  stageReplay,
} from '../../platform/room/mediaReplay';
import {
  createMediaRoomAccess,
  STANDARD_DRAWING_MEDIA_ROOM_REASONS,
} from '../../platform/room/mediaRoomAccess';

const log = createLogger('drawbluff.media');

async function requireVisibleDrawing(bytes: Uint8Array<ArrayBuffer>) {
  // Only decode after the shared byte and dimension limits. Canvas exports non-interlaced PNGs.
  if (bytes[28] !== 0) failMediaRequest(400, '画作 PNG 格式无效');
  const pixels = await new Promise<Buffer>((resolve, reject) => {
    new PNG().parse(
      Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
      (error, image) => {
        if (error) reject(error);
        else resolve(image.data);
      },
    );
  }).catch((error: unknown) => {
    log.warn('Invalid drawing PNG', { bytes: bytes.length, error: String(error) });
    return failMediaRequest(400, '画作 PNG 格式无效');
  });
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] && (pixels[i] !== 255 || pixels[i + 1] !== 255 || pixels[i + 2] !== 255))
      return;
  }
  log.warn('Rejected blank drawing', { bytes: bytes.length });
  failMediaRequest(400, '不能提交空白画作');
}

const access = createMediaRoomAccess({
  codec: DRAWBLUFF_STATE_CODEC,
  getUserSeat: getDrawbluffUserSeat,
  isBotSeat: (state, seat) => isBotSeat(state.roster, seat),
  reasons: STANDARD_DRAWING_MEDIA_ROOM_REASONS,
});

function readableMedia(
  state: DrawbluffState,
  seat: number | null,
  entryId: string,
): DrawbluffMedia | null {
  const match = state.match;
  if (match === null) return null;
  const previous = match.history.find((picture) => picture.artwork.media?.entryId === entryId);
  if (previous !== undefined) return previous.artwork.media;
  if (match.stage === 'drawing') {
    return (
      match.artworks.find(
        (artwork) => artwork.artistSeat === seat && artwork.media?.entryId === entryId,
      )?.media ?? null
    );
  }
  if (match.stage === 'writing' || match.stage === 'voting' || match.stage === 'reveal') {
    const current = match.artworks[match.pictureIndex];
    return current?.media?.entryId === entryId ? current.media : null;
  }
  return null;
}

export const drawbluffMediaRoutes = new Hono<AppEnv>();

drawbluffMediaRoutes.on(
  'PUT',
  ['/:roomCode/submissions/:submissionId', '/:roomCode/submissions/:submissionId/replay'],
  requireAuth,
  async (c) => {
    const roomContext = await access.readRoom(c.env, c.req.raw, c.req.param('roomCode'));
    const controlledSeat = access.parseControlledSeat(c.req.query('controlledSeat'));
    const seat = access.resolveSeat(roomContext.state, c.var.userId, controlledSeat);
    if (seat === null) return failMediaRequest(403, '请先入座');
    const match = roomContext.state.match;
    if (match === null || match.stage === 'waitingWords' || match.stage === 'ended')
      return failMediaRequest(409, '当前不能提交画作');
    const artwork = match.artworks.find((entry) => entry.artistSeat === seat);
    const submissionId = c.req.param('submissionId');
    if (
      artwork === undefined ||
      artwork.reservation === null ||
      artwork.reservation.submissionId !== submissionId
    )
      return failMediaRequest(409, '上传预留无效或已过期');
    const reservation = artwork.reservation;
    const objectKey = `drawbluff/${roomContext.room.creationId}/game-${roomContext.state.gameSequence}/round-${match.round}/seat-${seat}/${submissionId}.png`;
    const filed = artwork.media?.entryId === reservation.entryId ? artwork.media : null;
    if (
      !filed &&
      (match.stage !== 'drawing' || (match.deadlineAt !== null && Date.now() >= match.deadlineAt))
    )
      return failMediaRequest(409, '当前不能提交画作');
    if (c.req.path.endsWith('/replay')) {
      await stageReplay(
        c.env.GAME_MEDIA,
        c.req.raw,
        objectKey,
        STANDARD_DRAWING_UPLOAD_OPTIONS,
        filed ? (filed.replay ?? null) : undefined,
      );
      return c.json({ success: true as const });
    }
    const upload = await readDrawingUpload(c.req.raw, STANDARD_DRAWING_UPLOAD_OPTIONS);
    if ('status' in upload) return failMediaRequest(upload.status, upload.reason);
    if (filed) {
      if (
        filed.objectKey !== objectKey ||
        filed.byteLength !== upload.bytes.byteLength ||
        filed.sha256 !== upload.sha256
      )
        return failMediaRequest(409, '已上传的画作内容不一致');
    } else {
      await requireVisibleDrawing(upload.bytes);
      await putImmutableDrawing(c.env.GAME_MEDIA, objectKey, reservation.entryId, upload, {
        conflictReason: '已上传的画作内容不一致',
        writeFailedMessage: 'R2 条件写入失败且无已存在对象',
      });
    }
    const replay = filed ? filed.replay : await readStagedReplay(c.env.GAME_MEDIA, objectKey);
    const dispatched = await commitWithReplay(
      roomContext,
      replay,
      (replay) =>
        callDurableObject(() =>
          roomContext.stub.dispatchInternalCommand({
            roomCode: roomContext.room.roomCode,
            roomId: roomContext.room.roomId,
            creationId: roomContext.room.creationId,
            commandId: `drawbluff-media-commit:${submissionId}`,
            systemActorId: `drawbluff-media-route:${submissionId}`,
            command: {
              type: 'drawbluff.drawing.committed',
              gameSequence: roomContext.state.gameSequence,
              round: match.round,
              seat,
              media: {
                entryId: reservation.entryId,
                objectKey,
                byteLength: upload.bytes.byteLength,
                sha256: upload.sha256,
                ...(replay !== undefined ? { replay } : {}),
              },
            },
          }),
        ),
      (state) => {
        const latest = DRAWBLUFF_STATE_CODEC.parse(state).match;
        const winner = latest?.artworks.find(
          (item) => item.artistSeat === seat && item.media?.entryId === reservation.entryId,
        );
        return matchingReplay(winner?.media, objectKey, upload);
      },
    );
    if (dispatched.kind === 'unavailable') {
      return c.json({ success: false as const, reason: dispatched.reason }, 404);
    }
    if (dispatched.result.kind === 'rejected') {
      // A concurrent retry can have committed this very object since our initial read.
      // Only reclaim keys that are neither referenced nor still eligible to commit.
      if (!filed) {
        const latest = await access.readRoom(c.env, c.req.raw, c.req.param('roomCode'));
        const active = latest.state.match;
        if (
          latest.room.creationId === roomContext.room.creationId &&
          !active?.artworks.some(
            (entry) =>
              entry.media?.objectKey === objectKey ||
              (entry.reservation?.submissionId === submissionId &&
                active.stage === 'drawing' &&
                (active.deadlineAt === null || Date.now() < active.deadlineAt)),
          ) &&
          !active?.history.some((picture) => picture.artwork.media?.objectKey === objectKey)
        )
          await c.env.GAME_MEDIA.delete([objectKey, replayKey(objectKey)]);
      }
      return c.json(dispatched.result, 409);
    }
    return drawingCommitResponse(c, dispatched.result);
  },
);

drawbluffMediaRoutes.on(
  'GET',
  ['/:roomCode/media/:entryId', '/:roomCode/media/:entryId/replay'],
  requireAuth,
  async (c) => {
    const roomContext = await access.readRoom(c.env, c.req.raw, c.req.param('roomCode'));
    const controlledSeat = access.parseControlledSeat(c.req.query('controlledSeat'));
    const seat = access.resolveSeat(roomContext.state, c.var.userId, controlledSeat);
    const media = readableMedia(roomContext.state, seat, c.req.param('entryId'));
    if (media === null) return failMediaRequest(404, '画作不存在');
    if (c.req.path.endsWith('/replay')) {
      if (roomContext.state.match?.stage !== 'ended')
        return failMediaRequest(403, '终局后才可回放');
      if (!media.replay) return failMediaRequest(404, '回放不存在');
      return replayResponse(c.env.GAME_MEDIA, media.objectKey, media.replay);
    }
    const object = await c.env.GAME_MEDIA.get(media.objectKey);
    if (object === null) return failMediaRequest(410, '画作已过期');
    return buildDrawingGetResponse(object, c.req.header('if-none-match'));
  },
);
