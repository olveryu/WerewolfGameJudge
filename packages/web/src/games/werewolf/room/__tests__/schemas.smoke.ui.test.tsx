import { NIGHT_STEP_ORDER } from '@game-judge/game-engine/games/werewolf/public';

import { mountBoardNightState } from '@/games/werewolf/room/__tests__/harness/boardNightScenarios';
import { nightScene } from '@/games/werewolf/room/__tests__/harness/nightScenes';
import { TESTIDS } from '@/testids';

vi.mock('@/contexts/AuthContext', () => import('./harness/testAuthContext'));

describe('WerewolfRoomScreen shared-step smoke (one per night step)', () => {
  it.each(NIGHT_STEP_ORDER)('renders the engine presentation for %s', async (stepId) => {
    const scenario = nightScene(stepId);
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
