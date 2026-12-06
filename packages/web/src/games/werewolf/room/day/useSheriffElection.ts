/**
 * Sheriff-election room orchestrator.
 *
 * Combines the pure authoritative-state projection with command callbacks. Every election command
 * goes through the room's single-flight submission under its own `actionKey`; what is in flight is
 * read back from that submission (`flight`), never tracked here a second time.
 */

import type {
  GameState,
  WerewolfPublicCommand,
} from '@game-judge/game-engine/games/werewolf/public';
import { useCallback, useMemo } from 'react';

import type { KeyPress } from '@/components/keyPress';
import { commandKeyPress } from '@/features/room/model/commandKeyPress';
import type { RoomCommandFlight } from '@/features/room/model/hostManagementActions';
import type { WerewolfSubmit } from '@/games/werewolf/model/WerewolfRoomSession';

import {
  createSheriffElectionViewModel,
  type SheriffElectionViewModel,
} from './sheriffElectionViewModel';

/** One election command, as far as its key is concerned (the ballot names its target). */
export type SheriffElectionCommand =
  | { readonly kind: 'register' }
  | { readonly kind: 'cancelRegistration' }
  | { readonly kind: 'withdraw' }
  | { readonly kind: 'vote'; readonly targetSeat: number | null }
  | { readonly kind: 'advance' }
  | { readonly kind: 'endBySelfDestruct' };

/** The `actionKey` each election command submits with; its key reads the room flight by it. */
export function sheriffActionKey(command: SheriffElectionCommand): string {
  switch (command.kind) {
    case 'vote':
      return `sheriff-vote:${command.targetSeat ?? 'abstain'}`;
    case 'cancelRegistration':
      return 'sheriff-cancel-registration';
    case 'endBySelfDestruct':
      return 'sheriff-self-destruct';
    case 'register':
    case 'withdraw':
    case 'advance':
      return `sheriff-${command.kind}`;
  }
}

export interface SheriffElectionPanelModel {
  readonly view: SheriffElectionViewModel;
  /** Remaining seconds of the armed settle countdown, or null when unarmed. */
  readonly remainingSeconds: number | null;
  /** The room's command in flight; every election key reads it (busy / blocked / idle). */
  readonly flight: RoomCommandFlight;
  /** Each election command submits under the `actionKey` its key hands it. */
  readonly register: (actionKey: string) => Promise<void>;
  readonly cancelRegistration: (actionKey: string) => Promise<void>;
  readonly withdraw: (actionKey: string) => Promise<void>;
  readonly vote: (targetSeat: number | null, actionKey: string) => Promise<void>;
  /**
   * The ballot key for `targetSeat` (null = abstain), bound to the room's flight: busy while its
   * own vote runs, held while any other room command runs.
   */
  readonly voteKey: (targetSeat: number | null) => KeyPress;
  readonly advance: (actionKey: string) => Promise<void>;
  readonly endBySelfDestruct: (actionKey: string) => Promise<void>;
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
  /** The room's command in flight (`useReadyRoomSession`'s `isSubmitting` / `pendingActionKey`). */
  readonly flight: RoomCommandFlight;
}

export function useSheriffElection(
  input: UseSheriffElectionInput,
): SheriffElectionPanelModel | null {
  const { effectiveSeat, gameState, isHost, remainingSeconds, submit } = input;
  const { isSubmitting, pendingActionKey } = input.flight;
  // Keyed on the two values, not the caller's object, so the model is stable between renders.
  const flight = useMemo(
    () => ({ isSubmitting, pendingActionKey }),
    [isSubmitting, pendingActionKey],
  );
  const view = useMemo(
    () =>
      createSheriffElectionViewModel({
        gameState,
        effectiveSeat,
        isHost,
      }),
    [effectiveSeat, gameState, isHost],
  );

  // Every election command submits under the `actionKey` its key hands it (commandKeyPress /
  // the room action's key): one source, computed once at the key by `sheriffActionKey`.
  const executeCommand = useCallback(
    async (actionKey: string, label: string, command: WerewolfPublicCommand): Promise<void> => {
      await submit(label, command, { actionKey });
    },
    [submit],
  );

  const register = useCallback(
    (actionKey: string) =>
      executeCommand(actionKey, '报名上警', { type: 'werewolf.sheriff.register' }),
    [executeCommand],
  );
  const cancelRegistration = useCallback(
    (actionKey: string) =>
      executeCommand(actionKey, '撤回报名', { type: 'werewolf.sheriff.cancelRegistration' }),
    [executeCommand],
  );
  const withdraw = useCallback(
    (actionKey: string) => executeCommand(actionKey, '退水', { type: 'werewolf.sheriff.withdraw' }),
    [executeCommand],
  );
  const vote = useCallback(
    (targetSeat: number | null, actionKey: string) =>
      executeCommand(actionKey, '竞选投票', { type: 'werewolf.sheriff.vote', targetSeat }),
    [executeCommand],
  );
  const advance = useCallback(
    (actionKey: string) =>
      executeCommand(actionKey, '推进竞选', { type: 'werewolf.sheriff.advance' }),
    [executeCommand],
  );
  const endBySelfDestruct = useCallback(
    (actionKey: string) =>
      executeCommand(actionKey, '自爆结束竞选', { type: 'werewolf.sheriff.endBySelfDestruct' }),
    [executeCommand],
  );
  const voteKey = useCallback(
    (targetSeat: number | null): KeyPress =>
      commandKeyPress(flight, sheriffActionKey({ kind: 'vote', targetSeat }), (actionKey) =>
        vote(targetSeat, actionKey),
      ),
    [flight, vote],
  );
  return useMemo(
    () =>
      view === null
        ? null
        : {
            view,
            remainingSeconds,
            flight,
            register,
            cancelRegistration,
            withdraw,
            vote,
            voteKey,
            advance,
            endBySelfDestruct,
          },
    [
      advance,
      cancelRegistration,
      endBySelfDestruct,
      flight,
      register,
      remainingSeconds,
      view,
      vote,
      voteKey,
      withdraw,
    ],
  );
}
