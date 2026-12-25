import { NIGHT_STEP_ORDER, type RoleId } from '@game-judge/game-engine/games/werewolf/public';

import { mountBoardNightState } from '@/games/werewolf/room/__tests__/harness/boardNightScenarios';
import { collectBoardNightScenarios } from '@/games/werewolf/room/__tests__/harness/engineNight';
import { TESTIDS } from '@/testids';

vi.mock('@/contexts/AuthContext', () => import('./harness/testAuthContext'));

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

const scenarios = [
  ...boards.flatMap((roles) =>
    collectBoardNightScenarios(roles, new Map(roles.map((role, seat) => [seat, role]))),
  ),
  ...collectBoardNightScenarios('盗贼丘比特'),
  ...collectBoardNightScenarios('盗宝大师'),
  ...collectBoardNightScenarios('猩红蜂舞'),
];

describe('WerewolfRoomScreen shared-step smoke (one per night step)', () => {
  it.each(NIGHT_STEP_ORDER)('renders the engine presentation for %s', async (stepId) => {
    const scenario = scenarios.find(
      (candidate) => candidate.presentation.stepId === stepId && candidate.action !== null,
    );
    if (scenario?.action == null) throw new Error(`[TEST] No real UI scenario for ${stepId}`);
    const { view } = await mountBoardNightState(scenario.state, scenario.viewerSeat);
    const status = view.getByTestId(TESTIDS.roomBoardStatus);
    const zone = view.getByTestId(TESTIDS.roomActionZone);
    expect(status).toHaveTextContent('行动');
    expect(status).not.toHaveTextContent(/点.*座位|请点击|请选择/);
    if (scenario.action.kind === 'pickSeats') {
      expect(zone).toHaveTextContent(/点.*座位/);
    }
    if (
      stepId === 'witchAction' &&
      scenario.presentation.actions.some(
        (action) =>
          action.kind === 'direct' && action.key === 'antidote' && action.targetSeat !== undefined,
      )
    ) {
      expect(view.getByTestId(TESTIDS.roomActionZone)).toHaveTextContent('今晚遇袭');
    } else {
      for (const hint of scenario.presentation.actionHints ?? [])
        expect(zone).toHaveTextContent(hint);
    }
    const key = view.queryByTestId(TESTIDS.stepInteractionButton(scenario.action.key));
    if (key) expect(key).toHaveTextContent(scenario.action.label);
    else {
      expect(scenario.action.kind).toBe('pickSeats');
    }
    view.unmount();
  });
});
