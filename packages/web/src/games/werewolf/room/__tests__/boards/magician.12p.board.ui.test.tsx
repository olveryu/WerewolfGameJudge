import { assertBoardNightScenario } from '@/games/werewolf/room/__tests__/harness/boardNightScenarios';
import { collectBoardNightScenarios } from '@/games/werewolf/room/__tests__/harness/engineNight';

vi.mock('@/contexts/AuthContext', () => import('../harness/testAuthContext'));

const scenarios = collectBoardNightScenarios('狼王魔术师');

describe('WerewolfRoomScreen UI: 狼王魔术师', () => {
  it('covers the board’s night steps with engine-produced states', () => {
    expect(scenarios.map((scenario) => scenario.presentation.stepId)).toEqual(
      expect.arrayContaining([
        'wolfKill',
        'darkWolfKingConfirm',
        'seerCheck',
        'witchAction',
        'hunterConfirm',
        'magicianSwap',
      ]),
    );
  });

  it.each(scenarios)('$label submits through the real room screen', async (scenario) => {
    await assertBoardNightScenario(scenario);
  });
});
