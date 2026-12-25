/** Worker-owned route and deployment declarations; no runtime game imports. */
import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';

export interface GameWorkerWorkflowRegistration<T extends GameType = GameType> {
  readonly workflowName: string;
  readonly binding: string;
  readonly exportName: string;
  readonly modulePath: `./games/${T}/${string}`;
}

interface WorkerGameRegistration<T extends GameType> {
  readonly workerWorkflows: readonly GameWorkerWorkflowRegistration<T>[];
  readonly httpRoutes: readonly `/api/games/${T}/${string}`[];
}

export const WORKER_GAME_REGISTRY = {
  werewolf: {
    workerWorkflows: [],
    httpRoutes: ['/api/games/werewolf/assistant'],
  },
  avalon: {
    workerWorkflows: [],
    httpRoutes: ['/api/games/avalon/assistant'],
  },
  drawguess: {
    workerWorkflows: [
      {
        workflowName: 'drawguess-word-supply',
        binding: 'DRAWGUESS_WORD_SUPPLY',
        exportName: 'DrawGuessWordSupplyWorkflow',
        modulePath: './games/drawguess/wordSupplyWorkflow',
      },
    ],
    httpRoutes: ['/api/games/drawguess/assistant', '/api/games/drawguess/rooms'],
  },
  fibking: {
    workerWorkflows: [
      {
        workflowName: 'fib-word-supply',
        binding: 'FIB_WORD_SUPPLY',
        exportName: 'FibWordSupplyWorkflow',
        modulePath: './games/fibking/wordSupplyWorkflow',
      },
    ],
    httpRoutes: ['/api/games/fibking/assistant'],
  },
  pictionary: {
    workerWorkflows: [],
    httpRoutes: ['/api/games/pictionary/assistant', '/api/games/pictionary/rooms'],
  },
  undercover: {
    workerWorkflows: [
      {
        workflowName: 'undercover-word-supply',
        binding: 'UNDERCOVER_WORD_SUPPLY',
        exportName: 'UndercoverWordSupplyWorkflow',
        modulePath: './games/undercover/wordSupplyWorkflow',
      },
    ],
    httpRoutes: ['/api/games/undercover/assistant'],
  },
  storyrelay: {
    workerWorkflows: [],
    httpRoutes: ['/api/games/storyrelay/assistant'],
  },
  spotmatch: {
    workerWorkflows: [],
    httpRoutes: ['/api/games/spotmatch/assistant'],
  },
  secrethitler: {
    workerWorkflows: [],
    httpRoutes: ['/api/games/secrethitler/assistant'],
  },
  decrypto: {
    workerWorkflows: [
      {
        workflowName: 'decrypto-word-supply',
        binding: 'DECRYPTO_WORD_SUPPLY',
        exportName: 'DecryptoWordSupplyWorkflow',
        modulePath: './games/decrypto/wordSupplyWorkflow',
      },
    ],
    httpRoutes: ['/api/games/decrypto/assistant', '/api/games/decrypto/rooms'],
  },
  toolbox: {
    workerWorkflows: [],
    httpRoutes: ['/api/games/toolbox/assistant', '/api/games/toolbox/presets'],
  },
  drawbluff: {
    workerWorkflows: [
      {
        workflowName: 'drawbluff-word-supply',
        binding: 'DRAWBLUFF_WORD_SUPPLY',
        exportName: 'DrawbluffWordSupplyWorkflow',
        modulePath: './games/drawbluff/wordSupplyWorkflow',
      },
    ],
    httpRoutes: ['/api/games/drawbluff/assistant', '/api/games/drawbluff/rooms'],
  },
  forehead: { workerWorkflows: [], httpRoutes: ['/api/games/forehead/assistant'] },
} as const satisfies { readonly [T in GameType]: WorkerGameRegistration<T> };
