import {
  PICTIONARY_DRAWING_HEIGHT,
  PICTIONARY_DRAWING_WIDTH,
  PICTIONARY_STATE_CODEC,
  type PictionaryCommand,
  type PictionaryState,
  projectPictionaryStateForUser,
} from '@game-judge/game-engine/games/pictionary/public';
import {
  DRAWING_REPLAY_SCHEMA,
  getDrawingReplayDuration,
} from '@game-judge/game-engine/platform/drawing/replay';
import { createRoomSnapshot } from '@game-judge/game-engine/platform/protocol/roomSnapshot';

import type { DrawingMediaTransport } from '@/features/drawing/services/createDrawingMediaTransport';
import type { drawingReplayTransport } from '@/features/drawing/services/drawingArchive';

/** The five marks of the seeded illustration, in canonical canvas coordinates. */
const replaySample = DRAWING_REPLAY_SCHEMA.parse({
  version: 1,
  elements: [
    {
      id: 'body',
      kind: 'ellipse',
      color: '#F5C542',
      width: 30,
      start: { x: 379 / 1024, y: 200 / 768 },
      end: { x: 655 / 1024, y: 592 / 768 },
    },
    {
      id: 'rim',
      kind: 'ellipse',
      color: '#3478F6',
      width: 14,
      start: { x: 184 / 1024, y: 77 / 768 },
      end: { x: 840 / 1024, y: 323 / 768 },
    },
    {
      id: 'line',
      kind: 'line',
      color: '#171717',
      width: 5,
      start: { x: 0.5, y: 0.25 },
      end: { x: 0.5, y: 512 / 768 },
    },
    ...[456, 568].map((x) => ({
      id: `eye-${x}`,
      kind: 'brush',
      color: '#000000',
      width: 14,
      points: [{ x: x / 1024, y: 354 / 768 }],
    })),
  ],
});

export const replaySampleReference = {
  byteLength: JSON.stringify(replaySample).length,
  sha256: 'a'.repeat(64),
  durationMs: getDrawingReplayDuration(replaySample),
};

const replays = new Map<string, string>();
export const previewReplayTransport: typeof drawingReplayTransport = {
  async stage(path, body, signal) {
    const submission = new URL(path, location.origin).pathname.split('/').at(-2);
    if (!submission) throw new Error('缺少预览画作预留');
    const text = await body.text();
    signal.throwIfAborted();
    replays.set(decodeURIComponent(submission), text);
  },
  async read(_game, _roomCode, entryId, signal) {
    signal.throwIfAborted();
    const text =
      window.previewSession?.pictures.get(`replay:${entryId}`) ?? replays.get(`replay:${entryId}`);
    return text ? DRAWING_REPLAY_SCHEMA.parse(JSON.parse(text)) : replaySample;
  },
};

/** Preview media is local to this session; seeded examples use the matching sample above. */
export function filePreviewReplay(submissionId: string, entryId: string) {
  const text = replays.get(submissionId);
  if (!text) return null;
  const replay = DRAWING_REPLAY_SCHEMA.parse(JSON.parse(text));
  (window.previewSession?.pictures ?? replays).set(`replay:${entryId}`, text);
  return {
    byteLength: new Blob([text]).size,
    sha256: 'a'.repeat(64),
    durationMs: getDrawingReplayDuration(replay),
  };
}

export const drawingSample = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 768"><rect width="1024" height="768" fill="white"/><ellipse cx="517" cy="396" rx="138" ry="196" fill="none" stroke="#F5C542" stroke-width="30"/><ellipse cx="512" cy="200" rx="328" ry="123" fill="none" stroke="#3478F6" stroke-width="14"/><path d="M512 192v320" stroke="#171717" stroke-width="5"/><circle cx="456" cy="354" r="7"/><circle cx="568" cy="354" r="7"/></svg>')}`;

/** Keep uploaded pictures in the session, not the iframe that submitted them. */
export function storePng(pictures: Map<string, string>, id: string, bytes: Uint8Array) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 32_768)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 32_768));
  pictures.set(id, `data:image/png;base64,${globalThis.btoa(binary)}`);
}

function currentDrawingRoom() {
  const session = window.previewSession;
  const userId = new URLSearchParams(location.search).get('viewer');
  if (!session || !userId) throw new Error('未连接画画接龙预览');
  const { state, revision } = session.read();
  return {
    session,
    revision,
    view: projectPictionaryStateForUser(PICTIONARY_STATE_CODEC.parse(state), userId),
  };
}

/** The production transport is a singleton; only the isolated preview entry installs this port. */
export const previewDrawingMedia: DrawingMediaTransport<PictionaryState> = {
  async readDrawingDataUri(_, entryId) {
    const { session, view } = currentDrawingRoom();
    const entry = view.chains.flatMap((chain) => chain.entries).find((item) => item.id === entryId);
    if (entry?.kind !== 'drawing') throw new Error('当前视角没有此画作');
    const picture = session.pictures.get(entryId);
    if (picture) return picture;
    if (entry.media.objectKey.startsWith('pictionary/test/')) return drawingSample;
    throw new Error(`缺少预览画作 ${entryId}`);
  },
  async uploadDrawing(_, submissionId, png, controlledSeat, signal) {
    const bytes = new Uint8Array(await png.arrayBuffer());
    signal?.throwIfAborted();
    const { session, view } = currentDrawingRoom();
    const reservation = view.reservations.find((item) => item.submissionId === submissionId);
    if (
      !reservation ||
      (controlledSeat !== null && controlledSeat !== reservation.authorSeat) ||
      window.frameElement?.hasAttribute('hidden')
    )
      throw new Error('预览画作预留无效');
    const replay = filePreviewReplay(submissionId, reservation.entryId);
    const command: PictionaryCommand = {
      type: 'pictionary.drawing.commit',
      submissionId,
      media: {
        objectKey: `preview/${submissionId}.png`,
        contentType: 'image/png',
        width: PICTIONARY_DRAWING_WIDTH,
        height: PICTIONARY_DRAWING_HEIGHT,
        byteLength: bytes.length,
        sha256: 'a'.repeat(64),
        replay: replay && { ...replay, objectKey: `preview/${submissionId}.strokes.json` },
      },
    };
    const result = session.dispatch(
      command,
      { kind: 'system', effectId: `media-${submissionId}` },
      null,
    );
    if (result.kind === 'rejected') return result;
    if (result.outcome.kind !== 'domainRejected')
      storePng(session.pictures, reservation.entryId, bytes);
    const next = currentDrawingRoom();
    return { ...result, snapshot: createRoomSnapshot(next.view, next.revision) };
  },
};
