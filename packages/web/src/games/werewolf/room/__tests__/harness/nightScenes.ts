import type { NightStepId, RoleId } from '@game-judge/game-engine/games/werewolf/public';

import { type BoardNightScenario, collectBoardNightScenarios } from './engineNight';

const boards: readonly (readonly RoleId[])[] = [
  [
    'wolf',
    'seer',
    'mirrorSeer',
    'drunkSeer',
    'witch',
    'hunter',
    'guard',
    'dreamcatcher',
    'psychic',
    'pureWhite',
    'villager',
    'villager',
  ],
  [
    'nightmare',
    'wolfWitch',
    'wolfQueen',
    'darkWolfKing',
    'gargoyle',
    'awakenedGargoyle',
    'wolfRobot',
    'eclipseWolfQueen',
    'villager',
    'villager',
    'seer',
    'witch',
  ],
  [
    'wolf',
    'seedWolf',
    'wolfGirl',
    'poisoner',
    'hiddenWolf',
    'piper',
    'cupid',
    'magician',
    'silenceElder',
    'votebanElder',
    'crow',
    'villager',
  ],
  [
    'wolf',
    'wildChild',
    'slacker',
    'shadow',
    'avenger',
    'gargoyle',
    'villager',
    'villager',
    'villager',
    'witch',
    'seer',
    'hunter',
  ],
];

function collectNightScenes() {
  return [
    ...boards.flatMap((roles) =>
      collectBoardNightScenarios(roles, new Map(roles.map((role, seat) => [seat, role]))),
    ),
    ...collectBoardNightScenarios('盗贼丘比特'),
    ...collectBoardNightScenarios('盗宝大师'),
    ...collectBoardNightScenarios('猩红蜂舞'),
  ];
}

let scenarios: BoardNightScenario[] | undefined;
/** Lazily play the shared test boards once, retaining the actor for each real step. */
export function nightScene(stepId: NightStepId) {
  scenarios ??= collectNightScenes();
  const scenario = scenarios.find(
    (candidate) => candidate.presentation.stepId === stepId && candidate.action !== null,
  );
  if (scenario?.action == null) throw new Error(`[TEST] No real UI scenario for ${stepId}`);
  return { ...scenario, action: scenario.action };
}
