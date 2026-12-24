import { useEffect, useLayoutEffect, useRef } from 'react';

import { recordRoomEvent } from '@/platform/diagnostics/roomEvents';

import { resolveRoomKeyState } from '../model/roomKeyState';
import type { RoomInteractionTask, RoomShellModel } from '../model/RoomShellModel';

export type RoomActionReadiness =
  'ready' | 'busy' | 'disabled' | 'pending' | 'narration' | 'reading' | 'resume' | 'offline' | null;

type ActionModel = Pick<RoomShellModel, 'roomCode' | 'gameType' | 'commands' | 'playerActions'> &
  Partial<Pick<RoomShellModel, 'phase' | 'step' | 'viewer' | 'controlledSeat' | 'connection'>>;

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

export interface StageTaskContext {
  readonly shellModel: RoomShellModel;
  readonly roomId: string;
  readonly revision: number;
  readonly bindTask: (id: string | undefined) => void;
}

/** A stage owns its input surface. Only a pending hand-in, not editing or a guess, is a task. */
export function useStageTask(
  { shellModel, roomId, revision, bindTask }: StageTaskContext,
  decisionId: string,
  readiness: 'ready' | 'disabled' | null,
) {
  const { connection, commands } = shellModel;
  const status =
    readiness === null
      ? null
      : connection.pendingDurableCount > 0
        ? 'pending'
        : commands.holds('any')
          ? 'busy'
          : readiness;
  useRoomActionReadiness(shellModel, roomId, revision, status, decisionId, bindTask);
}

/** A narrated step owns its controls, including direct seat picks absent from the zone. */
export function useRoomActionReadiness(
  model: ActionModel,
  roomId: string,
  revision: number,
  stepReadiness?: RoomActionReadiness,
  decisionId?: string,
  bindTask?: (id: string | undefined) => void,
): RoomInteractionTask {
  const { roomCode, gameType } = model;
  const scope = JSON.stringify([
    roomCode,
    roomId,
    gameType,
    model.viewer?.userId,
    model.viewer?.seat,
    model.viewer?.isHost,
    model.controlledSeat?.seat,
    model.phase,
    model.step,
    decisionId,
  ]);
  const offered = stepReadiness === undefined ? awaitedKeyReadiness(model) : stepReadiness;
  const readiness =
    offered === 'ready' && model.connection && model.connection.status.kind !== 'live'
      ? 'offline'
      : offered;
  const active = readiness !== null;
  const task = useRef<{ scope: string; id: string } | null>(null);
  useLayoutEffect(() => {
    if (task.current?.scope !== scope) task.current = { scope, id: crypto.randomUUID() };
    bindTask?.(active ? task.current.id : undefined);
    return () => bindTask?.(undefined);
  }, [active, bindTask, scope]);
  const previous = useRef<string | null>(null);
  useEffect(() => {
    if (readiness === null) {
      previous.current = null;
      return;
    }
    const key = JSON.stringify([scope, readiness]);
    if (previous.current === key) return;
    previous.current = key;
    const taskId = task.current?.id;
    if (readiness === 'reading' || readiness === 'resume') {
      recordRoomEvent(
        { roomCode, roomId, gameType },
        {
          type: 'room.interaction.checkpoint',
          taskId,
          revision,
          stage: readiness,
        },
      );
    }
    recordRoomEvent(
      { roomCode, roomId, gameType },
      readiness === 'ready'
        ? { type: 'room.action.ready', revision, taskId }
        : {
            type: 'room.action.blocked',
            taskId,
            revision,
            reason:
              readiness === 'reading'
                ? 'disabled'
                : readiness === 'resume'
                  ? 'narration'
                  : readiness,
          },
    );
  }, [gameType, readiness, revision, roomCode, roomId, scope]);
  return {
    scope,
    ready: readiness === 'ready',
    report: (stage) => {
      if (task.current?.scope !== scope) return;
      recordRoomEvent(
        { roomCode, roomId, gameType },
        {
          type: 'room.interaction.checkpoint',
          taskId: task.current.id,
          revision,
          stage,
        },
      );
    },
  };
}
