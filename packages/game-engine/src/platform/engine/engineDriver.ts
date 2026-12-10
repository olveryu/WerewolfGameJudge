/**
 * Engine driver — the one command-by-command driver for an engine
 * outside a room: engine tests (through the vitest session in
 * `__tests__/engineSession.ts`) and the visual-gate room fixtures
 * (`e2e/visual/room-fixtures.ts`) both play their games through it.
 *
 * Every command runs through decide → evolve → normalize, with an
 * optional persistence round-trip (JSON serialize + the game's own
 * parser) per command. Command contexts are deterministic per driver:
 * command N carries commandId `command:N` and seed `seed:N+1`, and the
 * clock moves only when the caller moves it. The module is
 * test-runner agnostic (no vitest import), so Playwright can load it.
 */

import type { BaseGameState } from '../protocol/roomSnapshot';
import type {
  CommandContext,
  CreateGameContext,
  Decision,
  GameCommand,
  GameEffect,
  GameEngineDefinition,
  GameEvent,
} from './types';

export interface EngineDriverOptions<TState, TConfig> {
  /** The config handed to createInitialState. */
  readonly config: TConfig;
  /** Create-context overrides (roomCode / hostUserId / nowMs / commandId). */
  readonly create?: Partial<CreateGameContext>;
  /**
   * The game's own state parser. When given, every committed state
   * is JSON-round-tripped through it, so a caller can only ever hold
   * states the persistence layer would accept.
   */
  readonly parse?: (value: unknown) => TState;
  /**
   * Constant random seed for every command context. Suites whose
   * incumbent harness pinned one seed (storyrelay used 'round')
   * keep it, so seed-derived layouts stay identical.
   */
  readonly randomSeed?: string;
  /**
   * Throw when a committed decision carries a domain rejection (the
   * command committed, but the game refused its intent). Fixtures
   * that must reach an exact state turn it on; engine tests that
   * assert domain rejections leave it off.
   */
  readonly rejectDomainRejections?: boolean;
}

export interface EngineDriver<
  TState,
  TCommand extends GameCommand,
  TEvent extends GameEvent,
  TEffect extends GameEffect,
> {
  /** The current authoritative state. */
  readonly state: TState;
  /** Every effect committed so far, in order. */
  readonly effects: readonly TEffect[];
  /** The driver clock (commands stamp it; callers may move it). */
  now(): number;
  setNow(nowMs: number): void;
  advance(ms: number): void;
  /** A user command context (deterministic ids/seeds per driver). */
  context(userId?: string, controlledSeat?: number | null): CommandContext;
  /** A system command context (effect-driven completions). */
  systemContext(effectId: string): CommandContext;
  /** Decide + apply a command as a user; throws on reject. */
  send(command: TCommand, userId?: string, controlledSeat?: number | null): TState;
  /** Decide + apply a command with an explicit context; throws on reject. */
  sendAs(command: TCommand, context: CommandContext): TState;
  /** Raw decision as a user, without applying it. */
  decide(
    command: TCommand,
    userId?: string,
    controlledSeat?: number | null,
  ): Decision<TEvent, TEffect>;
  /** Raw decision with an explicit context, without applying it. */
  decideAs(command: TCommand, context: CommandContext): Decision<TEvent, TEffect>;
}

export function createEngineDriver<
  TGameType extends string,
  TState extends BaseGameState<TGameType>,
  TConfig,
  TCommand extends GameCommand,
  TEvent extends GameEvent,
  TEffect extends GameEffect,
>(
  engine: GameEngineDefinition<TGameType, TState, TConfig, TCommand, TEvent, TEffect>,
  options: EngineDriverOptions<TState, TConfig>,
): EngineDriver<TState, TCommand, TEvent, TEffect> {
  let nowMs = options.create?.nowMs ?? 1000;
  let commandNumber = 0;
  let state: TState = engine.createInitialState(options.config, {
    roomCode: '1234',
    hostUserId: 'host',
    commandId: 'create',
    ...options.create,
    nowMs,
  });
  const effects: TEffect[] = [];

  const nextExecution = () => {
    // Matches the incumbent avalon/drawguess harness pairing:
    // command N carries seed N+1.
    const commandId = `command:${commandNumber++}`;
    return { nowMs, commandId, randomSeed: options.randomSeed ?? `seed:${commandNumber}` };
  };

  const context = (userId = 'host', controlledSeat: number | null = null): CommandContext => ({
    actor: { kind: 'user', userId },
    controlledSeat,
    ...nextExecution(),
  });

  const systemContext = (effectId: string): CommandContext => ({
    actor: { kind: 'system', effectId },
    controlledSeat: null,
    ...nextExecution(),
  });

  const decideAs = (command: TCommand, ctx: CommandContext) => engine.decide(state, command, ctx);

  const sendAs = (command: TCommand, ctx: CommandContext) => {
    const decision = decideAs(command, ctx);
    const next = commitDecision(engine, state, decision, {
      commandType: command.type,
      parse: options.parse,
      rejectDomainRejections: options.rejectDomainRejections === true,
    });
    state = next;
    if (decision.kind === 'commit') effects.push(...decision.effects);
    return state;
  };

  return {
    get state() {
      return state;
    },
    effects,
    now: () => nowMs,
    setNow: (next: number) => {
      nowMs = next;
    },
    advance: (ms: number) => {
      nowMs += ms;
    },
    context,
    systemContext,
    send: (command, userId, controlledSeat) => sendAs(command, context(userId, controlledSeat)),
    sendAs,
    decide: (command, userId, controlledSeat) => decideAs(command, context(userId, controlledSeat)),
    decideAs,
  };
}

/**
 * Applies a decision to a state: throws on reject, otherwise
 * evolve-reduces the events, normalizes, and optionally
 * round-trips through the game's parser.
 */
export function applyDecision<
  TGameType extends string,
  TState extends BaseGameState<TGameType>,
  TConfig,
  TCommand extends GameCommand,
  TEvent extends GameEvent,
  TEffect extends GameEffect,
>(
  engine: GameEngineDefinition<TGameType, TState, TConfig, TCommand, TEvent, TEffect>,
  state: TState,
  decision: Decision<TEvent, TEffect>,
  parse?: (value: unknown) => TState,
): TState {
  return commitDecision(engine, state, decision, { parse, rejectDomainRejections: false });
}

/**
 * The stateless core of the driver: decide + apply in one call.
 * Suites written in the functional dispatch style (state threaded
 * explicitly) route their local dispatch helper through this.
 */
export function dispatchCommand<
  TGameType extends string,
  TState extends BaseGameState<TGameType>,
  TConfig,
  TCommand extends GameCommand,
  TEvent extends GameEvent,
  TEffect extends GameEffect,
>(
  engine: GameEngineDefinition<TGameType, TState, TConfig, TCommand, TEvent, TEffect>,
  state: TState,
  command: TCommand,
  context: CommandContext,
  parse?: (value: unknown) => TState,
): TState {
  return commitDecision(engine, state, engine.decide(state, command, context), {
    commandType: command.type,
    parse,
    rejectDomainRejections: false,
  });
}

interface CommitOptions<TState> {
  /** The command the decision answers, named in the error when there is one. */
  readonly commandType?: string;
  readonly parse: ((value: unknown) => TState) | undefined;
  readonly rejectDomainRejections: boolean;
}

function commitDecision<
  TGameType extends string,
  TState extends BaseGameState<TGameType>,
  TConfig,
  TCommand extends GameCommand,
  TEvent extends GameEvent,
  TEffect extends GameEffect,
>(
  engine: GameEngineDefinition<TGameType, TState, TConfig, TCommand, TEvent, TEffect>,
  state: TState,
  decision: Decision<TEvent, TEffect>,
  { commandType, parse, rejectDomainRejections }: CommitOptions<TState>,
): TState {
  const subject = commandType === undefined ? engine.gameType : `${engine.gameType} ${commandType}`;
  if (decision.kind === 'reject') {
    throw new Error(`[FAIL-FAST] ${subject} rejected: ${decision.reason}`);
  }
  if (rejectDomainRejections && decision.outcome.kind === 'domainRejected') {
    throw new Error(`[FAIL-FAST] ${subject} domain rejected: ${decision.outcome.reason}`);
  }
  const evolved = decision.events.reduce((current, event) => engine.evolve(current, event), state);
  const normalized = engine.normalize(evolved);
  return parse === undefined ? normalized : parse(JSON.parse(JSON.stringify(normalized)));
}
