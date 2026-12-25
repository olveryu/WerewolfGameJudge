/** Typed composition boundary between pure game engines and the Worker runtime. */

import type {
  CommandContext,
  CommandOf,
  CommittedCommandOutcome,
  CommonGameLifecycle,
  CreateGameContext,
  GameCommand,
  GameEffect,
  GameEngineDefinition,
  GameEvent,
} from '@game-judge/game-engine/platform/engine';
import { canonicalJson } from '@game-judge/game-engine/platform/protocol/canonicalJson';
import {
  parseRoomCommandResult,
  type RoomCommandResult,
} from '@game-judge/game-engine/platform/protocol/commandResult';
import { GAME_TYPES, type GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import type {
  BaseGameState,
  GameStateCodec,
} from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import type { Hono } from 'hono';
import { z, type ZodType } from 'zod';

import type { AppEnv, Env } from '../../env';
import type {
  RetiredEffectContext,
  RuntimeWorkerGameModule,
  WorkerEffectBusinessContext,
  WorkerEffectRoomIdentity,
} from './runtimeGameModule';

export interface WorkerGameHttpRoute<TGameType extends string> {
  readonly path: `/api/games/${TGameType}/${string}`;
  readonly router: Hono<AppEnv>;
}

export type WorkerEffectDelivery<TState extends BaseGameState<string>, TInternalCommand> =
  WorkerEffectContext<TState, TInternalCommand> | RetiredEffectContext;

export interface WorkerEffectContext<TState extends BaseGameState<string>, TInternalCommand> {
  readonly bindings: Env;
  readonly effectId: string;
  readonly state: TState;
  readonly roomIdentity: WorkerEffectRoomIdentity;
  readonly createdRevision: number;
  readonly deliveryAttemptCount: number;
  /** Null only when the pin no longer matches at dispatch, before creating a receipt. */
  dispatchInternal(
    commandId: string,
    command: TInternalCommand,
    isCurrent?: (state: TState) => boolean,
  ): Promise<RoomCommandResult<TState> | null>;
  publishUserEvent(userId: string, eventId: string, message: object): Promise<void>;
}

export interface WorkerModuleCommittedDecision<
  TState extends BaseGameState<string>,
  TEffect extends GameEffect,
> {
  readonly kind: 'commit';
  readonly commandType: string;
  readonly state: TState;
  readonly hasStateEvents: boolean;
  readonly delta?: object;
  readonly effects: readonly TEffect[];
  readonly broadcast: 'state' | 'none';
  readonly outcome: CommittedCommandOutcome;
  readonly previousLifecycle: CommonGameLifecycle;
  readonly lifecycle: CommonGameLifecycle;
  readonly phaseChanged: boolean;
  readonly quietSuccess: boolean;
}

export type WorkerModuleDecision<TState extends BaseGameState<string>, TEffect extends GameEffect> =
  | WorkerModuleCommittedDecision<TState, TEffect>
  | { readonly kind: 'reject'; readonly reason: string };

export type WorkerModuleCreateResult<TState extends BaseGameState<string>> =
  | {
      readonly kind: 'created';
      readonly state: TState;
      readonly configJson: string;
    }
  | { readonly kind: 'invalidConfig'; readonly reason: string };

export type WorkerModuleConfigResult<TConfig> =
  | {
      readonly kind: 'valid';
      readonly config: TConfig;
      readonly configJson: string;
    }
  | { readonly kind: 'invalid'; readonly reason: string };

export interface WorkerModuleRuntimeEffectContext<TState extends BaseGameState<string>> {
  readonly bindings: Env;
  readonly effectId: string;
  readonly state: TState;
  readonly roomIdentity: WorkerEffectRoomIdentity;
  readonly createdRevision: number;
  readonly deliveryAttemptCount: number;
  dispatchInternal(
    commandId: string,
    command: unknown,
    isCurrent?: (state: TState) => boolean,
  ): Promise<RoomCommandResult<TState> | null>;
  publishUserEvent(userId: string, eventId: string, message: object): Promise<void>;
}

export interface WorkerModuleRuntime<
  TState extends BaseGameState<string>,
  TConfig,
  TEffect extends GameEffect,
  TPublicUserStats,
> {
  parseCreateConfig(config: unknown): WorkerModuleConfigResult<TConfig>;
  createInitialState(config: unknown, context: CreateGameContext): WorkerModuleCreateResult<TState>;
  parseState(value: unknown): TState;
  parseCommandResult(value: unknown): RoomCommandResult<TState>;
  decidePublic(
    state: unknown,
    command: unknown,
    context: CommandContext,
  ): WorkerModuleDecision<TState, TEffect>;
  decideInternal(
    state: unknown,
    command: unknown,
    context: CommandContext,
  ): WorkerModuleDecision<TState, TEffect>;
  getPublicUserStats(userId: string, bindings: Env): Promise<TPublicUserStats>;
  getEffectBusinessKey(effect: unknown, context: WorkerEffectBusinessContext): string;
  getEffectDeliveryAt?(effect: unknown, context: WorkerEffectBusinessContext): number | null;
  getEffectFailureCommand(effect: unknown, state: unknown): GameCommand | null;
  canReplayFailedEffect(effect: unknown): boolean;
  expiresWithRoom(effect: unknown, creationId: string): boolean;
  handleEffect(
    effect: unknown,
    context: WorkerModuleRuntimeEffectContext<TState> | RetiredEffectContext,
  ): Promise<void>;
}

export interface WorkerGameModuleDefinition<
  TGameType extends string,
  TState extends BaseGameState<TGameType>,
  TConfig,
  TEvent extends GameEvent,
  TEffect extends GameEffect,
  TPublicCommand extends GameCommand,
  TInternalCommand extends GameCommand,
  TEngine extends GameEngineDefinition<
    TGameType,
    TState,
    TConfig,
    TPublicCommand | TInternalCommand,
    TEvent,
    TEffect
  >,
  TPublicUserStats,
> {
  readonly gameType: TGameType;
  readonly engine: TEngine;
  readonly stateCodec: GameStateCodec<TState>;
  /** Optional wire representation of a committed transition, never a storage representation. */
  createDelta?(previous: TState, next: TState, events: readonly TEvent[]): object | undefined;
  /** Compare only progress markers. Never send phase names or step identifiers to logs. */
  hasPhaseChanged?(previous: TState, next: TState): boolean;
  readonly quietSuccessCommands?: readonly NoInfer<TPublicCommand['type']>[];
  readonly replaysCurrentState?: boolean;
  readonly createConfigSchema: ZodType<TConfig>;
  readonly publicCommandSchema: ZodType<TPublicCommand>;
  readonly internalCommandSchema: ZodType<TInternalCommand>;
  readonly effectSchema: ZodType<TEffect>;
  /** A superseded room-only timer whose old payload no longer matches the current codec. */
  readonly retiredTimerType?: TEffect['type'];
  /** Only effects with no external fact to deliver may expire with their room. */
  readonly isRoomOnlyEffect?: (effect: TEffect, creationId: string) => boolean;
  readonly httpRoutes: readonly WorkerGameHttpRoute<TGameType>[];
  parsePublicUserStats(value: unknown): TPublicUserStats;
  getPublicUserStats(userId: string, bindings: Env): Promise<TPublicUserStats>;
  getEffectBusinessKey(effect: TEffect, context: WorkerEffectBusinessContext): string;
  /**
   * Optional outbox delivery time (epoch ms) for one effect. Return null
   * for immediate delivery; a future time parks the effect until the
   * room alarm reaches it (the platform's one timed-wake mechanism).
   */
  getEffectDeliveryAt?(effect: TEffect, context: WorkerEffectBusinessContext): number | null;
  getEffectFailureCommand(effect: TEffect, state: TState): TInternalCommand | null;
  canReplayFailedEffect(effect: TEffect): boolean;
  handleEffect(
    effect: TEffect,
    context: WorkerEffectDelivery<TState, TInternalCommand>,
  ): Promise<void>;
}

/** Public stats shape a game gets when it authors no public statistics of its own. */
export interface PublicStatsStub<TGameType extends string> {
  readonly gameType: TGameType;
}

type WorkerGameModuleDefaultedField =
  | 'parsePublicUserStats'
  | 'getPublicUserStats'
  | 'getEffectBusinessKey'
  | 'getEffectFailureCommand'
  | 'canReplayFailedEffect';

/**
 * Authoring input for {@link defineWorkerGameModule}: the full definition
 * minus the five fields the factory defaults (see the factory remarks).
 */
export type WorkerGameModuleDefinitionInput<
  TGameType extends string,
  TState extends BaseGameState<TGameType>,
  TConfig,
  TEvent extends GameEvent,
  TEffect extends GameEffect,
  TPublicCommand extends GameCommand,
  TInternalCommand extends GameCommand,
  TEngine extends GameEngineDefinition<
    TGameType,
    TState,
    TConfig,
    TPublicCommand | TInternalCommand,
    TEvent,
    TEffect
  >,
  TPublicUserStats,
> = Omit<
  WorkerGameModuleDefinition<
    TGameType,
    TState,
    TConfig,
    TEvent,
    TEffect,
    TPublicCommand,
    TInternalCommand,
    TEngine,
    TPublicUserStats
  >,
  WorkerGameModuleDefaultedField
> & {
  readonly parsePublicUserStats?: (value: unknown) => TPublicUserStats;
  readonly getPublicUserStats?: (userId: string, bindings: Env) => Promise<TPublicUserStats>;
  readonly getEffectBusinessKey?: (effect: TEffect, context: WorkerEffectBusinessContext) => string;
  readonly getEffectFailureCommand?: (effect: TEffect, state: TState) => TInternalCommand | null;
  readonly canReplayFailedEffect?: (effect: TEffect) => boolean;
};

export type WorkerGameModule<
  TGameType extends string,
  TState extends BaseGameState<TGameType>,
  TConfig,
  TEvent extends GameEvent,
  TEffect extends GameEffect,
  TPublicCommand extends GameCommand,
  TInternalCommand extends GameCommand,
  TEngine extends GameEngineDefinition<
    TGameType,
    TState,
    TConfig,
    TPublicCommand | TInternalCommand,
    TEvent,
    TEffect
  >,
  TPublicUserStats,
> = Omit<
  WorkerGameModuleDefinition<
    TGameType,
    TState,
    TConfig,
    TEvent,
    TEffect,
    TPublicCommand,
    TInternalCommand,
    TEngine,
    TPublicUserStats
  >,
  | 'getPublicUserStats'
  | 'getEffectBusinessKey'
  | 'getEffectDeliveryAt'
  | 'getEffectFailureCommand'
  | 'canReplayFailedEffect'
  | 'handleEffect'
> &
  WorkerModuleRuntime<TState, TConfig, TEffect, TPublicUserStats>;

type ExactCommandPartition<TCommand, TPublicCommand, TInternalCommand> =
  Exclude<TCommand, TPublicCommand | TInternalCommand> extends never
    ? Extract<TPublicCommand, TInternalCommand> extends never
      ? unknown
      : never
    : never;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function createPublicStatsStubSchema<TGameType extends string>(gameType: TGameType) {
  return z.strictObject({ gameType: z.literal(gameType) });
}

/**
 * Default effect business key: the round an effect belongs to. An effect
 * without a string `payload.roundId` cannot use the default.
 *
 * @throws Error when the effect carries no `payload.roundId`.
 */
function defaultEffectBusinessKey<TEffect extends GameEffect>(
  gameType: string,
  effect: TEffect,
): string {
  const payload: unknown = isRecord(effect) ? effect.payload : undefined;
  if (isRecord(payload) && typeof payload.roundId === 'string') return payload.roundId;
  throw new Error(
    `[FAIL-FAST] Game module ${gameType} effect ${effect.type} has no payload.roundId ` +
      'for the default effect business key',
  );
}

/**
 * Build callable runtime operations while preserving the authored game identity.
 *
 * @remarks The factory owns three shared defaults, moved verbatim from the
 * per-game declarations that used to copy them: the `{ gameType }` public
 * stats stub pair, the `payload.roundId` effect business key, and the
 * no-failure-command / always-replayable effect failure pair. A game only
 * declares the groups it genuinely deviates from. Authoring a custom
 * `parsePublicUserStats` without `getPublicUserStats` is supported: the
 * default getter returns the identity stub for the authored parse to
 * validate. Authoring `getPublicUserStats` without a parse is rejected —
 * the stub parse could not validate authored stats.
 */
export function defineWorkerGameModule<
  const TGameType extends string,
  TState extends BaseGameState<TGameType>,
  TConfig,
  TEvent extends GameEvent,
  TEffect extends GameEffect,
  const TPublicCommand extends GameCommand,
  const TInternalCommand extends GameCommand,
  const TEngine extends GameEngineDefinition<
    TGameType,
    TState,
    TConfig,
    TPublicCommand | TInternalCommand,
    TEvent,
    TEffect
  >,
  const TPublicUserStats extends PublicStatsStub<TGameType>,
>(
  definition: Omit<
    WorkerGameModuleDefinitionInput<
      TGameType,
      TState,
      TConfig,
      TEvent,
      TEffect,
      TPublicCommand,
      TInternalCommand,
      TEngine,
      TPublicUserStats
    >,
    'parsePublicUserStats'
  > & {
    readonly parsePublicUserStats: (value: unknown) => TPublicUserStats;
  } & ExactCommandPartition<CommandOf<TEngine>, TPublicCommand, TInternalCommand>,
): WorkerGameModule<
  TGameType,
  TState,
  TConfig,
  TEvent,
  TEffect,
  TPublicCommand,
  TInternalCommand,
  TEngine,
  TPublicUserStats
>;
export function defineWorkerGameModule<
  const TGameType extends string,
  TState extends BaseGameState<TGameType>,
  TConfig,
  TEvent extends GameEvent,
  TEffect extends GameEffect,
  const TPublicCommand extends GameCommand,
  const TInternalCommand extends GameCommand,
  const TEngine extends GameEngineDefinition<
    TGameType,
    TState,
    TConfig,
    TPublicCommand | TInternalCommand,
    TEvent,
    TEffect
  >,
>(
  definition: Omit<
    WorkerGameModuleDefinitionInput<
      TGameType,
      TState,
      TConfig,
      TEvent,
      TEffect,
      TPublicCommand,
      TInternalCommand,
      TEngine,
      PublicStatsStub<TGameType>
    >,
    'parsePublicUserStats' | 'getPublicUserStats'
  > &
    ExactCommandPartition<CommandOf<TEngine>, TPublicCommand, TInternalCommand>,
): WorkerGameModule<
  TGameType,
  TState,
  TConfig,
  TEvent,
  TEffect,
  TPublicCommand,
  TInternalCommand,
  TEngine,
  PublicStatsStub<TGameType>
>;
export function defineWorkerGameModule<
  const TGameType extends string,
  TState extends BaseGameState<TGameType>,
  TConfig,
  TEvent extends GameEvent,
  TEffect extends GameEffect,
  const TPublicCommand extends GameCommand,
  const TInternalCommand extends GameCommand,
  const TEngine extends GameEngineDefinition<
    TGameType,
    TState,
    TConfig,
    TPublicCommand | TInternalCommand,
    TEvent,
    TEffect
  >,
  const TPublicUserStats extends PublicStatsStub<TGameType> = PublicStatsStub<TGameType>,
>(
  definition: WorkerGameModuleDefinitionInput<
    TGameType,
    TState,
    TConfig,
    TEvent,
    TEffect,
    TPublicCommand,
    TInternalCommand,
    TEngine,
    TPublicUserStats
  > &
    ExactCommandPartition<CommandOf<TEngine>, TPublicCommand, TInternalCommand>,
): WorkerGameModule<
  TGameType,
  TState,
  TConfig,
  TEvent,
  TEffect,
  TPublicCommand,
  TInternalCommand,
  TEngine,
  PublicStatsStub<TGameType>
> {
  const getEffectBusinessKey =
    definition.getEffectBusinessKey ??
    ((effect: TEffect) => defaultEffectBusinessKey(definition.gameType, effect));
  const getEffectFailureCommand = definition.getEffectFailureCommand ?? (() => null);
  const canReplayFailedEffect = definition.canReplayFailedEffect ?? (() => true);

  if (definition.parsePublicUserStats !== undefined) {
    const parsePublicUserStats = definition.parsePublicUserStats;
    return buildWorkerGameModule({
      ...definition,
      parsePublicUserStats,
      getPublicUserStats:
        definition.getPublicUserStats ??
        (() => Promise.resolve(parsePublicUserStats({ gameType: definition.gameType }))),
      getEffectBusinessKey,
      getEffectFailureCommand,
      canReplayFailedEffect,
    });
  }
  return buildWorkerGameModule({
    ...definition,
    parsePublicUserStats: (value: unknown) =>
      createPublicStatsStubSchema(definition.gameType).parse(value),
    getPublicUserStats: () => Promise.resolve({ gameType: definition.gameType }),
    getEffectBusinessKey,
    getEffectFailureCommand,
    canReplayFailedEffect,
  });
}

/** Assemble the runtime module from a fully resolved definition. */
function buildWorkerGameModule<
  const TGameType extends string,
  TState extends BaseGameState<TGameType>,
  TConfig,
  TEvent extends GameEvent,
  TEffect extends GameEffect,
  const TPublicCommand extends GameCommand,
  const TInternalCommand extends GameCommand,
  const TEngine extends GameEngineDefinition<
    TGameType,
    TState,
    TConfig,
    TPublicCommand | TInternalCommand,
    TEvent,
    TEffect
  >,
  const TPublicUserStats,
>(
  definition: WorkerGameModuleDefinition<
    TGameType,
    TState,
    TConfig,
    TEvent,
    TEffect,
    TPublicCommand,
    TInternalCommand,
    TEngine,
    TPublicUserStats
  >,
): WorkerGameModule<
  TGameType,
  TState,
  TConfig,
  TEvent,
  TEffect,
  TPublicCommand,
  TInternalCommand,
  TEngine,
  TPublicUserStats
> {
  const engine: GameEngineDefinition<
    TGameType,
    TState,
    TConfig,
    TPublicCommand | TInternalCommand,
    TEvent,
    TEffect
  > = definition.engine;

  const routePrefix = `/api/games/${definition.gameType}/`;
  for (const route of definition.httpRoutes) {
    if (!route.path.startsWith(routePrefix) || route.path.length === routePrefix.length) {
      throw new Error(
        `Game module ${definition.gameType} registered HTTP route outside ${routePrefix}`,
      );
    }
  }

  const assertStateIdentity = (state: TState): void => {
    if (state.gameType !== definition.gameType) {
      throw new Error(
        `Game module ${definition.gameType} produced state for ${String(state.gameType)}`,
      );
    }
  };

  const parseState = (value: unknown): TState => {
    const state = engine.normalize(definition.stateCodec.parse(value));
    assertStateIdentity(state);
    return state;
  };

  const parseCreateConfig = (
    rawConfig: unknown,
  ):
    | { readonly kind: 'valid'; readonly config: TConfig; readonly configJson: string }
    | { readonly kind: 'invalid'; readonly reason: string } => {
    const parsedConfig = definition.createConfigSchema.safeParse(rawConfig);
    if (!parsedConfig.success) return { kind: 'invalid', reason: 'VALIDATION_ERROR' };
    return {
      kind: 'valid',
      config: parsedConfig.data,
      configJson: canonicalJson(parsedConfig.data),
    };
  };

  const executeDecision = (
    state: TState,
    command: TPublicCommand | TInternalCommand,
    context: CommandContext,
  ): WorkerModuleDecision<TState, TEffect> => {
    const decision = engine.decide(state, command, context);
    if (decision.kind === 'reject') return decision;

    let nextState = state;
    for (const event of decision.events) {
      nextState = engine.evolve(nextState, event);
    }
    nextState = engine.normalize(nextState);
    assertStateIdentity(nextState);

    const hasStateEvents = decision.events.length > 0;
    if (hasStateEvents !== (decision.broadcast === 'state')) {
      throw new Error(
        `Game module ${definition.gameType} must broadcast exactly when state events commit`,
      );
    }

    const previousLifecycle = engine.getLifecycle(state);
    const lifecycle = engine.getLifecycle(nextState);
    const phaseChanged =
      previousLifecycle !== lifecycle ||
      (definition.hasPhaseChanged?.(state, nextState) ??
        ('phaseRevision' in state && 'phaseRevision' in nextState
          ? state.phaseRevision !== nextState.phaseRevision
          : 'phase' in state && 'phase' in nextState && state.phase !== nextState.phase));
    return {
      kind: 'commit',
      commandType: command.type,
      state: nextState,
      hasStateEvents,
      delta: hasStateEvents
        ? definition.createDelta?.(state, nextState, decision.events)
        : undefined,
      effects: decision.effects,
      broadcast: decision.broadcast,
      outcome: decision.outcome,
      previousLifecycle,
      lifecycle,
      phaseChanged,
      quietSuccess:
        !phaseChanged &&
        decision.outcome.kind === 'success' &&
        definition.quietSuccessCommands?.some((type) => type === command.type) === true,
    };
  };

  return {
    ...definition,
    parseCreateConfig,
    createInitialState: (rawConfig, context) => {
      const parsedConfig = parseCreateConfig(rawConfig);
      if (parsedConfig.kind === 'invalid') {
        return { kind: 'invalidConfig', reason: parsedConfig.reason };
      }
      const state = engine.normalize(engine.createInitialState(parsedConfig.config, context));
      assertStateIdentity(state);
      return {
        kind: 'created',
        state,
        configJson: parsedConfig.configJson,
      };
    },
    parseState,
    parseCommandResult: (value) => parseRoomCommandResult(value, definition.stateCodec),
    decidePublic: (rawState, rawCommand, context) => {
      const state = parseState(rawState);
      const parsedCommand = definition.publicCommandSchema.safeParse(rawCommand);
      if (!parsedCommand.success) {
        return { kind: 'reject', reason: 'VALIDATION_ERROR' };
      }
      return executeDecision(state, parsedCommand.data, context);
    },
    decideInternal: (rawState, rawCommand, context) =>
      executeDecision(
        parseState(rawState),
        definition.internalCommandSchema.parse(rawCommand),
        context,
      ),
    getPublicUserStats: async (userId, bindings) =>
      definition.parsePublicUserStats(await definition.getPublicUserStats(userId, bindings)),
    getEffectBusinessKey: (rawEffect, context) => {
      const businessKey = definition.getEffectBusinessKey(
        definition.effectSchema.parse(rawEffect),
        context,
      );
      if (businessKey.length === 0) {
        throw new Error(`Game module ${definition.gameType} produced an empty effect business key`);
      }
      return businessKey;
    },
    getEffectDeliveryAt:
      definition.getEffectDeliveryAt === undefined
        ? undefined
        : (rawEffect, context) =>
            definition.getEffectDeliveryAt!(definition.effectSchema.parse(rawEffect), context),
    getEffectFailureCommand: (rawEffect, rawState) => {
      const command = definition.getEffectFailureCommand(
        definition.effectSchema.parse(rawEffect),
        parseState(rawState),
      );
      return command === null ? null : definition.internalCommandSchema.parse(command);
    },
    canReplayFailedEffect: (rawEffect) =>
      definition.canReplayFailedEffect(definition.effectSchema.parse(rawEffect)),
    expiresWithRoom: (rawEffect, creationId) => {
      if (
        definition.retiredTimerType !== undefined &&
        isRecord(rawEffect) &&
        rawEffect.type === definition.retiredTimerType
      )
        return true;
      if (!definition.isRoomOnlyEffect) return false;
      const parsed = definition.effectSchema.safeParse(rawEffect);
      return parsed.success && definition.isRoomOnlyEffect(parsed.data, creationId);
    },
    handleEffect: async (rawEffect, context) => {
      const effect = definition.effectSchema.parse(rawEffect);
      if (!('dispatchInternal' in context)) return definition.handleEffect(effect, context);
      return definition.handleEffect(effect, {
        bindings: context.bindings,
        effectId: context.effectId,
        state: parseState(context.state),
        roomIdentity: context.roomIdentity,
        createdRevision: context.createdRevision,
        deliveryAttemptCount: context.deliveryAttemptCount,
        dispatchInternal: (commandId, command, isCurrent) =>
          context.dispatchInternal(commandId, command, isCurrent),
        publishUserEvent: (userId, eventId, message) =>
          context.publishUserEvent(userId, eventId, message),
      });
    },
  };
}

/** Erase one authored module only after its ID and engine match the production catalog. */
export function registerWorkerGameModule<
  const TGameType extends GameType,
  TState extends BaseGameState<TGameType>,
  TConfig,
  TEvent extends GameEvent,
  TEffect extends GameEffect,
  const TPublicCommand extends GameCommand,
  const TInternalCommand extends GameCommand,
  const TEngine extends GameEngineDefinition<
    TGameType,
    TState,
    TConfig,
    TPublicCommand | TInternalCommand,
    TEvent,
    TEffect
  >,
  const TPublicUserStats,
>(
  module: WorkerGameModule<
    TGameType,
    TState,
    TConfig,
    TEvent,
    TEffect,
    TPublicCommand,
    TInternalCommand,
    TEngine,
    TPublicUserStats
  >,
) {
  const runtimeModule: RuntimeWorkerGameModule = {
    gameType: module.gameType,
    parseCreateConfig: (config) => module.parseCreateConfig(config),
    createInitialState: (config, context) => module.createInitialState(config, context),
    parseState: (value) => module.parseState(value),
    parseCommandResult: (value) => module.parseCommandResult(value),
    replaysCurrentState: module.replaysCurrentState,
    supportsDelta: !!module.createDelta,
    decidePublic: (state, command, context) => module.decidePublic(state, command, context),
    decideInternal: (state, command, context) => module.decideInternal(state, command, context),
    getPublicUserStats: (userId, bindings) => module.getPublicUserStats(userId, bindings),
    getEffectBusinessKey: (effect, context) => module.getEffectBusinessKey(effect, context),
    getEffectDeliveryAt:
      module.getEffectDeliveryAt === undefined
        ? undefined
        : (effect, context) => module.getEffectDeliveryAt!(effect, context),
    getEffectFailureCommand: (effect, state) => module.getEffectFailureCommand(effect, state),
    canReplayFailedEffect: (effect) => module.canReplayFailedEffect(effect),
    expiresWithRoom: (effect, creationId) => module.expiresWithRoom(effect, creationId),
    handleEffect: (effect, context) =>
      context.state === null
        ? module.handleEffect(effect, context)
        : module.handleEffect(effect, {
            bindings: context.bindings,
            effectId: context.effectId,
            state: module.parseState(context.state),
            roomIdentity: context.roomIdentity,
            createdRevision: context.createdRevision,
            deliveryAttemptCount: context.deliveryAttemptCount,
            dispatchInternal: async (commandId, command, isCurrent) => {
              const result = await context.dispatchInternal(
                commandId,
                command,
                isCurrent && ((state) => isCurrent(module.parseState(state))),
              );
              return result === null ? null : module.parseCommandResult(result);
            },
            publishUserEvent: (userId, eventId, message) =>
              context.publishUserEvent(userId, eventId, message),
          }),
  };

  return {
    ...module,
    ...runtimeModule,
    gameType: module.gameType,
    engine: module.engine,
  };
}

export type WorkerGameCatalogShape = {
  readonly [TGameType in GameType]: RuntimeWorkerGameModule & {
    readonly gameType: TGameType;
    readonly engine: object;
  };
};

type EngineCatalogShape = {
  readonly [TGameType in GameType]: {
    readonly gameType: TGameType;
  };
};

type ValidatedWorkerGameCatalog<
  TEngineCatalog extends EngineCatalogShape,
  TCatalog extends WorkerGameCatalogShape,
> = {
  readonly [TGameType in GameType]: TCatalog[TGameType] extends RuntimeWorkerGameModule & {
    readonly gameType: TGameType;
    readonly engine: TEngineCatalog[TGameType];
  }
    ? TCatalog[TGameType]
    : never;
} & {
  readonly [TExtraKey in Exclude<keyof TCatalog, GameType>]: never;
};

/** Bind canonical Worker modules to the one production engine catalog. */
export function defineWorkerGameCatalog<
  const TEngineCatalog extends EngineCatalogShape,
  const TCatalog extends WorkerGameCatalogShape,
>(
  engineCatalog: TEngineCatalog,
  catalog: TCatalog & ValidatedWorkerGameCatalog<TEngineCatalog, TCatalog>,
): TCatalog {
  for (const gameType of GAME_TYPES) {
    if (catalog[gameType].engine !== engineCatalog[gameType]) {
      throw new Error(`[FAIL-FAST] Worker module ${gameType} does not use its production engine`);
    }
  }
  return catalog;
}
