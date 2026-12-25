import {
  FIB_MAX_PLAYERS,
  FIB_STATE_CODEC,
  fibEngine,
  type FibInternalCommand,
  type FibPublicCommand,
} from '@game-judge/game-engine/games/fibking/public';
import { GAME_REGISTRY, type GameRegistry } from '@game-judge/game-engine/games/registry';
import {
  werewolfEngine,
  type WerewolfInternalCommand,
  type WerewolfPublicCommand,
} from '@game-judge/game-engine/games/werewolf/public';
import { GAME_TYPES, type GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import { describe, expect, it } from 'vitest';

import { isMatchGame, matchPolicy } from '../../features/account/matchPolicy';
import { avalonAssistantRoute } from '../avalon/assistant/routes';
import {
  assertWorkerRoutesMatchRegistry,
  type RegisteredWorkerGameHttpRoute,
  WORKER_GAME_CATALOG,
  WORKER_GAME_HTTP_ROUTES,
} from '../catalog';
import { decryptoAssistantRoute } from '../decrypto/assistant';
import { decryptoWordRoutes } from '../decrypto/wordRoutes';
import { drawbluffAssistantRoute } from '../drawbluff/assistant';
import { drawbluffMediaRoutes } from '../drawbluff/mediaRoutes';
import { drawguessAssistantRoute } from '../drawguess/assistant';
import { drawGuessMediaRoutes } from '../drawguess/mediaRoutes';
import { fibkingAssistantRoute } from '../fibking/assistant';
import { fibEffectSchema } from '../fibking/effects';
import {
  fibCreateConfigSchema,
  fibInternalCommandSchema,
  fibPublicCommandSchema,
} from '../fibking/schemas';
import { foreheadAssistantRoute } from '../forehead/assistant';
import { pictionaryAssistantRoute } from '../pictionary/assistant';
import { pictionaryMediaRoutes } from '../pictionary/mediaRoutes';
import { WORKER_GAME_REGISTRY } from '../registry';
import { secrethitlerAssistantRoute } from '../secrethitler/assistant/routes';
import { spotmatchAssistantRoute } from '../spotmatch/assistant';
import { storyrelayAssistantRoute } from '../storyrelay/assistant';
import { toolboxAssistantRoute } from '../toolbox/assistant';
import { toolboxPresetRoutes } from '../toolbox/routes';
import { undercoverAssistantRoute } from '../undercover/assistant';
import { werewolfAssistantRoute } from '../werewolf/assistant/routes';
import { werewolfEffectSchema } from '../werewolf/effects';
import {
  werewolfCreateConfigSchema,
  werewolfInternalCommandSchema,
  werewolfPublicCommandSchema,
} from '../werewolf/schemas';
import { settleGameResults } from '../werewolf/settlement/settleGameResults';

type LevelRollGame = Extract<
  GameRegistry[GameType],
  { rewards: { policy: 'levelRoll' } }
>['gameType'];

it.each(GAME_TYPES)('uses the registered reward policy for %s matches', (game) => {
  const rewards = GAME_REGISTRY[game].rewards;
  if (!isMatchGame(game)) {
    expect(rewards.policy).toBe('none');
    return;
  }
  expect(matchPolicy(game)).toMatchObject(rewards);
});

it('binds exactly the levelRoll games to callable settlement entry points', () => {
  const settlements = {
    werewolf: settleGameResults,
  } satisfies Record<LevelRollGame, (...args: never[]) => Promise<unknown>>;
  expect(Object.keys(settlements)).toEqual(
    GAME_TYPES.filter((game) => GAME_REGISTRY[game].rewards.policy === 'levelRoll'),
  );
  for (const settle of Object.values(settlements)) expect(settle).toBeTypeOf('function');
});

const VALID_PUBLIC_COMMAND_BY_TYPE = {
  'room.seat.take': { type: 'room.seat.take', seat: 0, profile: { displayName: '玩家' } },
  'room.seat.leave': { type: 'room.seat.leave' },
  'room.seat.kick': { type: 'room.seat.kick', seat: 0 },
  'room.seat.clear': { type: 'room.seat.clear' },
  'room.seat.fillBots': { type: 'room.seat.fillBots' },
  'room.profile.update': {
    type: 'room.profile.update',
    profile: { displayName: '新名字' },
  },
  'werewolf.roles.assign': { type: 'werewolf.roles.assign', gameSequence: 0 },
  'werewolf.game.restart': { type: 'werewolf.game.restart', gameSequence: 0, wasEnded: false },
  'werewolf.mvp.select': {
    type: 'werewolf.mvp.select',
    selection: { roleRevealRandomNonce: 'round-1', mvpUserId: 'user-1' },
  },
  'werewolf.bots.markAllBotsViewed': { type: 'werewolf.bots.markAllBotsViewed' },
  'werewolf.step.submit': {
    type: 'werewolf.step.submit',
    gameSequence: 0,
    submission: { stepId: 'wolfKill', serial: 1, actionKey: 'wolfKill', seats: [1] },
  },
  'werewolf.step.ackBots': {
    type: 'werewolf.step.ackBots',
    gameSequence: 0,
    stepId: 'cupidLoversReveal',
    serial: 1,
  },
  'werewolf.role.viewed': { type: 'werewolf.role.viewed', gameSequence: 0 },
  'werewolf.config.update': {
    type: 'werewolf.config.update',
    templateRoles: ['villager'],
  },
  'werewolf.review.share': { type: 'werewolf.review.share', gameSequence: 0, allowedSeats: [0] },
  'werewolf.lastNightInfo.confirm': { type: 'werewolf.lastNightInfo.confirm', gameSequence: 0 },
  'werewolf.board.nominate': {
    type: 'werewolf.board.nominate',
    displayName: '玩家',
    roles: ['villager'],
  },
  'werewolf.board.upvote': { type: 'werewolf.board.upvote', targetUserId: 'user-1' },
  'werewolf.board.withdraw': { type: 'werewolf.board.withdraw' },
  'werewolf.game.begin': { type: 'werewolf.game.begin', gameSequence: 0 },
  'werewolf.sheriff.register': { type: 'werewolf.sheriff.register', decisionId: '1:sheriff:1' },
  'werewolf.sheriff.cancelRegistration': {
    type: 'werewolf.sheriff.cancelRegistration',
    decisionId: '1:sheriff:1',
  },
  'werewolf.sheriff.withdraw': { type: 'werewolf.sheriff.withdraw', decisionId: '1:sheriff:2' },
  'werewolf.sheriff.vote': {
    type: 'werewolf.sheriff.vote',
    targetSeat: null,
    decisionId: '1:sheriff:3',
  },
  'werewolf.sheriff.advance': { type: 'werewolf.sheriff.advance', decisionId: '1:sheriff:1' },
  'werewolf.sheriff.endBySelfDestruct': {
    type: 'werewolf.sheriff.endBySelfDestruct',
    decisionId: '1:sheriff:2',
  },
  'werewolf.audio.ack': { type: 'werewolf.audio.ack', audioBatchId: 0 },
  'werewolf.phase.retrySettle': { type: 'werewolf.phase.retrySettle', decisionId: '2:Day:3:6000' },
} as const satisfies {
  readonly [Type in WerewolfPublicCommand['type']]: Extract<
    WerewolfPublicCommand,
    { readonly type: Type }
  >;
};

const VALID_INTERNAL_COMMAND_BY_TYPE = {
  'werewolf.growth.applyRosterLevels': {
    type: 'werewolf.growth.applyRosterLevels',
    levels: { 'user-1': 3 },
  },
  'werewolf.phase.settleExpired': { type: 'werewolf.phase.settleExpired' },
} as const satisfies {
  readonly [Type in WerewolfInternalCommand['type']]: Extract<
    WerewolfInternalCommand,
    { readonly type: Type }
  >;
};

const VALID_FIB_PUBLIC_COMMAND_BY_TYPE = {
  'room.seat.take': { type: 'room.seat.take', seat: 0, profile: { displayName: '玩家' } },
  'room.seat.leave': { type: 'room.seat.leave' },
  'room.seat.kick': { type: 'room.seat.kick', seat: 0 },
  'room.seat.clear': { type: 'room.seat.clear' },
  'room.seat.fillBots': { type: 'room.seat.fillBots' },
  'room.profile.update': {
    type: 'room.profile.update',
    profile: { displayName: '新名字' },
  },
  'fibking.config.update': {
    type: 'fibking.config.update',
    config: { numberOfPlayers: 8, includesAdultWords: false },
  },
  'fibking.game.restart': { type: 'fibking.game.restart', roundId: 'round-1', wasEnded: false },
  'fibking.roles.assign': { type: 'fibking.roles.assign' },
  'fibking.role.viewed': { type: 'fibking.role.viewed', roundId: 'round-1' },
  'fibking.bots.markAllBotsViewed': { type: 'fibking.bots.markAllBotsViewed' },
  'fibking.game.begin': { type: 'fibking.game.begin', roundId: 'round' },
  'fibking.round.guess': { type: 'fibking.round.guess', seat: 0, roundId: 'round', guessIndex: 0 },
  'fibking.round.reveal': { type: 'fibking.round.reveal', roundId: 'round' },
} as const satisfies {
  readonly [Type in FibPublicCommand['type']]: Extract<FibPublicCommand, { readonly type: Type }>;
};

const VALID_FIB_INTERNAL_COMMAND_BY_TYPE = {
  'fibking.round.updatePreparationStage': {
    type: 'fibking.round.updatePreparationStage',
    roundId: 'round-1',
    stage: 'selecting',
  },
  'fibking.round.failPreparation': {
    type: 'fibking.round.failPreparation',
    roundId: 'round-1',
    failureCode: 'selectionFailed',
  },
  'fibking.round.complete': {
    type: 'fibking.round.complete',
    roundId: 'round-1',
    word: '氤氲',
    definition: {
      coreMeaning: '烟气或云雾在空气中弥漫缭绕的朦胧景象。',
      usageNote: '常用于描写云烟、水汽或光线交织形成的柔和氛围。',
    },
    source: 'local',
  },
} as const satisfies {
  readonly [Type in FibInternalCommand['type']]: Extract<
    FibInternalCommand,
    { readonly type: Type }
  >;
};

describe('Worker game catalog', () => {
  it('registers exactly one Worker module for every canonical game type', () => {
    expect(Object.keys(WORKER_GAME_CATALOG)).toEqual([...GAME_TYPES]);
  });

  it('projects game-owned HTTP routes from the same catalog', () => {
    const routerByPath: Readonly<Record<string, RegisteredWorkerGameHttpRoute['router']>> = {
      '/api/games/fibking/assistant': fibkingAssistantRoute.router,
      '/api/games/undercover/assistant': undercoverAssistantRoute.router,
      '/api/games/pictionary/assistant': pictionaryAssistantRoute.router,
      '/api/games/drawguess/assistant': drawguessAssistantRoute.router,
      '/api/games/drawbluff/assistant': drawbluffAssistantRoute.router,
      '/api/games/storyrelay/assistant': storyrelayAssistantRoute.router,
      '/api/games/spotmatch/assistant': spotmatchAssistantRoute.router,
      '/api/games/decrypto/assistant': decryptoAssistantRoute.router,
      '/api/games/forehead/assistant': foreheadAssistantRoute.router,
      '/api/games/toolbox/assistant': toolboxAssistantRoute.router,
      '/api/games/werewolf/assistant': werewolfAssistantRoute.router,
      '/api/games/avalon/assistant': avalonAssistantRoute.router,
      '/api/games/secrethitler/assistant': secrethitlerAssistantRoute.router,
      '/api/games/pictionary/rooms': pictionaryMediaRoutes,
      '/api/games/drawguess/rooms': drawGuessMediaRoutes,
      '/api/games/drawbluff/rooms': drawbluffMediaRoutes,
      '/api/games/decrypto/rooms': decryptoWordRoutes,
      '/api/games/toolbox/presets': toolboxPresetRoutes,
    };
    const expectedRoutes = GAME_TYPES.flatMap((gameType) =>
      WORKER_GAME_REGISTRY[gameType].httpRoutes.map((routePath) => {
        const router: RegisteredWorkerGameHttpRoute['router'] | undefined = routerByPath[routePath];
        if (router === undefined) {
          throw new Error(`No test router binding for registered HTTP route ${routePath}`);
        }
        return { gameType, path: routePath, router };
      }),
    );

    expect(WORKER_GAME_HTTP_ROUTES).toEqual(expectedRoutes);
    expect(expectedRoutes.map((route) => route.path).sort()).toEqual(
      Object.keys(routerByPath).sort(),
    );

    for (const gameType of GAME_TYPES) {
      expect(WORKER_GAME_CATALOG[gameType].httpRoutes.map((route) => route.path)).toEqual([
        ...WORKER_GAME_REGISTRY[gameType].httpRoutes,
      ]);
    }
  });

  it('fails the Worker start when served routes and registry routes differ', () => {
    const declared = ['/api/games/avalon/assistant'];
    expect(() =>
      assertWorkerRoutesMatchRegistry('avalon', ['/api/games/avalon/assistant'], declared),
    ).not.toThrow();
    expect(() => assertWorkerRoutesMatchRegistry('avalon', [], declared)).toThrow(
      'avalon Worker routes differ from the registry: undeclared [], unserved [/api/games/avalon/assistant]',
    );
    expect(() =>
      assertWorkerRoutesMatchRegistry(
        'avalon',
        ['/api/games/avalon/assistant', '/api/games/avalon/extra'],
        declared,
      ),
    ).toThrow('undeclared [/api/games/avalon/extra], unserved []');
  });

  it('binds the concrete Werewolf engine, codec, and schemas', () => {
    const module = WORKER_GAME_CATALOG.werewolf;

    expect(module.gameType).toBe('werewolf');
    expect(module.engine).toBe(werewolfEngine);
    expect(module.createConfigSchema).toBe(werewolfCreateConfigSchema);
    expect(module.publicCommandSchema).toBe(werewolfPublicCommandSchema);
    expect(module.internalCommandSchema).toBe(werewolfInternalCommandSchema);
    expect(module.effectSchema).toBe(werewolfEffectSchema);

    const state = werewolfEngine.createInitialState(
      { templateRoles: ['villager'] },
      { roomCode: '1234', hostUserId: 'host', nowMs: 1, commandId: 'create-catalog-test' },
    );
    expect(module.stateCodec.parse(state)).toEqual(state);
  });

  it('binds the concrete Fib engine, codec, and schemas', () => {
    const module = WORKER_GAME_CATALOG.fibking;

    expect(module.gameType).toBe('fibking');
    expect(module.engine).toBe(fibEngine);
    expect(module.createConfigSchema).toBe(fibCreateConfigSchema);
    expect(module.publicCommandSchema).toBe(fibPublicCommandSchema);
    expect(module.internalCommandSchema).toBe(fibInternalCommandSchema);
    expect(module.effectSchema).toBe(fibEffectSchema);

    const created = module.createInitialState(
      { numberOfPlayers: 8, includesAdultWords: false },
      { roomCode: '5678', hostUserId: 'host', nowMs: 1, commandId: 'create-fib' },
    );
    if (created.kind !== 'created') throw new Error(created.reason);
    expect(FIB_STATE_CODEC.parse(created.state)).toMatchObject({
      gameType: 'fibking',
      phase: 'lobby',
      config: { numberOfPlayers: 8, includesAdultWords: false },
    });
  });

  it('keeps all Werewolf public command discriminants separate from the internal schema', () => {
    const publicCommands = Object.values(VALID_PUBLIC_COMMAND_BY_TYPE);

    const internalCommands = Object.values(VALID_INTERNAL_COMMAND_BY_TYPE);

    for (const command of publicCommands) {
      expect(werewolfPublicCommandSchema.parse(command)).toEqual(command);
      expect(() => werewolfInternalCommandSchema.parse(command)).toThrow();
    }
    for (const command of internalCommands) {
      expect(werewolfInternalCommandSchema.parse(command)).toEqual(command);
      expect(() => werewolfPublicCommandSchema.parse(command)).toThrow();
    }
  });

  it('rejects unscoped host actions instead of applying them to the current game', () => {
    for (const command of [
      { type: 'werewolf.roles.assign' },
      { type: 'werewolf.game.begin' },
      { type: 'werewolf.review.share', allowedSeats: [0] },
      { type: 'werewolf.phase.retrySettle' },
      { type: 'werewolf.phase.retrySettle', decisionId: '' },
      { type: 'werewolf.lastNightInfo.confirm' },
      { type: 'werewolf.lastNightInfo.confirm', gameSequence: -1 },
      { type: 'werewolf.lastNightInfo.confirm', gameSequence: 1.5 },
      { type: 'werewolf.lastNightInfo.confirm', gameSequence: 0, extra: true },
    ]) {
      expect(werewolfPublicCommandSchema.safeParse(command).success).toBe(false);
    }
  });

  it('rejects malformed or unknown Werewolf step identities', () => {
    const submission = {
      type: 'werewolf.step.submit',
      gameSequence: 0,
      submission: { stepId: 'wolfKill', serial: 1, actionKey: 'wolfKill', seats: [1] },
    };
    for (const command of [
      { ...submission, submission: { ...submission.submission, stepId: 'unknown' } },
      { ...submission, submission: { ...submission.submission, serial: -1 } },
      { ...submission, submission: { ...submission.submission, seats: [-1] } },
      { ...submission, submission: { ...submission.submission, extra: true } },
      { type: 'werewolf.step.ackBots', gameSequence: 0, stepId: 'unknown', serial: 1 },
    ]) {
      expect(werewolfPublicCommandSchema.safeParse(command).success).toBe(false);
    }
  });

  it('requires the round identity and completion boundary for FibKing restart', () => {
    for (const command of [
      { type: 'fibking.game.returnToLobby' },
      { type: 'fibking.game.begin' },
      { type: 'fibking.round.guess', seat: 0 },
      { type: 'fibking.round.guess', seat: 0, roundId: 'current' },
      { type: 'fibking.round.guess', seat: 0, roundId: 'current', guessIndex: -1 },
      { type: 'fibking.round.guess', seat: 0, roundId: '', guessIndex: 0 },
      { type: 'fibking.round.guess', seat: 0, roundId: 'current', guessIndex: 0, extra: true },
      { type: 'fibking.round.reveal' },
      { type: 'fibking.round.cancelPreparing' },
      { type: 'fibking.game.restart', roundId: '', wasEnded: false },
      { type: 'fibking.game.restart', roundId: 'round-1' },
      { type: 'fibking.game.restart', roundId: 'round-1', wasEnded: 'false' },
      { type: 'fibking.game.restart', roundId: 'round-1', wasEnded: false, extra: true },
    ]) {
      expect(fibPublicCommandSchema.safeParse(command).success).toBe(false);
    }
  });

  it('keeps every Fib public command separate from its internal commands', () => {
    const publicCommands = Object.values(VALID_FIB_PUBLIC_COMMAND_BY_TYPE);
    const internalCommands = Object.values(VALID_FIB_INTERNAL_COMMAND_BY_TYPE);

    for (const command of publicCommands) {
      expect(fibPublicCommandSchema.parse(command)).toEqual(command);
    }
    for (const command of internalCommands) {
      expect(fibInternalCommandSchema.parse(command)).toEqual(command);
      expect(() => fibPublicCommandSchema.parse(command)).toThrow();
    }
    expect(() =>
      fibInternalCommandSchema.parse(VALID_FIB_PUBLIC_COMMAND_BY_TYPE['room.seat.take']),
    ).toThrow();
  });

  it('rejects unknown command fields and malformed Werewolf role IDs', () => {
    for (const command of [
      { type: 'werewolf.game.abort' },
      { type: 'werewolf.game.returnToLobby' },
      { type: 'werewolf.game.redeal' },
      { type: 'werewolf.game.restart', gameSequence: -1, wasEnded: false },
      { type: 'werewolf.game.restart', gameSequence: 1 },
      { type: 'werewolf.game.restart', gameSequence: 1, wasEnded: 'false' },
      { type: 'werewolf.game.restart', gameSequence: 1, wasEnded: false, extra: true },
    ])
      expect(werewolfPublicCommandSchema.safeParse(command).success).toBe(false);
    expect(() =>
      werewolfPublicCommandSchema.parse({
        type: 'werewolf.board.withdraw',
        userId: 'client-supplied-identity',
      }),
    ).toThrow();
    expect(() =>
      werewolfPublicCommandSchema.parse({
        type: 'werewolf.config.update',
        templateRoles: ['not-a-role'],
      }),
    ).toThrow();
    expect(() =>
      werewolfPublicCommandSchema.parse({
        type: 'werewolf.action.submit',
        input: { kind: 'skip' },
      }),
    ).toThrow();
    expect(() =>
      werewolfPublicCommandSchema.parse({
        type: 'werewolf.sheriff.vote',
        targetSeat: 0,
      }),
    ).toThrow();
    expect(() =>
      werewolfPublicCommandSchema.parse({
        type: 'werewolf.sheriff.vote',
        decisionId: '1:sheriff:3',
        targetSeat: -1,
      }),
    ).toThrow();
    expect(() =>
      werewolfPublicCommandSchema.parse({
        type: 'werewolf.sheriff.register',
        decisionId: '1:sheriff:1',
        actorSeat: 2,
      }),
    ).toThrow();
  });

  it('strictly parses Werewolf create config without accepting room identity', () => {
    expect(
      werewolfCreateConfigSchema.parse({
        templateRoles: ['wolf', 'seer', 'villager', 'villager'],
        rules: { isSheriffElectionEnabled: false, witchCanSelfHeal: true },
      }),
    ).toEqual({
      templateRoles: ['wolf', 'seer', 'villager', 'villager'],
      rules: { isSheriffElectionEnabled: false, witchCanSelfHeal: true },
    });

    expect(() =>
      werewolfCreateConfigSchema.parse({
        roomCode: '1234',
        templateRoles: ['villager'],
      }),
    ).toThrow();
  });

  it('accepts the Fib player range and rejects values outside it', () => {
    expect(
      fibCreateConfigSchema.parse({ numberOfPlayers: FIB_MAX_PLAYERS, includesAdultWords: false }),
    ).toEqual({
      numberOfPlayers: FIB_MAX_PLAYERS,
      includesAdultWords: false,
    });
    expect(() => fibCreateConfigSchema.parse({ numberOfPlayers: 3 })).toThrow();
    expect(() => fibCreateConfigSchema.parse({ numberOfPlayers: FIB_MAX_PLAYERS + 1 })).toThrow();
    expect(() => fibCreateConfigSchema.parse({ numberOfPlayers: 8.5 })).toThrow();
    expect(() =>
      fibCreateConfigSchema.parse({ numberOfPlayers: Number.MAX_SAFE_INTEGER + 1 }),
    ).toThrow();
    expect(() =>
      fibPublicCommandSchema.parse({
        type: 'fibking.config.update',
        config: { numberOfPlayers: FIB_MAX_PLAYERS + 1 },
      }),
    ).toThrow();
    expect(() =>
      fibCreateConfigSchema.parse({ numberOfPlayers: 8, roomCode: 'client-owned' }),
    ).toThrow();
  });
});
