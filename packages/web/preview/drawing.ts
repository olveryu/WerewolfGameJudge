import {
  PICTIONARY_DRAWING_HEIGHT,
  PICTIONARY_DRAWING_WIDTH,
  PICTIONARY_STATE_CODEC,
  type PictionaryCommand,
  type PictionaryState,
  projectPictionaryStateForUser,
} from '@game-judge/game-engine/games/pictionary/public';
import { createRoomSnapshot } from '@game-judge/game-engine/platform/protocol/roomSnapshot';

import type { DrawingMediaTransport } from '@/features/drawing/services/createDrawingMediaTransport';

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
        replay: null,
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
