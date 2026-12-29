import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  type DrawingReplay,
  getDrawingReplayDuration,
} from '@game-judge/game-engine/platform/drawing/replay';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';

import { Button } from '@/components/Button';
import { DrawingReplayCanvas } from '@/features/drawing/components/DrawingReplayCanvas';
import { DRAWING_CANVAS_BACKGROUND } from '@/features/drawing/model/drawing';
import { createDrawingRenderer } from '@/features/drawing/services/createDrawingRenderer';
import { drawingReplayTransport } from '@/features/drawing/services/drawingArchive';
import { useRevealProgress } from '@/features/room/hooks/useRevealProgress';
import { TESTIDS } from '@/testids';
import { roomScreenLog } from '@/utils/logger';

import type { ReviewImageBlock } from '../types';

const clock = { nowMs: () => performance.now() };
const { painter } = createDrawingRenderer({
  width: CANVAS_WIDTH,
  height: CANVAS_HEIGHT,
  maxBytes: 2 * 1024 * 1024,
  backgroundColor: DRAWING_CANVAS_BACKGROUND,
  emptyDrawingMessage: '画作为空',
});

/** Screen-only overlay; the decoded PNG stays mounted while loading, playing and retrying. */
export function ReviewDrawingPlayback({
  source,
  entryId,
  caption,
  children,
}: {
  source: NonNullable<ReviewImageBlock['replay']>;
  entryId: string;
  caption: string;
  children: ReactNode;
}) {
  const [state, setState] = useState<
    | 'idle'
    | 'loading'
    | 'failed'
    | {
        replay: DrawingReplay;
        revealStartedAt: number;
        revealDurationMs: number;
      }
  >('idle');
  const playback = typeof state === 'object' ? state : null;
  const progress = useRevealProgress(playback, clock, 'manual');
  const playing = playback !== null && progress < 1;
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (playing) frame.current?.scrollIntoView({ block: 'nearest' });
  }, [playing]);
  const fail = useCallback(
    (error: unknown) => {
      roomScreenLog.warn('Review replay unavailable', {
        game: source.game,
        entryId,
        reason: error instanceof Error ? error.name : 'unknown',
      });
      setState('failed');
    },
    [source.game, entryId],
  );

  useEffect(() => {
    if (state !== 'loading') return;
    const controller = new AbortController();
    void drawingReplayTransport
      .read(source.game, source.roomCode, entryId, controller.signal)
      .then((replay) => {
        if (!controller.signal.aborted)
          setState({
            replay,
            revealStartedAt: clock.nowMs(),
            revealDurationMs: getDrawingReplayDuration(replay),
          });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) fail(error);
      });
    return () => controller.abort();
  }, [entryId, fail, source.game, source.roomCode, state]);
  return (
    <>
      <div className="review-playback" ref={frame}>
        {children}
        {playing && (
          <DrawingReplayCanvas
            elements={playback.replay.elements}
            painter={painter}
            progress={progress}
            label={`${caption}，正在回放`}
            onUnavailable={fail}
          />
        )}
      </div>
      <Button
        data-testid={TESTIDS.roomReviewPlayback}
        size="sm"
        variant="ghost"
        onClick={() => setState(playing || state === 'loading' ? 'idle' : 'loading')}
      >
        {state === 'loading'
          ? '取消加载'
          : playing
            ? '停止播放'
            : state === 'failed'
              ? '重试播放'
              : '播放画作'}
      </Button>
      {state === 'failed' && (
        <p className="review-image-message" role="status">
          回放不可用，显示成品
        </p>
      )}
    </>
  );
}
