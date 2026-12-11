import {
  DRAWBLUFF_STATE_CODEC,
  type DrawbluffMedia,
  type DrawbluffState,
  getDrawbluffUserSeat,
  isBotSeat,
  projectDrawbluffStateForUser,
} from '@game-judge/game-engine/games/drawbluff/public';
import { Hono } from 'hono';

import type { AppEnv } from '../../env';
import { requireAuth } from '../../features/auth/tokenAuth';
import { callDurableObject } from '../../platform/http/callDurableObject';
import {
  buildDrawingGetResponse,
  failMediaRequest,
  putImmutableDrawing,
  readDrawingUpload,
  STANDARD_DRAWING_UPLOAD_OPTIONS,
} from '../../platform/room/mediaDrawing';
import {
  createMediaRoomAccess,
  STANDARD_DRAWING_MEDIA_ROOM_REASONS,
} from '../../platform/room/mediaRoomAccess';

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

drawbluffMediaRoutes.put('/:roomCode/submissions/:submissionId', requireAuth, async (c) => {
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
  const upload = await readDrawingUpload(c.req.raw, STANDARD_DRAWING_UPLOAD_OPTIONS);
  if ('status' in upload) return failMediaRequest(upload.status, upload.reason);
  if (artwork.media !== null) {
    if (
      artwork.media.entryId !== reservation.entryId ||
      artwork.media.objectKey !== objectKey ||
      artwork.media.byteLength !== upload.bytes.byteLength ||
      artwork.media.sha256 !== upload.sha256
    )
      return failMediaRequest(409, '已上传的画作内容不一致');
  } else {
    if (match.stage !== 'drawing') return failMediaRequest(409, '当前不能提交画作');
    await putImmutableDrawing(c.env.GAME_MEDIA, objectKey, reservation.entryId, upload, {
      conflictReason: '已上传的画作内容不一致',
      writeFailedMessage: 'R2 条件写入失败且无已存在对象',
    });
  }
  const dispatched = await callDurableObject(() =>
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
        },
      },
    }),
  );
  if (dispatched.kind === 'unavailable') {
    return c.json({ success: false as const, reason: dispatched.reason }, 404);
  }
  if (dispatched.result.kind === 'rejected') {
    return c.json(dispatched.result, 409);
  }
  return c.json(
    {
      ...dispatched.result,
      snapshot: {
        ...dispatched.result.snapshot,
        state: projectDrawbluffStateForUser(
          DRAWBLUFF_STATE_CODEC.parse(dispatched.result.snapshot.state),
          c.var.userId,
        ),
      },
    },
    200,
  );
});

drawbluffMediaRoutes.get('/:roomCode/media/:entryId', requireAuth, async (c) => {
  const roomContext = await access.readRoom(c.env, c.req.raw, c.req.param('roomCode'));
  const controlledSeat = access.parseControlledSeat(c.req.query('controlledSeat'));
  const seat = access.resolveSeat(roomContext.state, c.var.userId, controlledSeat);
  const media = readableMedia(roomContext.state, seat, c.req.param('entryId'));
  if (media === null) return failMediaRequest(404, '画作不存在');
  const object = await c.env.GAME_MEDIA.get(media.objectKey);
  if (object === null) return failMediaRequest(410, '画作已过期');
  return buildDrawingGetResponse(object, c.req.header('if-none-match'));
});
