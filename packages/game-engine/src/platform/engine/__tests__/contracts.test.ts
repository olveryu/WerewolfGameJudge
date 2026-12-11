import { avalonEngine } from '../../../games/avalon/engine';
import { decryptoEngine } from '../../../games/decrypto/engine';
import { drawbluffEngine } from '../../../games/drawbluff/engine';
import { drawGuessEngine } from '../../../games/drawguess/engine';
import { fibEngine } from '../../../games/fibking/engine';
import { pictionaryEngine } from '../../../games/pictionary/engine';
import { secrethitlerEngine } from '../../../games/secrethitler/engine';
import { spotmatchEngine } from '../../../games/spotmatch/engine';
import { storyRelayEngine } from '../../../games/storyrelay/engine';
import { toolboxEngine } from '../../../games/toolbox/engine';
import { undercoverEngine } from '../../../games/undercover/engine';
import { werewolfEngine } from '../../../games/werewolf/engine';
import { WEREWOLF_GAME_TYPE } from '../../protocol/gameTypes';
import type { BaseGameState } from '../../protocol/roomSnapshot';
import { defineGameEngineCatalog } from '../catalog';
import { commit, commitDomainRejection, reject } from '../decision';
import type {
  CommandOf,
  ConfigOf,
  EffectOf,
  EventOf,
  GameEngineDefinition,
  StateOf,
} from '../types';

interface CounterState extends BaseGameState<typeof WEREWOLF_GAME_TYPE> {
  readonly count: number;
}

interface CounterConfig {
  readonly initialCount: number;
}

interface IncrementCommand {
  readonly type: 'counter.increment';
  readonly amount: number;
}

interface IncrementedEvent {
  readonly type: 'counter.incremented';
  readonly amount: number;
}

interface AuditEffect {
  readonly type: 'counter.audit';
  readonly count: number;
}

const counterEngine = {
  gameType: WEREWOLF_GAME_TYPE,
  capabilities: {
    nightPhase: false,
    botsAndTakeover: false,
    identityViewing: false,
    revealAnimation: false,
    stageDeadline: false,
    audioOrchestration: false,
    wordLibrary: false,
    gallery: false,
    hostConfig: false,
    botBulkViewing: false,
  },
  createInitialState(config, context) {
    return {
      gameType: WEREWOLF_GAME_TYPE,
      roomCode: context.roomCode,
      hostUserId: context.hostUserId,
      count: config.initialCount,
    };
  },
  decide(_state, command) {
    return commit<IncrementedEvent, AuditEffect>({
      events: [{ type: 'counter.incremented', amount: command.amount }],
    });
  },
  evolve(state, event) {
    return { ...state, count: state.count + event.amount };
  },
  normalize(state) {
    return state;
  },
  getLifecycle() {
    return 'ongoing' as const;
  },
} satisfies GameEngineDefinition<
  typeof WEREWOLF_GAME_TYPE,
  CounterState,
  CounterConfig,
  IncrementCommand,
  IncrementedEvent,
  AuditEffect
>;

function acceptState(_value: CounterState): void {}
function acceptConfig(_value: CounterConfig): void {}
function acceptCommand(_value: IncrementCommand): void {}
function acceptEvent(_value: IncrementedEvent): void {}
function acceptEffect(_value: AuditEffect): void {}

describe('typed game engine contract', () => {
  it('preserves every concrete engine type through extraction helpers', () => {
    const state: StateOf<typeof counterEngine> = counterEngine.createInitialState(
      { initialCount: 2 },
      { roomCode: '1234', hostUserId: 'host', nowMs: 10, commandId: 'create-1' },
    );
    const config: ConfigOf<typeof counterEngine> = { initialCount: 2 };
    const command: CommandOf<typeof counterEngine> = { type: 'counter.increment', amount: 3 };
    const event: EventOf<typeof counterEngine> = { type: 'counter.incremented', amount: 3 };
    const effect: EffectOf<typeof counterEngine> = { type: 'counter.audit', count: 5 };

    acceptState(state);
    acceptConfig(config);
    acceptCommand(command);
    acceptEvent(event);
    acceptEffect(effect);
    expect(counterEngine.evolve(state, event).count).toBe(5);
  });

  it('keeps accepted domain rejection distinct from zero-event rejection', () => {
    expect(
      commitDomainRejection('blocked', {
        events: [{ type: 'counter.incremented', amount: 0 } satisfies IncrementedEvent],
      }),
    ).toEqual({
      kind: 'commit',
      events: [{ type: 'counter.incremented', amount: 0 }],
      effects: [],
      broadcast: 'state',
      outcome: { kind: 'domainRejected', reason: 'blocked' },
    });
    expect(reject('not_host')).toEqual({ kind: 'reject', reason: 'not_host' });
  });

  it('defaults broadcast to state exactly when events commit', () => {
    const event = { type: 'counter.incremented', amount: 1 } satisfies IncrementedEvent;
    expect(commit({ events: [] })).toMatchObject({ broadcast: 'none' });
    expect(commit({ events: [event] })).toMatchObject({ broadcast: 'state' });
    expect(commitDomainRejection('blocked', { events: [] })).toMatchObject({ broadcast: 'none' });
    expect(commitDomainRejection('blocked', { events: [event] })).toMatchObject({
      broadcast: 'state',
    });
    expect(commit({ events: [], broadcast: 'state' })).toMatchObject({ broadcast: 'state' });
    expect(commit({ events: [event], broadcast: 'none' })).toMatchObject({ broadcast: 'none' });
  });

  it('declares the nightPhase capability exactly for werewolf and avalon', () => {
    // The one chassis switch the template registry reads: exactly the
    // games with a night segment declare it, so a game cannot silently
    // grow or lose a night flow without this flipping.
    const engines = {
      werewolf: werewolfEngine,
      fibking: fibEngine,
      pictionary: pictionaryEngine,
      undercover: undercoverEngine,
      storyrelay: storyRelayEngine,
      drawguess: drawGuessEngine,
      avalon: avalonEngine,
      drawbluff: drawbluffEngine,
      decrypto: decryptoEngine,
      secrethitler: secrethitlerEngine,
      spotmatch: spotmatchEngine,
      toolbox: toolboxEngine,
    };
    const withNight = Object.values(engines)
      .filter((engine) => engine.capabilities.nightPhase)
      .map((engine) => engine.gameType)
      .sort();
    expect(withNight).toEqual(['avalon', 'werewolf']);
    for (const engine of Object.values(engines)) {
      expect(typeof engine.capabilities.nightPhase).toBe('boolean');
    }
  });

  it('retains concrete engines in an exhaustive catalog', () => {
    const catalog = defineGameEngineCatalog({
      werewolf: counterEngine,
      fibking: fibEngine,
      pictionary: pictionaryEngine,
      undercover: undercoverEngine,
      storyrelay: storyRelayEngine,
      drawguess: drawGuessEngine,
      avalon: avalonEngine,
      drawbluff: drawbluffEngine,
      decrypto: decryptoEngine,
      secrethitler: secrethitlerEngine,
      spotmatch: spotmatchEngine,
      toolbox: toolboxEngine,
    });

    expect(catalog.werewolf).toBe(counterEngine);
    expect(catalog.fibking).toBe(fibEngine);
    expect(catalog.pictionary).toBe(pictionaryEngine);
  });

  it('rejects incomplete, extra, and structurally invalid catalogs at compile time', () => {
    // @ts-expect-error every canonical game key is required
    defineGameEngineCatalog({ werewolf: counterEngine });
    defineGameEngineCatalog({
      werewolf: counterEngine,
      // @ts-expect-error catalog key must match the engine's literal game identity
      fibking: counterEngine,
      pictionary: pictionaryEngine,
      undercover: undercoverEngine,
      storyrelay: storyRelayEngine,
      drawguess: drawGuessEngine,
      avalon: avalonEngine,
      drawbluff: drawbluffEngine,
      decrypto: decryptoEngine,
      secrethitler: secrethitlerEngine,
      spotmatch: spotmatchEngine,
      toolbox: toolboxEngine,
    });
    defineGameEngineCatalog({
      werewolf: counterEngine,
      fibking: fibEngine,
      pictionary: pictionaryEngine,
      // @ts-expect-error keys outside GameType are forbidden
      unregisteredExample: pictionaryEngine,
      undercover: undercoverEngine,
      storyrelay: storyRelayEngine,
      drawguess: drawGuessEngine,
      avalon: avalonEngine,
      drawbluff: drawbluffEngine,
      decrypto: decryptoEngine,
      secrethitler: secrethitlerEngine,
      spotmatch: spotmatchEngine,
      toolbox: toolboxEngine,
    });
    defineGameEngineCatalog({
      // @ts-expect-error a game identity without engine behavior is not a module
      werewolf: { gameType: WEREWOLF_GAME_TYPE },
      fibking: fibEngine,
      pictionary: pictionaryEngine,
      undercover: undercoverEngine,
      storyrelay: storyRelayEngine,
      drawguess: drawGuessEngine,
      avalon: avalonEngine,
      drawbluff: drawbluffEngine,
      decrypto: decryptoEngine,
      secrethitler: secrethitlerEngine,
      spotmatch: spotmatchEngine,
      toolbox: toolboxEngine,
    });
  });
});
