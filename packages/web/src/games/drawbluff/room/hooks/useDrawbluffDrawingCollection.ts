/**
 * Uploads the drawings this device holds once the settle countdown closes drawing (the
 * `collecting` stage). Drawbluff drawing works like the relays' answering: the canvas stays on the
 * device through 「完成编辑 / 继续编辑」, and only after every artist is done and the shared 5 s
 * countdown expires does each device hand in its drawings — its own seat, and for the host the bot
 * seats it drew for. Each upload is one room submission (reserve → render → upload); a failure
 * stops the run and offers a retry, which re-reserves only the seats still missing.
 *
 * A drawing this device no longer holds (the page reloaded after 「完成编辑」) is never handed in
 * blank: the worker refuses blank pictures, and another tab may still hold the real one. Its seat
 * is reported in `lostSeats`, whose owner draws again and hands that in with `submitDrawing`.
 */

import type { DrawbluffView } from '@game-judge/game-engine/games/drawbluff/public';
import { useEffect, useEffectEvent, useRef, useState } from 'react';

import type { DrawingElement } from '@/features/drawing/model/drawing';
import type { SeatDrawing } from '@/features/drawing/model/useSeatDrawingDraft';
import type { DrawingMediaTransport } from '@/features/drawing/services/createDrawingMediaTransport';
import { showDismissAlert } from '@/utils/alertPresets';
import { roomScreenLog } from '@/utils/logger';

import { drawbluffRenderer } from '../../services/drawbluffMedia';
import type { DrawbluffRoomScreenState } from './useDrawbluffRoomState';

type DrawbluffCollectionStatus = 'idle' | 'uploading' | 'failed';

export interface DrawbluffDrawingCollection {
  readonly status: DrawbluffCollectionStatus;
  /** Seats still to hand in whose drawing this device does not hold, once its run has ended. */
  readonly lostSeats: readonly number[];
  readonly retry: () => void;
  /** Hands in the drawing made again for a lost seat. */
  readonly submitDrawing: (
    seat: number,
    elements: readonly DrawingElement[],
    actionKey: string,
  ) => Promise<boolean>;
}

/** Tells the player and answers false when a drawing would show nothing (white, erased, empty). */
export function requireDrawbluffInk(elements: readonly DrawingElement[]): boolean {
  if (drawbluffRenderer.hasVisibleInk(elements)) return true;
  showDismissAlert('画布还是空白', '请先画出内容再提交。');
  return false;
}

/** The action key the collection's submissions hold the room under. */
const COLLECT_ACTION_KEY = 'drawbluff-collect';

/** The seats whose drawing this device still has to hand in, from the latest projection. */
function pendingSeats(state: DrawbluffView): readonly number[] {
  const match = state.match;
  if (match?.stage !== 'collecting') return [];
  return match.privatePictures
    .filter((picture) => picture.entryId === null)
    .map((picture) => picture.artistSeat);
}

export function useDrawbluffDrawingCollection({
  screen,
  media,
  inputs,
}: {
  readonly screen: DrawbluffRoomScreenState;
  readonly media: DrawingMediaTransport<DrawbluffView>;
  readonly inputs: ReadonlyMap<number | null, SeatDrawing>;
}): DrawbluffDrawingCollection {
  const match = screen.state.match;
  const collectionKey =
    match?.stage === 'collecting' ? `${screen.state.gameSequence}:${match.round}` : null;
  const [attempt, setAttempt] = useState(0);
  const [record, setRecord] = useState<{
    readonly key: string;
    readonly status: DrawbluffCollectionStatus;
    readonly lostSeats: readonly number[];
  } | null>(null);
  // One run per collection and attempt: a remount or re-render never starts a second upload.
  const started = useRef<string | null>(null);

  const uploadSeat = async (
    seat: number,
    elements: readonly DrawingElement[],
    actionKey: string,
  ): Promise<boolean> => {
    const controlledSeat = seat === screen.mySeat ? null : seat;
    return screen.submitSequence('交画', { actionKey }, async (step) => {
      const snapshot = screen.session.getSnapshot();
      if (snapshot.phase !== 'ready')
        throw new Error(`[FAIL-FAST] drawbluff(collecting): seat ${seat} room is unavailable`);
      const reserved = await step(
        '预留画作',
        {
          type: 'drawbluff.drawing.reserve',
          gameSequence: snapshot.room.state.gameSequence,
          round: snapshot.room.state.match?.round ?? 0,
        },
        { controlledSeat },
      );
      if (!reserved) return false;
      const after = screen.session.getSnapshot();
      if (after.phase !== 'ready')
        throw new Error(
          `[FAIL-FAST] drawbluff(collecting): seat ${seat} room became unavailable after reservation`,
        );
      const reservation = after.room.state.match?.privatePictures.find(
        (item) => item.artistSeat === seat,
      )?.reservation;
      if (reservation == null)
        throw new Error(
          `[FAIL-FAST] drawbluff(collecting): seat ${seat} reservation missing from room snapshot`,
        );
      const png = await drawbluffRenderer.renderDrawing(elements);
      roomScreenLog.info('Drawbluff drawing exported', {
        seat,
        round: snapshot.room.state.match?.round,
        elementCount: elements.length,
        pngBytes: png.size,
      });
      const result = await media.uploadDrawing(
        screen.roomCode,
        reservation.submissionId,
        png,
        controlledSeat,
      );
      if (result.kind !== 'committed' || result.outcome.kind !== 'success')
        throw new Error(
          `[FAIL-FAST] drawbluff(collecting): seat ${seat} upload rejected: ${result.kind === 'rejected' ? result.reason : result.outcome.reason}`,
        );
      return true;
    });
  };

  const run = useEffectEvent(async (key: string) => {
    setRecord({ key, status: 'uploading', lostSeats: [] });
    const snapshot = screen.session.getSnapshot();
    const seats = snapshot.phase === 'ready' ? pendingSeats(snapshot.room.state) : [];
    const lostSeats: number[] = [];
    for (const seat of seats) {
      const elements = inputs.get(seat)?.snapshot().elements ?? [];
      if (!drawbluffRenderer.hasVisibleInk(elements)) {
        lostSeats.push(seat);
        continue;
      }
      if (!(await uploadSeat(seat, elements, COLLECT_ACTION_KEY))) {
        setRecord({ key, status: 'failed', lostSeats: [] });
        return;
      }
    }
    setRecord({ key, status: 'idle', lostSeats });
  });

  useEffect(() => {
    if (collectionKey === null) return;
    const runKey = `${collectionKey}:${attempt}`;
    if (started.current === runKey) return;
    started.current = runKey;
    void run(collectionKey);
  }, [collectionKey, attempt]);

  const current = record !== null && record.key === collectionKey ? record : null;
  const stillPending = pendingSeats(screen.state);
  return {
    status: current?.status ?? 'idle',
    lostSeats: (current?.lostSeats ?? []).filter((seat) => stillPending.includes(seat)),
    retry: () => setAttempt((value) => value + 1),
    submitDrawing: async (seat, elements, actionKey) =>
      requireDrawbluffInk(elements) && uploadSeat(seat, elements, actionKey),
  };
}
