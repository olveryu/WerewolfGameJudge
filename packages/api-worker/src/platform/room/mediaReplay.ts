import {
  DRAWING_REPLAY_SCHEMA,
  type DrawingReplay,
  type DrawingReplayReference,
  getDrawingReplayDuration,
  MAX_REPLAY_BYTES,
} from '@game-judge/game-engine/platform/drawing/replay';
import { REASON_COMMAND_ID_CONFLICT } from '@game-judge/game-engine/platform/protocol/reasons';

import { callDurableObject } from '../http/callDurableObject';
import { createLogger } from '../observability/logger';
import {
  type DrawingUploadOptions,
  failMediaRequest,
  readBoundedBody,
  toHex,
} from './mediaDrawing';
import type { MediaRoomContext } from './mediaRoomAccess';
import type { DispatchRoomResult } from './types';

const log = createLogger('drawing.replay');

/** Concurrent PNG requests may see different staging states. Only repeat the exact winning receipt. */
export async function commitWithReplay<T extends DrawingReplayReference | null | undefined>(
  { room, stub }: MediaRoomContext<unknown>,
  replay: T,
  commit: (reference: T) => Promise<DispatchRoomResult>,
  findWinner: (state: unknown) => T | undefined,
) {
  const result = await commit(replay);
  if (
    result.kind !== 'decided' ||
    result.result.kind !== 'rejected' ||
    result.result.reason !== REASON_COMMAND_ID_CONFLICT
  )
    return result;
  const snapshot = await callDurableObject(() =>
    stub.getSnapshot({
      roomCode: room.roomCode,
      roomId: room.roomId,
      creationId: room.creationId,
    }),
  );
  if (!snapshot) return result;
  const winner = findWinner(snapshot.state);
  return winner === undefined ? result : commit(winner);
}

/** A missing winner is distinct from a committed PNG with no attachment. */
export function matchingReplay(
  media:
    | {
        objectKey: string;
        sha256: string;
        byteLength: number;
        replay?: DrawingReplayReference | null | undefined;
      }
    | null
    | undefined,
  key: string,
  upload: { sha256: string; bytes: Uint8Array },
) {
  if (
    !media ||
    media.objectKey !== key ||
    media.sha256 !== upload.sha256 ||
    media.byteLength !== upload.bytes.byteLength
  )
    return undefined;
  return media.replay ?? null;
}

/** Derive the private companion path only from a server-owned PNG key. */
export function replayKey(pngKey: string): string {
  if (!pngKey.endsWith('.png')) throw new Error('Invalid drawing storage key');
  return pngKey.replace(/\.png$/, '.strokes.json');
}

type Verify = (replay: DrawingReplay) => boolean;

async function validate(bytes: Uint8Array<ArrayBuffer>, status: 400 | 500, verify?: Verify) {
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes));
  } catch {
    return failMediaRequest(status, 'DRAWING_REPLAY_INVALID');
  }
  const parsed = DRAWING_REPLAY_SCHEMA.safeParse(value);
  if (!parsed.success || (verify && !verify(parsed.data)))
    return failMediaRequest(status, 'DRAWING_REPLAY_INVALID');
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const reference = {
    byteLength: bytes.byteLength,
    sha256: toHex(new Uint8Array(digest)),
    durationMs: getDrawingReplayDuration(parsed.data),
  };
  return { digest, reference, elementCount: parsed.data.elements.length };
}

function matches(left: DrawingReplayReference, right: DrawingReplayReference) {
  return (
    left.byteLength === right.byteLength &&
    left.sha256 === right.sha256 &&
    left.durationMs === right.durationMs
  );
}

/** Undefined means reserved; null means already filed without a replay. */
export async function stageReplay(
  bucket: R2Bucket,
  request: Request,
  pngKey: string,
  options: DrawingUploadOptions,
  filed: DrawingReplayReference | null | undefined,
  verify?: Verify,
) {
  if (request.headers.get('content-type')?.split(';')[0]?.trim() !== 'application/json')
    return failMediaRequest(415, 'DRAWING_REPLAY_CONTENT_TYPE_INVALID');
  const body = await readBoundedBody(request, { ...options, maxBytes: MAX_REPLAY_BYTES });
  if ('status' in body) return failMediaRequest(body.status, body.reason);
  const { reference, digest, elementCount } = await validate(body, 400, verify);
  if (filed !== undefined) {
    if (!filed || !matches(filed, reference))
      return failMediaRequest(409, 'DRAWING_REPLAY_CONFLICT');
    return;
  }
  const key = replayKey(pngKey);
  const stored = await bucket.put(key, body, {
    onlyIf: { etagDoesNotMatch: '*' },
    httpMetadata: { contentType: 'application/json' },
    customMetadata: { sha256: reference.sha256 },
    sha256: digest,
  });
  if (!stored) {
    const existing = await bucket.head(key);
    if (!existing) throw new Error('Conditional replay write failed without an existing object');
    if (existing.size !== body.byteLength || existing.customMetadata?.sha256 !== reference.sha256)
      return failMediaRequest(409, 'DRAWING_REPLAY_CONFLICT');
  }
  log.info('Drawing replay staged', {
    game: pngKey.split('/')[0],
    elementCount,
    bytes: body.byteLength,
    duplicate: !stored,
  });
}

async function readReplay(bucket: R2Bucket, key: string, verify?: Verify) {
  const object = await bucket.get(key);
  if (!object) return null;
  if (object.size > MAX_REPLAY_BYTES) return failMediaRequest(500, 'DRAWING_REPLAY_INVALID');
  const bytes = new Uint8Array(await object.arrayBuffer());
  const { reference } = await validate(bytes, 500, verify);
  if (object.size !== reference.byteLength || object.customMetadata?.sha256 !== reference.sha256) {
    log.error('Drawing replay integrity mismatch', { bytes: object.size });
    return failMediaRequest(500, 'DRAWING_REPLAY_INVALID');
  }
  return { bytes, reference };
}

/** Validate the actual immutable object again at the PNG commit boundary. */
export async function readStagedReplay(bucket: R2Bucket, pngKey: string, verify?: Verify) {
  const staged = await readReplay(bucket, replayKey(pngKey), verify);
  return staged?.reference ?? null;
}

/** Call only after applying the game's viewer, phase and entry checks. */
export async function replayResponse(
  bucket: R2Bucket,
  pngKey: string,
  filed: DrawingReplayReference,
) {
  const stored = await readReplay(bucket, replayKey(pngKey));
  if (!stored) return failMediaRequest(410, 'DRAWING_REPLAY_EXPIRED');
  if (!matches(stored.reference, filed)) return failMediaRequest(500, 'DRAWING_REPLAY_INVALID');
  return new Response(stored.bytes, {
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
