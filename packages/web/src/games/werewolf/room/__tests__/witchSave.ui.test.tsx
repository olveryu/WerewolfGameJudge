import type { GameState, RoleId } from '@game-judge/game-engine/games/werewolf/public';

import {
  getDispatchOutcome,
  recordAlerts,
  RoomScreenTestHarness,
  tapSeat,
} from '@/games/werewolf/room/__tests__/harness';
import {
  mountBoardNightState,
  pressStepAction,
} from '@/games/werewolf/room/__tests__/harness/boardNightScenarios';
import { createBoardNightState } from '@/games/werewolf/room/__tests__/harness/engineNight';
import { TESTIDS } from '@/testids';

vi.mock('@/contexts/AuthContext', () => import('./harness/testAuthContext'));

const roles: readonly RoleId[] = [
  'villager',
  'villager',
  'villager',
  'villager',
  'wolf',
  'wolf',
  'wolf',
  'wolf',
  'seer',
  'witch',
  'hunter',
  'idiot',
];
const roleAssignment = new Map(roles.map((role, seat) => [seat, role]));

function witchState(wolfTarget: number, witchCanSelfHeal = false): GameState {
  return createBoardNightState(
    '预女猎白',
    (candidate) => candidate.nightState?.slice.current?.stepId === 'witchAction',
    { wolfKill: { actionKey: 'wolfKill', seats: [wolfTarget] } },
    roleAssignment,
    { witchCanSelfHeal },
  );
}

describe('Werewolf witch antidote', () => {
  let harness: RoomScreenTestHarness;
  let detach: () => void;

  beforeEach(() => {
    harness = new RoomScreenTestHarness();
    detach = recordAlerts(harness);
  });
  afterEach(() => detach());

  it('uses the authoritative attack target rather than a tapped seat', async () => {
    const state = witchState(2);
    const { mock, view } = await mountBoardNightState(state, 9);
    expect(view.getByTestId(TESTIDS.roomActionZone)).toHaveTextContent('用药点选座位使用毒药');
    expect(view.getByTestId(TESTIDS.roomActionZone)).toHaveTextContent(/今晚遇袭.*3号/);
    // A tapped seat is a poison target, never the antidote's.
    await tapSeat(view, 5);
    expect(harness.getLastEvent()?.title).toContain('6号');
    await harness.pressButton('取消');
    expect(mock.dispatch).not.toHaveBeenCalled();
    await pressStepAction(view, 'antidote');
    expect(harness.getLastEvent()?.title).toBe('对3号用解药？');
    await harness.pressLastPrimary();
    expect(mock.dispatch.mock.calls[0]?.[0]).toEqual({
      type: 'werewolf.step.submit',
      gameSequence: state.gameSequence,
      submission: {
        stepId: 'witchAction',
        serial: state.nightState?.slice.current?.serial,
        actionKey: 'antidote',
      },
    });
    const result = await getDispatchOutcome(mock, 0);
    expect(result.kind).toBe('committed');
    if (result.kind === 'committed') {
      expect(result.outcome.kind).toBe('success');
      expect(result.snapshot.state).not.toHaveProperty('nightState');
      expect(mock.state.nightState?.facts.deathEffects).toContainEqual(
        expect.objectContaining({ kind: 'protect', target: 2 }),
      );
    }
  });

  it.each([false, true])(
    'shows the self-attack and applies the self-save rule when enabled=%s',
    async (witchCanSelfHeal) => {
      const { mock, view } = await mountBoardNightState(witchState(9, witchCanSelfHeal), 9);
      expect(harness.events()).toEqual([]);
      const message = view.getByTestId(TESTIDS.roomActionZone);
      expect(message).toHaveTextContent(/今晚遇袭.*10号/);
      if (witchCanSelfHeal) expect(message).not.toHaveTextContent('不允许自救');
      else expect(message).toHaveTextContent('本局不可自救');
      await pressStepAction(view, 'antidote');
      if (!witchCanSelfHeal) {
        const save = view.getByTestId(TESTIDS.stepInteractionButton('antidote'));
        expect(save).toHaveAttribute('aria-disabled', 'true');
        expect(view.getByTestId(TESTIDS.roomActionZone)).toHaveTextContent('本局规则不允许自救');
        expect(mock.dispatch).not.toHaveBeenCalled();
      } else {
        expect(harness.getLastEvent()?.title).toBe('对10号用解药？');
        await harness.pressLastPrimary();
        const result = await getDispatchOutcome(mock, 0);
        expect(result.kind).toBe('committed');
        if (result.kind === 'committed') expect(result.outcome.kind).toBe('success');
      }
    },
  );
});
