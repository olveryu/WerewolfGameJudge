/**
 * Sheriff-election room orchestrator.
 *
 * Combines the pure authoritative-state projection with command callbacks and
 * one local submission mutex. It never predicts or mutates election state.
 */

import type {
  GameState,
  WerewolfPublicCommand,
} from '@game-judge/game-engine/games/werewolf/public';
import { useCallback, useMemo, useState } from 'react';

import type { WerewolfSubmit } from '@/games/werewolf/model/WerewolfRoomSession';

import {
  createSheriffElectionViewModel,
  type SheriffElectionViewModel,
} from './sheriffElectionViewModel';

export type SheriffElectionPendingAction =
  | { readonly kind: 'register' }
  | { readonly kind: 'cancelRegistration' }
  | { readonly kind: 'withdraw' }
  | { readonly kind: 'vote'; readonly targetSeat: number | null }
  | { readonly kind: 'advance' }
  | { readonly kind: 'endBySelfDestruct' };

export interface SheriffElectionPanelModel {
  readonly view: SheriffElectionViewModel;
  /** Remaining seconds of the armed settle countdown, or null when unarmed. */
  readonly remainingSeconds: number | null;
  readonly pendingAction: SheriffElectionPendingAction | null;
  readonly register: () => Promise<void>;
  readonly cancelRegistration: () => Promise<void>;
  readonly withdraw: () => Promise<void>;
  readonly vote: (targetSeat: number | null) => Promise<void>;
  readonly advance: () => Promise<void>;
  readonly endBySelfDestruct: () => Promise<void>;
}

interface UseSheriffElectionInput {
  readonly gameState: GameState;
  readonly effectiveSeat: number | null;
  readonly isHost: boolean;
  /** Remaining seconds from the room's stage deadline, or null when unarmed. */
  readonly remainingSeconds: number | null;
  /**
   * The room's single-flight submit, bound to the effective seat by the
   * caller; failures are presented by the submission itself.
   */
  readonly submit: WerewolfSubmit;
}

export function useSheriffElection(
  input: UseSheriffElectionInput,
): SheriffElectionPanelModel | null {
  const { effectiveSeat, gameState, isHost, remainingSeconds, submit } = input;
  const [pendingAction, setPendingAction] = useState<SheriffElectionPendingAction | null>(null);
  const view = useMemo(
    () =>
      createSheriffElectionViewModel({
        gameState,
        effectiveSeat,
        isHost,
      }),
    [effectiveSeat, gameState, isHost],
  );

  const executeCommand = useCallback(
    async (
      action: SheriffElectionPendingAction,
      label: string,
      command: WerewolfPublicCommand,
    ): Promise<void> => {
      setPendingAction(action);
      try {
        const actionKey =
          action.kind === 'vote'
            ? null
            : action.kind === 'cancelRegistration'
              ? 'sheriff-cancel-registration'
              : action.kind === 'endBySelfDestruct'
                ? 'sheriff-self-destruct'
                : `sheriff-${action.kind}`;
        await submit(label, command, { actionKey });
      } finally {
        setPendingAction(null);
      }
    },
    [submit],
  );

  const register = useCallback(
    () => executeCommand({ kind: 'register' }, '报名上警', { type: 'werewolf.sheriff.register' }),
    [executeCommand],
  );
  const cancelRegistration = useCallback(
    () =>
      executeCommand({ kind: 'cancelRegistration' }, '撤回报名', {
        type: 'werewolf.sheriff.cancelRegistration',
      }),
    [executeCommand],
  );
  const withdraw = useCallback(
    () => executeCommand({ kind: 'withdraw' }, '退水', { type: 'werewolf.sheriff.withdraw' }),
    [executeCommand],
  );
  const vote = useCallback(
    (targetSeat: number | null) =>
      executeCommand({ kind: 'vote', targetSeat }, '竞选投票', {
        type: 'werewolf.sheriff.vote',
        targetSeat,
      }),
    [executeCommand],
  );
  const advance = useCallback(
    () => executeCommand({ kind: 'advance' }, '推进竞选', { type: 'werewolf.sheriff.advance' }),
    [executeCommand],
  );
  const endBySelfDestruct = useCallback(
    () =>
      executeCommand({ kind: 'endBySelfDestruct' }, '自爆结束竞选', {
        type: 'werewolf.sheriff.endBySelfDestruct',
      }),
    [executeCommand],
  );
  return useMemo(
    () =>
      view === null
        ? null
        : {
            view,
            remainingSeconds,
            pendingAction,
            register,
            cancelRegistration,
            withdraw,
            vote,
            advance,
            endBySelfDestruct,
          },
    [
      advance,
      cancelRegistration,
      endBySelfDestruct,
      pendingAction,
      register,
      remainingSeconds,
      view,
      vote,
      withdraw,
    ],
  );
}
