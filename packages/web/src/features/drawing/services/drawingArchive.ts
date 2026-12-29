import {
  DRAWING_REPLAY_SCHEMA,
  MAX_REPLAY_BYTES,
} from '@game-judge/game-engine/platform/drawing/replay';
import { z } from 'zod';

import { ApiError } from '@/platform/http/ApiError';
import { apiClient } from '@/platform/http/client';
import { showNoticeToast } from '@/utils/alertPresets';
import { roomScreenLog } from '@/utils/logger';

import type { DrawingElement } from '../model/drawing';

type Game = 'pictionary' | 'drawbluff' | 'drawguess';
const successSchema = z.strictObject({ success: z.literal(true) });

/** Read a single authorized attachment. Manual playback keeps no cross-session cache. */
function readDrawingReplay(game: Game, roomCode: string, entryId: string, signal: AbortSignal) {
  return apiClient.json({
    method: 'GET',
    path: `/api/games/${game}/rooms/${encodeURIComponent(roomCode)}/media/${encodeURIComponent(entryId)}/replay`,
    auth: 'required',
    idempotent: true,
    signal,
    timeoutMs: 3000,
    decode: (value) => DRAWING_REPLAY_SCHEMA.parse(value),
  });
}

/** The isolated Playground replaces these ports, never the application's HTTP client. */
export const drawingReplayTransport = {
  read: readDrawingReplay,
  async stage(path: string, body: Blob, signal: AbortSignal, timeoutMs: number) {
    await apiClient.json({
      method: 'PUT',
      path,
      auth: 'required',
      idempotent: true,
      timeoutMs,
      signal,
      body,
      headers: { 'Content-Type': 'application/json' },
      decode: (value) => successSchema.parse(value),
    });
  },
};

/** Bind the same immutable draft to the renderer and to a bounded, optional PUT. */
export async function prepareDrawingArchive({
  game,
  roomCode,
  submissionId,
  controlledSeat,
  elements,
  render,
  deadlineAt,
  active,
  signal,
}: {
  game: Game;
  roomCode: string;
  submissionId: string;
  controlledSeat: number | null;
  elements: readonly DrawingElement[];
  render: (elements: readonly DrawingElement[]) => Promise<Blob>;
  deadlineAt: number | null;
  active: () => boolean;
  signal?: AbortSignal;
}) {
  const start = performance.now();
  const png = await render(elements);
  if (!active() || signal?.aborted) return null;
  const context = { game, submissionId, elementCount: elements.length, pngBytes: png.size };
  // Reserve at least the last three seconds for committing the PNG, including retries.
  const remaining = () =>
    deadlineAt === null ? 2000 : Math.min(2000, deadlineAt - Date.now() - 3000);
  if (remaining() <= 0) {
    roomScreenLog.warn('Drawing replay skipped near deadline', context);
    return png;
  }
  const parsed = DRAWING_REPLAY_SCHEMA.safeParse({ version: 1, elements });
  const body = parsed.success
    ? new Blob([JSON.stringify(parsed.data)], { type: 'application/json' })
    : null;
  const budget = remaining();
  if (!body || body.size > MAX_REPLAY_BYTES || budget <= 0) {
    roomScreenLog.warn('Drawing replay unavailable', {
      ...context,
      reason: !body ? 'format' : budget <= 0 ? 'deadline' : 'size',
    });
    return png;
  }
  const query = controlledSeat === null ? '' : `?controlledSeat=${controlledSeat}`;
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal?.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(cancel, budget);
  try {
    await drawingReplayTransport.stage(
      `/api/games/${game}/rooms/${encodeURIComponent(roomCode)}/submissions/${encodeURIComponent(submissionId)}/replay${query}`,
      body,
      controller.signal,
      budget,
    );
    roomScreenLog.info('Drawing replay staged', {
      ...context,
      bytes: body.size,
      elapsedMs: performance.now() - start,
    });
  } catch (error: unknown) {
    if (signal?.aborted) return null;
    if (
      !(error instanceof ApiError) ||
      (error.kind === 'aborted' && !controller.signal.aborted) ||
      (error.isHttp() && [400, 401, 403, 404, 409, 410].includes(error.status))
    )
      throw error;
    roomScreenLog.warn('Drawing replay upload failed; submitting PNG', {
      ...context,
      reason: error.kind,
      status: error.status,
    });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
  return active() && !signal?.aborted ? png : null;
}

/** Notify only after the committed receipt confirms the absence of a replay. */
export function notifyStaticDrawing() {
  showNoticeToast('已提交静态画作', '无法回放');
}
