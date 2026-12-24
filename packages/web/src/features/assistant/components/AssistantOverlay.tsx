/**
 * The shared assistant over every page for one game's room: the bubble shows for every viewer
 * in a ready room of a game that declares `GameAssistant`. The module binding subscribes
 * to the room session and hands the snapshot in, so this layer never reads room UI.
 */

import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';

import type { GameAssistant } from '@/features/assistant/model/GameAssistant';
import type { LinkSnapshot, RoomLink } from '@/platform/realtime/types';

import { AssistantWindow } from './AssistantWindow';

interface AssistantOverlayProps<TState extends BaseGameState<string>, TContext> {
  readonly gameType: GameType;
  readonly session: RoomLink<TState, object>;
  /** The session's current snapshot, subscribed by the caller. */
  readonly room: LinkSnapshot<TState>;
  readonly assistant: GameAssistant<TState, TContext>;
}

export function AssistantOverlay<TState extends BaseGameState<string>, TContext>({
  gameType,
  session,
  room,
  assistant,
}: AssistantOverlayProps<TState, TContext>) {
  if (room.phase !== 'ready') return null;
  const { userId } = room.identity;
  const isSeated = assistant.isSeated(room.room.state, userId);
  const { roomId } = room.identity.room;

  return (
    <AssistantWindow
      key={`${gameType}:${userId}:${roomId}:${isSeated}`}
      gameType={gameType}
      isSeated={isSeated}
      session={session}
      assistant={assistant}
      userId={userId}
      roomId={roomId}
      triggerPulse={isSeated && assistant.shouldPulse(room.room.state)}
    />
  );
}
