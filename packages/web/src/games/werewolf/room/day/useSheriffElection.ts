/**
 * Sheriff-election room orchestrator.
 *
 * Combines the pure authoritative-state projection with command callbacks. Every election command
 * goes through the room's single-flight submission under its own `actionKey`; what is in flight is
 * read from the room's key group where each key is drawn, never tracked here.
 */

import type {
  GameState,
  WerewolfPublicCommand,
} from '@game-judge/game-engine/games/werewolf/public';
import { useCallback, useMemo } from 'react';

import type { SubmitKey } from '@/components/keyPress';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import type { RoomSettleCountdown } from '@/features/room/model/RoomPlayerActions';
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
  /**
   * The vote round's armed settle countdown once every ballot is in, drawn beside the ballot keys
   * (the action zone's 「修改投票」 and the vote dialog); null while ballots are missing or unarmed.
   */
  readonly settleCountdown: RoomSettleCountdown | null;
  /** Each election command submits under the `actionKey` its key hands it. */
  readonly register: (actionKey: string) => Promise<void>;
  readonly cancelRegistration: (actionKey: string) => Promise<void>;
  readonly withdraw: (actionKey: string) => Promise<void>;
  readonly vote: (targetSeat: number | null, actionKey: string) => Promise<void>;
  /**
   * The ballot key for `targetSeat` (null = abstain): a room submit key, busy while its own vote
   * runs and held while any other room command runs (read from the room's group).
   */
  readonly voteKey: (targetSeat: number | null) => SubmitKey;
  readonly advance: (actionKey: string) => Promise<void>;
  readonly endBySelfDestruct: (actionKey: string) => Promise<void>;
}

interface UseSheriffElectionInput {
  readonly gameState: GameState;
  readonly effectiveSeat: number | null;
  readonly isHost: boolean;
  /** The room's armed stage deadline (the sheriff vote's settle countdown), or null when unarmed. */
  readonly deadlineAt: number | null;
  /**
   * The room's single-flight submit, bound to the effective seat by the
   * caller; failures are presented by the submission itself.
   */
  readonly submit: WerewolfSubmit;
}

export function useSheriffElection(
  input: UseSheriffElectionInput,
): SheriffElectionPanelModel | null {
  const { deadlineAt, effectiveSeat, gameState, isHost, submit } = input;
  const view = useMemo(
    () =>
      createSheriffElectionViewModel({
        gameState,
        effectiveSeat,
        isHost,
      }),
    [effectiveSeat, gameState, isHost],
  );

  // Every election command submits under the `actionKey` its key hands it (commandSubmitKey /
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
    (targetSeat: number | null): SubmitKey =>
      commandSubmitKey(
        sheriffActionKey({ kind: 'vote', targetSeat }),
        targetSeat === null ? '弃票' : '竞选投票',
        (actionKey) => vote(targetSeat, actionKey),
      ),
    [vote],
  );
  const voteProgress = view?.voteProgress ?? null;
  const isBallotComplete =
    voteProgress !== null && voteProgress.submittedCount >= voteProgress.eligibleCount;
  const settleCountdown = useMemo<RoomSettleCountdown | null>(
    () =>
      isBallotComplete && deadlineAt !== null
        ? { deadlineAt, kind: '投票', outcome: '揭晓' }
        : null,
    [deadlineAt, isBallotComplete],
  );
  return useMemo(
    () =>
      view === null
        ? null
        : {
            view,
            settleCountdown,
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
      register,
      settleCountdown,
      view,
      vote,
      voteKey,
      withdraw,
    ],
  );
}
