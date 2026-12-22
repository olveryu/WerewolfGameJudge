/** Exhaustive Worker game catalog and game-owned HTTP route projection. */

import { GAME_ENGINE_CATALOG } from '@game-judge/game-engine/games/catalog';
import { GAME_TYPES, type GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import type { Hono } from 'hono';

import type { AppEnv } from '../env';
import type { RuntimeWorkerGameModule } from '../platform/gameModules/runtimeGameModule';
import {
  defineWorkerGameCatalog,
  registerWorkerGameModule,
} from '../platform/gameModules/workerModule';
import type { WordSubmissionAdapter } from '../platform/wordSupply/submissionAdapter';
import { avalonUserStats } from './avalon/dbSchema';
import { avalonWorkerModule } from './avalon/module';
import { decryptoUserStats } from './decrypto/dbSchema';
import { decryptoWorkerModule } from './decrypto/module';
import { decryptoWordSubmissionAdapter } from './decrypto/wordSubmissions';
import { drawbluffUserStats } from './drawbluff/dbSchema';
import { drawbluffWorkerModule } from './drawbluff/module';
import { drawbluffWordSubmissionAdapter } from './drawbluff/wordSubmissions';
import { drawguessUserStats } from './drawguess/dbSchema';
import { drawGuessWorkerModule } from './drawguess/module';
import { drawGuessSubmissionAdapter } from './drawguess/wordSubmissions';
import { fibkingUserStats } from './fibking/dbSchema';
import { cleanupFibWordAudit } from './fibking/maintenance';
import { fibWorkerModule } from './fibking/module';
import { fibSubmissionAdapter } from './fibking/wordSubmissions';
import { foreheadUserStats } from './forehead/dbSchema';
import { foreheadWorkerModule } from './forehead/module';
import { pictionaryUserStats } from './pictionary/dbSchema';
import { pictionaryWorkerModule } from './pictionary/module';
import { WORKER_GAME_REGISTRY } from './registry';
import { secrethitlerUserStats } from './secrethitler/dbSchema';
import { secrethitlerWorkerModule } from './secrethitler/module';
import { spotmatchUserStats } from './spotmatch/dbSchema';
import { spotmatchWorkerModule } from './spotmatch/module';
import { storyRelayUserStats } from './storyrelay/dbSchema';
import { storyRelayWorkerModule } from './storyrelay/module';
import { toolboxWorkerModule } from './toolbox/module';
import { undercoverUserStats } from './undercover/dbSchema';
import { undercoverWorkerModule } from './undercover/module';
import { undercoverSubmissionAdapter } from './undercover/wordSubmissions';
import { werewolfLegacyCampCounts } from './werewolf/dbSchema';
import { werewolfWorkerModule } from './werewolf/module';

/** Additive counters only. Per-match Werewolf results are transferred separately. */
export const GAME_ACCOUNT_COUNTERS = [
  avalonUserStats,
  decryptoUserStats,
  drawbluffUserStats,
  drawguessUserStats,
  fibkingUserStats,
  foreheadUserStats,
  pictionaryUserStats,
  secrethitlerUserStats,
  spotmatchUserStats,
  storyRelayUserStats,
  undercoverUserStats,
  werewolfLegacyCampCounts,
];

/** External editorial adapters are composed only here, never by another concrete game. */
export const WORKER_WORD_SUBMISSION_ADAPTERS = {
  fibking: fibSubmissionAdapter,
  undercover: undercoverSubmissionAdapter,
  drawguess: drawGuessSubmissionAdapter,
  decrypto: decryptoWordSubmissionAdapter,
  drawbluff: drawbluffWordSubmissionAdapter,
} as const satisfies Record<
  import('@game-judge/game-engine/product/wordSupply').GameWordGame,
  WordSubmissionAdapter
>;

/** Owner-local game maintenance composed at the same boundary as game modules. */
export const WORKER_GAME_MAINTENANCE_TASKS = [
  { cron: '0 3 * * *', name: 'Fib audit cleanup', run: cleanupFibWordAudit },
] as const;

export const WORKER_GAME_CATALOG = defineWorkerGameCatalog(GAME_ENGINE_CATALOG, {
  werewolf: registerWorkerGameModule(werewolfWorkerModule),
  avalon: registerWorkerGameModule(avalonWorkerModule),
  drawguess: registerWorkerGameModule(drawGuessWorkerModule),
  fibking: registerWorkerGameModule(fibWorkerModule),
  pictionary: registerWorkerGameModule(pictionaryWorkerModule),
  undercover: registerWorkerGameModule(undercoverWorkerModule),
  storyrelay: registerWorkerGameModule(storyRelayWorkerModule),
  spotmatch: registerWorkerGameModule(spotmatchWorkerModule),
  secrethitler: registerWorkerGameModule(secrethitlerWorkerModule),
  decrypto: registerWorkerGameModule(decryptoWorkerModule),
  toolbox: registerWorkerGameModule(toolboxWorkerModule),
  drawbluff: registerWorkerGameModule(drawbluffWorkerModule),
  forehead: registerWorkerGameModule(foreheadWorkerModule),
});

export type WorkerGameCatalog = typeof WORKER_GAME_CATALOG;

export interface RegisteredWorkerGameHttpRoute {
  readonly gameType: GameType;
  readonly path: `/api/games/${GameType}/${string}`;
  readonly router: Hono<AppEnv>;
}

/**
 * The Worker registry declares every game-owned route: a served
 * route it does not declare, or a declared one nothing serves, fails the Worker start.
 */
export function assertWorkerRoutesMatchRegistry(
  gameType: GameType,
  served: readonly string[],
  declared: readonly string[],
): void {
  const undeclared = served.filter((path) => !declared.includes(path));
  const unserved = declared.filter((path) => !served.includes(path));
  if (undeclared.length > 0 || unserved.length > 0) {
    throw new Error(
      `[FAIL-FAST] ${gameType} Worker routes differ from the registry: undeclared [${undeclared.join(', ')}], unserved [${unserved.join(', ')}]`,
    );
  }
}

function collectWorkerGameHttpRoutes(): readonly RegisteredWorkerGameHttpRoute[] {
  const registrations: RegisteredWorkerGameHttpRoute[] = [];
  const registeredPaths = new Set<string>();

  for (const gameType of GAME_TYPES) {
    const module = WORKER_GAME_CATALOG[gameType];
    assertWorkerRoutesMatchRegistry(
      gameType,
      module.httpRoutes.map((route) => route.path),
      WORKER_GAME_REGISTRY[gameType].httpRoutes,
    );
    for (const route of module.httpRoutes) {
      if (registeredPaths.has(route.path)) {
        throw new Error(`[FAIL-FAST] Duplicate Worker game HTTP route ${route.path}`);
      }
      registeredPaths.add(route.path);
      registrations.push({ gameType, ...route });
    }
  }

  return registrations;
}

export const WORKER_GAME_HTTP_ROUTES = collectWorkerGameHttpRoutes();

export function getWorkerGameModule(gameType: GameType): RuntimeWorkerGameModule {
  return WORKER_GAME_CATALOG[gameType];
}
