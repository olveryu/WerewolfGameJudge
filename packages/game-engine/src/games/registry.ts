/** Registration metadata for every registered game type.
 *
 * The exhaustive engine, Worker, and client catalogs remain the runtime
 * composition points; this registry only records the registration facts they
 * cannot carry: the public export path, the client entry module, whether the
 * game is in production, its reward policy, its Worker workflow exports, and
 * its game-owned HTTP route paths. Contract tests weld every fact here to
 * the artifact it describes, so a missing wiring fails CI naming the game
 * instead of silently shipping without it.
 */

import type { GameType } from '../platform/protocol/gameTypes';
import { GAME_COMPLETION_REWARDS } from '../product/rewards/earnings';

/** Completion reward policy declared by a registered game.
 *
 * `flat` games settle through the shared completion pipeline and must carry
 * the flat XP and daily-target amounts from the product-owned `GAME_COMPLETION_REWARDS`
 * (every flat game gives the same `GAME_NORMAL_PACKS`).
 * `levelRoll` games settle through
 * their own pipeline (XP rolled from the player's level), so the flat
 * amounts do not apply and the pipeline entry point is registered instead.
 * `none` games never complete a player game (the party toolbox): they emit no
 * completion effect, no player game count and no reward.
 */
export type GameRegistrationRewards<TGameType extends GameType = GameType> =
  | {
      readonly policy: 'flat';
      readonly xpEarned: number;
      readonly dailyCompletionTarget: number;
    }
  | {
      readonly policy: 'levelRoll';
      /** Worker module (relative to `packages/api-worker/src`, no extension) exporting the settlement entry point. */
      readonly settlementModulePath: `games/${TGameType}/settlement/${string}`;
      readonly settlementExportName: string;
    }
  | { readonly policy: 'none' };

/** A Cloudflare Workflow class the Worker entrypoint must re-export for a game. */
export interface GameWorkerWorkflowRegistration<TGameType extends GameType = GameType> {
  /** Workflow name declared in `packages/api-worker/wrangler.toml`. */
  readonly workflowName: string;
  /** Wrangler binding consumed by the Worker environment. */
  readonly binding: string;
  readonly exportName: string;
  /** Module specifier re-exported from `packages/api-worker/src/index.ts`. */
  readonly modulePath: `./games/${TGameType}/${string}`;
}

/** Registration facts for one game type. */
export interface GameRegistration<TGameType extends GameType = GameType> {
  readonly gameType: TGameType;
  /** Package subpath of the game's public engine entrypoint. */
  readonly enginePublicExport: `./games/${TGameType}/public`;
  /** Client module composing the game's plugin (repo-relative source path). */
  readonly clientModulePath: `packages/web/src/games/${TGameType}/module.ts`;
  /**
   * Whether the game is in production （是否投产）. Production registrations
   * may appear on player-facing surfaces (lobby, room creation); a game that
   * is registered but not yet in production must be filtered out there.
   */
  readonly isProduction: boolean;
  readonly rewards: GameRegistrationRewards<TGameType>;
  readonly workerWorkflows: readonly GameWorkerWorkflowRegistration<TGameType>[];
  /** Game-owned HTTP route paths the Worker module must register. */
  readonly httpRoutes: readonly `/api/games/${TGameType}/${string}`[];
}

/** The single registration-metadata source, exhaustive over `GameType`. */
export const GAME_REGISTRY = {
  werewolf: {
    gameType: 'werewolf',
    enginePublicExport: './games/werewolf/public',
    clientModulePath: 'packages/web/src/games/werewolf/module.ts',
    isProduction: true,
    rewards: {
      policy: 'levelRoll',
      settlementModulePath: 'games/werewolf/settlement/settleGameResults',
      settlementExportName: 'settleGameResults',
    },
    workerWorkflows: [],
    httpRoutes: ['/api/games/werewolf/assistant'],
  },
  avalon: {
    gameType: 'avalon',
    enginePublicExport: './games/avalon/public',
    clientModulePath: 'packages/web/src/games/avalon/module.ts',
    isProduction: true,
    rewards: { policy: 'flat', ...GAME_COMPLETION_REWARDS.avalon },
    workerWorkflows: [],
    httpRoutes: ['/api/games/avalon/assistant'],
  },
  drawguess: {
    gameType: 'drawguess',
    enginePublicExport: './games/drawguess/public',
    clientModulePath: 'packages/web/src/games/drawguess/module.ts',
    isProduction: true,
    rewards: { policy: 'flat', ...GAME_COMPLETION_REWARDS.drawguess },
    workerWorkflows: [
      {
        workflowName: 'drawguess-word-supply',
        binding: 'DRAWGUESS_WORD_SUPPLY',
        exportName: 'DrawGuessWordSupplyWorkflow',
        modulePath: './games/drawguess/wordSupplyWorkflow',
      },
    ],
    httpRoutes: ['/api/games/drawguess/rooms'],
  },
  fibking: {
    gameType: 'fibking',
    enginePublicExport: './games/fibking/public',
    clientModulePath: 'packages/web/src/games/fibking/module.ts',
    isProduction: true,
    rewards: { policy: 'flat', ...GAME_COMPLETION_REWARDS.fibking },
    workerWorkflows: [
      {
        workflowName: 'fib-word-supply',
        binding: 'FIB_WORD_SUPPLY',
        exportName: 'FibWordSupplyWorkflow',
        modulePath: './games/fibking/wordSupplyWorkflow',
      },
    ],
    httpRoutes: [],
  },
  pictionary: {
    gameType: 'pictionary',
    enginePublicExport: './games/pictionary/public',
    clientModulePath: 'packages/web/src/games/pictionary/module.ts',
    isProduction: true,
    rewards: { policy: 'flat', ...GAME_COMPLETION_REWARDS.pictionary },
    workerWorkflows: [],
    httpRoutes: ['/api/games/pictionary/rooms'],
  },
  undercover: {
    gameType: 'undercover',
    enginePublicExport: './games/undercover/public',
    clientModulePath: 'packages/web/src/games/undercover/module.ts',
    isProduction: true,
    rewards: { policy: 'flat', ...GAME_COMPLETION_REWARDS.undercover },
    workerWorkflows: [
      {
        workflowName: 'undercover-word-supply',
        binding: 'UNDERCOVER_WORD_SUPPLY',
        exportName: 'UndercoverWordSupplyWorkflow',
        modulePath: './games/undercover/wordSupplyWorkflow',
      },
    ],
    httpRoutes: [],
  },
  storyrelay: {
    gameType: 'storyrelay',
    enginePublicExport: './games/storyrelay/public',
    clientModulePath: 'packages/web/src/games/storyrelay/module.ts',
    isProduction: true,
    rewards: { policy: 'flat', ...GAME_COMPLETION_REWARDS.storyrelay },
    workerWorkflows: [],
    httpRoutes: [],
  },
  spotmatch: {
    gameType: 'spotmatch',
    enginePublicExport: './games/spotmatch/public',
    clientModulePath: 'packages/web/src/games/spotmatch/module.ts',
    isProduction: true,
    rewards: { policy: 'flat', ...GAME_COMPLETION_REWARDS.spotmatch },
    workerWorkflows: [],
    httpRoutes: [],
  },
  secrethitler: {
    gameType: 'secrethitler',
    enginePublicExport: './games/secrethitler/public',
    clientModulePath: 'packages/web/src/games/secrethitler/module.ts',
    isProduction: true,
    rewards: { policy: 'flat', ...GAME_COMPLETION_REWARDS.secrethitler },
    workerWorkflows: [],
    httpRoutes: ['/api/games/secrethitler/assistant'],
  },
  decrypto: {
    gameType: 'decrypto',
    enginePublicExport: './games/decrypto/public',
    clientModulePath: 'packages/web/src/games/decrypto/module.ts',
    isProduction: true,
    rewards: { policy: 'flat', ...GAME_COMPLETION_REWARDS.decrypto },
    workerWorkflows: [
      {
        workflowName: 'decrypto-word-supply',
        binding: 'DECRYPTO_WORD_SUPPLY',
        exportName: 'DecryptoWordSupplyWorkflow',
        modulePath: './games/decrypto/wordSupplyWorkflow',
      },
    ],
    httpRoutes: ['/api/games/decrypto/rooms'],
  },
  toolbox: {
    gameType: 'toolbox',
    enginePublicExport: './games/toolbox/public',
    clientModulePath: 'packages/web/src/games/toolbox/module.ts',
    isProduction: true,
    rewards: { policy: 'none' },
    workerWorkflows: [],
    httpRoutes: ['/api/games/toolbox/presets'],
  },
  drawbluff: {
    gameType: 'drawbluff',
    enginePublicExport: './games/drawbluff/public',
    clientModulePath: 'packages/web/src/games/drawbluff/module.ts',
    isProduction: true,
    rewards: { policy: 'flat', ...GAME_COMPLETION_REWARDS.drawbluff },
    workerWorkflows: [
      {
        workflowName: 'drawbluff-word-supply',
        binding: 'DRAWBLUFF_WORD_SUPPLY',
        exportName: 'DrawbluffWordSupplyWorkflow',
        modulePath: './games/drawbluff/wordSupplyWorkflow',
      },
    ],
    httpRoutes: ['/api/games/drawbluff/rooms'],
  },
} as const satisfies { readonly [TGameType in GameType]: GameRegistration<TGameType> };

export type GameRegistry = typeof GAME_REGISTRY;
