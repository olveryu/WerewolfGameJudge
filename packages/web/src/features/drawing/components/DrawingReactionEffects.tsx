import './DrawingReactionEffects.css';

import { useEffect, useRef, useState } from 'react';

import { TESTIDS } from '@/testids';
import { handleError } from '@/utils/errorPipeline';
import { roomScreenLog } from '@/utils/logger';

import type { DrawingReaction } from '../model/drawingReactions';
import type { DrawingReactionMessage } from './drawingReactionArt';
import { createDrawingReactionPlayer, type DrawingReactionPlayer } from './drawingReactionPlayer';

const REACTION_MESSAGES: Readonly<Record<DrawingReaction, string>> = {
  flower: '送来一束鲜花',
  egg: '扔来一颗鸡蛋',
  tomato: '扔来一颗番茄',
};

/** Announces and animates only newly accepted reactions, never the existing snapshot history. */
export function DrawingReactionEffects({
  reactionsBySeat,
  seats,
}: {
  readonly reactionsBySeat: Readonly<Record<number, DrawingReaction>>;
  readonly seats: readonly { readonly seat: number; readonly displayName: string }[];
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const player = useRef<DrawingReactionPlayer | null>(null);
  const seenSeats = useRef(new Set(Object.keys(reactionsBySeat)));
  const [message, setMessage] = useState<DrawingReactionMessage | null>(null);

  useEffect(() => {
    const element = canvas.current;
    if (element === null) throw new Error('Drawing reaction canvas was not mounted');
    let current: DrawingReactionPlayer;
    try {
      current = createDrawingReactionPlayer(element, setMessage);
    } catch (error: unknown) {
      handleError(error, { label: '播放互动动画', logger: roomScreenLog });
      return;
    }
    player.current = current;
    return () => {
      current.dispose();
      player.current = null;
    };
  }, []);

  useEffect(() => {
    for (const [seatKey, kind] of Object.entries(reactionsBySeat)) {
      if (seenSeats.current.has(seatKey)) continue;
      seenSeats.current.add(seatKey);
      const seat = Number(seatKey);
      const sender = seats.find((candidate) => candidate.seat === seat);
      if (sender === undefined) {
        // A broken invariant: the room's error page reports it once (RoomPageError).
        throw new Error(`Drawing reaction seat ${seat} has no seat profile`);
      }
      player.current?.enqueue({
        kind,
        sender: sender.displayName,
      });
    }
  }, [reactionsBySeat, seats]);

  return (
    <>
      <canvas ref={canvas} className="drawing-reaction-effect-canvas" aria-hidden />
      <p
        className="drawing-reaction-announcement"
        data-testid={TESTIDS.drawingReactionAnnouncement}
        role="status"
        aria-atomic="true"
        hidden={message === null}
      >
        {message !== null && `${message.sender} ${REACTION_MESSAGES[message.kind]}`}
      </p>
    </>
  );
}
