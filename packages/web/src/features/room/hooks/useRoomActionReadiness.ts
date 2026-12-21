import { useEffect, useRef } from 'react';

import { recordRoomEvent } from '@/platform/diagnostics/roomEvents';

import { resolveRoomKeyState } from '../model/roomKeyState';
import type { RoomShellModel } from '../model/RoomShellModel';

export type RoomActionReadiness = 'ready' | 'busy' | 'disabled' | 'pending' | 'narration' | null;

type ActionModel = Pick<RoomShellModel, 'roomCode' | 'gameType' | 'commands' | 'playerActions'>;

function awaitedKeyReadiness({ commands, playerActions }: ActionModel): RoomActionReadiness {
  const { actions, group } = playerActions;
  const choices = group?.isPending ? [...group.actions, ...actions] : actions;
  let blocked: RoomActionReadiness = null;
  for (const action of choices) {
    if (action.standing !== 'awaited') continue;
    const state = resolveRoomKeyState(commands, action.press);
    if (state.kind === 'ready') return 'ready';
    if (action.press.kind === 'submit') blocked = 'busy';
    else blocked ??= 'disabled';
  }
  return blocked;
}

/** A narrated step owns its controls, including direct seat picks absent from the zone. */
export function useRoomActionReadiness(
  model: ActionModel,
  roomId: string,
  revision: number,
  stepReadiness?: RoomActionReadiness,
): void {
  const { roomCode, gameType } = model;
  const readiness = stepReadiness === undefined ? awaitedKeyReadiness(model) : stepReadiness;
  const previous = useRef<string | null>(null);
  useEffect(() => {
    if (readiness === null) {
      previous.current = null;
      return;
    }
    const key = JSON.stringify([roomCode, roomId, gameType, revision, readiness]);
    if (previous.current === key) return;
    previous.current = key;
    recordRoomEvent(
      { roomCode, roomId, gameType },
      readiness === 'ready'
        ? { type: 'room.action.ready', revision }
        : { type: 'room.action.blocked', revision, reason: readiness },
    );
  }, [gameType, readiness, revision, roomCode, roomId]);
}
