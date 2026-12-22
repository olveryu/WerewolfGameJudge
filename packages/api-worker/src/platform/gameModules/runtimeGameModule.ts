/** Platform-owned port for resolving runtime-erased game modules. */

import type {
  CommandContext,
  CommittedCommandOutcome,
  CommonGameLifecycle,
  CreateGameContext,
  GameCommand,
  GameEffect,
} from '@game-judge/game-engine/platform/engine';
import type { RoomCommandResult } from '@game-judge/game-engine/platform/protocol/commandResult';
import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import type {
  BaseGameState,
  RoomSnapshot,
} from '@game-judge/game-engine/platform/protocol/roomSnapshot';

import type { Env } from '../../env';

export interface RuntimeCommittedDecision {
  readonly kind: 'commit';
  readonly commandType: string;
  readonly state: BaseGameState<GameType>;
  readonly hasStateEvents: boolean;
  readonly effects: readonly GameEffect[];
  readonly broadcast: 'state' | 'none';
  readonly outcome: CommittedCommandOutcome;
  readonly previousLifecycle: CommonGameLifecycle;
  readonly lifecycle: CommonGameLifecycle;
  readonly phaseChanged: boolean;
  readonly quietSuccess: boolean;
}

export type RuntimeDecision =
  RuntimeCommittedDecision | { readonly kind: 'reject'; readonly reason: string };

export type RuntimeCreateResult =
  | {
      readonly kind: 'created';
      readonly state: BaseGameState<GameType>;
      readonly configJson: string;
    }
  | { readonly kind: 'invalidConfig'; readonly reason: string };

export type RuntimeConfigResult =
  | {
      readonly kind: 'valid';
      readonly config: unknown;
      readonly configJson: string;
    }
  | { readonly kind: 'invalid'; readonly reason: string };

export interface WorkerEffectRoomIdentity {
  readonly roomId: string;
  readonly roomCode: string;
  readonly creationId: string;
}

export interface WorkerEffectBusinessContext {
  readonly originCommandId: string;
  readonly createdRevision: number;
}

export interface RuntimeWorkerEffectContext {
  readonly bindings: Env;
  readonly effectId: string;
  readonly state: BaseGameState<GameType>;
  readonly roomIdentity: WorkerEffectRoomIdentity;
  readonly createdRevision: number;
  readonly deliveryAttemptCount: number;
  dispatchInternal(
    commandId: string,
    command: unknown,
    isCurrent?: (state: BaseGameState<GameType>) => boolean,
  ): Promise<RoomCommandResult<BaseGameState<GameType>> | null>;
  publishUserEvent(userId: string, eventId: string, message: object): Promise<void>;
}

/** Runtime-erased game operations consumed by the generic room authority. */
export interface RuntimeWorkerGameModule {
  readonly gameType: GameType;
  parseCreateConfig(config: unknown): RuntimeConfigResult;
  createInitialState(config: unknown, context: CreateGameContext): RuntimeCreateResult;
  parseState(value: unknown): BaseGameState<GameType>;
  readonly snapshotDelivery:
    | { readonly kind: 'shared' }
    | {
        readonly kind: 'perViewer';
        /**
         * A repeated command answers with the room as it is now instead of the recorded snapshot,
         * for a game that takes private information back during a round: the recorded one would be
         * projected by the rights its viewer held then.
         */
        readonly replaysCurrentState?: boolean;
        prepare(state: BaseGameState<GameType>): (userId: string) => BaseGameState<GameType>;
      };
  parseCommandResult(value: unknown): RoomCommandResult<BaseGameState<GameType>>;
  decidePublic(state: unknown, command: unknown, context: CommandContext): RuntimeDecision;
  decideInternal(state: unknown, command: unknown, context: CommandContext): RuntimeDecision;
  getPublicUserStats(userId: string, bindings: Env): Promise<unknown>;
  getEffectBusinessKey(effect: unknown, context: WorkerEffectBusinessContext): string;
  /**
   * Optional delivery time (epoch ms) for one effect. Null (or an absent
   * hook) means the outbox delivers immediately; a future time parks the
   * effect until the room alarm reaches it.
   */
  getEffectDeliveryAt?(effect: unknown, context: WorkerEffectBusinessContext): number | null;
  getEffectFailureCommand(effect: unknown, state: unknown): GameCommand | null;
  canReplayFailedEffect(effect: unknown): boolean;
  handleEffect(effect: unknown, context: RuntimeWorkerEffectContext): Promise<void>;
}

export type WorkerGameModuleResolver = (gameType: GameType) => RuntimeWorkerGameModule;

export function projectSnapshotForUser(
  delivery: RuntimeWorkerGameModule['snapshotDelivery'],
  snapshot: RoomSnapshot<BaseGameState<GameType>>,
  userId: string,
) {
  return delivery.kind === 'shared'
    ? snapshot
    : { ...snapshot, state: delivery.prepare(snapshot.state)(userId) };
}
