import { reactionGifts } from '@/components/reactionGifts';
import { decodedImage, prepareImages } from '@/platform/assets/preload';
import { handleError } from '@/utils/errorPipeline';
import { roomScreenLog } from '@/utils/logger';

import {
  type DrawingReactionAnimation,
  type DrawingReactionMessage,
  paintDrawingReaction,
  REACTION_DURATION_MS,
} from './drawingReactionArt';

export interface DrawingReactionPlayer {
  readonly enqueue: (message: DrawingReactionMessage) => void;
  readonly dispose: () => void;
}

const STILL_DURATION_MS = 2400;

function createAnimation(
  message: DrawingReactionMessage,
  image: HTMLImageElement,
  now: number,
): DrawingReactionAnimation {
  return {
    ...message,
    image,
    startedAt: now,
    particles: Array.from({ length: 22 }, (_, index) => {
      const angle = (index / 22) * Math.PI * 2 + (index % 3) * 0.06;
      const speed = 47 + ((index * 37) % 44);
      return {
        index,
        velocityX: Math.cos(angle) * speed,
        velocityY: Math.sin(angle) * speed * 0.65,
        radius: 2 + ((index * 7) % 4),
        spin: 0.5 + ((index * 13) % 8),
      };
    }),
  };
}

/** Queues simultaneous reactions and releases every animation resource when the stage unmounts. */
export function createDrawingReactionPlayer(
  canvas: HTMLCanvasElement,
  onChange: (message: DrawingReactionMessage | null) => void,
): DrawingReactionPlayer {
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('Canvas 2D is unavailable for drawing reaction effects');
  const motion = matchMedia('(prefers-reduced-motion: no-preference)');
  const queue: DrawingReactionMessage[] = [];
  let preparing: ReturnType<typeof prepareImages> | null = null;
  let active: DrawingReactionAnimation | null = null;
  let frame: number | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  const schedule = (): void => {
    if (!disposed && frame === null) frame = requestAnimationFrame(render);
  };
  // Decode only the next accepted gift. Independent decodes must not reorder the queue.
  const advance = async (): Promise<void> => {
    if (disposed || active !== null || preparing !== null || timer !== null) return;
    const next = queue.shift();
    if (next === undefined) return;
    const url = reactionGifts[next.kind];
    preparing = prepareImages([url], 'drawing reaction', 'current');
    try {
      await preparing.ready();
      if (disposed) return;
      const image = decodedImage(url);
      if (image === undefined) throw new Error('[FAIL-FAST] Prepared reaction image is missing');
      active = createAnimation(next, image, performance.now());
      schedule();
    } catch (error: unknown) {
      if (disposed) return;
      handleError(error, { label: '加载互动插画', logger: roomScreenLog });
      // Keep the same announcement window even when the painting could not be decoded.
      timer = setTimeout(() => {
        timer = null;
        onChange(null);
        void advance();
      }, STILL_DURATION_MS);
    } finally {
      if (!disposed) preparing.release();
      preparing = null;
    }
    onChange(next);
  };
  const render = (now: number): void => {
    frame = null;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    context.clearRect(0, 0, width, height);
    if (active === null) return;
    const elapsed = Math.max(0, now - active.startedAt);
    const duration = motion.matches ? REACTION_DURATION_MS : STILL_DURATION_MS;
    if (elapsed >= duration) {
      active = null;
      if (timer !== null) clearTimeout(timer);
      timer = null;
      onChange(null);
      void advance();
      return;
    }
    paintDrawingReaction(context, active, elapsed, width, height, !motion.matches);
    if (!motion.matches) {
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(schedule, duration - elapsed);
    } else {
      schedule();
    }
  };
  const resize = (): void => {
    const ratio = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(canvas.clientWidth * ratio);
    canvas.height = Math.round(canvas.clientHeight * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (active !== null) schedule();
  };
  const changeMotion = (): void => {
    if (active === null) return;
    if (timer !== null) clearTimeout(timer);
    timer = null;
    schedule();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  motion.addEventListener('change', changeMotion);
  resize();

  return {
    enqueue(message) {
      queue.push(message);
      void advance();
    },
    dispose() {
      disposed = true;
      preparing?.release();
      if (frame !== null) cancelAnimationFrame(frame);
      if (timer !== null) clearTimeout(timer);
      observer.disconnect();
      motion.removeEventListener('change', changeMotion);
      queue.length = 0;
      context.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
    },
  };
}
