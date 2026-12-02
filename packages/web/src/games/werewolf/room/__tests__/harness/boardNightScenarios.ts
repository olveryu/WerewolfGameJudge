import type { GameState } from '@game-judge/game-engine/games/werewolf/public';
import { waitFor } from '@testing-library/react';

import { TESTIDS } from '@/testids';

import {
  click,
  createWerewolfRoomMockFromState,
  getDispatchOutcome,
  mountWerewolfRoom,
  tapSeat,
} from './boardTestUtils';
import type { BoardNightScenario } from './engineNight';
import { recordAlerts, RoomScreenTestHarness } from './RoomScreenTestHarness';

/** Mount an engine snapshot and pass the host's normal re-entry gate when present. */
export async function mountBoardNightState(state: GameState, seat: number) {
  const mock = createWerewolfRoomMockFromState(state, seat);
  const view = await mountWerewolfRoom(mock);
  const resume = view.queryByRole('button', { name: '继续游戏' });
  if (resume !== null) await click(resume);
  return { mock, view };
}

/**
 * Press a step action's key in the action zone. A step's only seat action has no key: its seats
 * are live as soon as the step is the viewer's, so there is nothing to press.
 */
export async function pressStepAction(
  view: Awaited<ReturnType<typeof mountWerewolfRoom>>,
  actionKey: string,
): Promise<void> {
  const key = view.queryByTestId(TESTIDS.stepInteractionButton(actionKey));
  if (key !== null) {
    await click(key);
    return;
  }
  expect(view.getByTestId(TESTIDS.roomActionZone)).toHaveAttribute(
    'data-zone-state',
    expect.stringMatching(/^(choices|selecting)$/),
  );
}

async function selectActionInput(
  view: Awaited<ReturnType<typeof mountWerewolfRoom>>,
  scenario: BoardNightScenario,
): Promise<void> {
  const { action, submission } = scenario;
  if (action === null) return;
  await pressStepAction(view, action.key);
  if (action.kind === 'pickSeats') {
    const seats = submission.seats;
    if (seats === undefined) throw new Error('[TEST] Seat action has no chosen seats');
    for (const [index, seat] of seats.entries()) {
      await tapSeat(view, seat);
      expect(view.getByTestId(TESTIDS.seatTilePressable(seat))).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      if (index + 1 < action.min) {
        expect(view.getByTestId(TESTIDS.roomActionZone)).not.toHaveAttribute(
          'data-zone-state',
          'confirm',
        );
      }
    }
    // Fewer seats than the action allows: the player ends the selection themselves.
    if (seats.length < action.max) {
      await click(view.getByTestId(TESTIDS.roomActionZoneConfirm));
    }
  } else if (action.kind === 'pickCard') {
    if (submission.cardIndex === undefined) throw new Error('[TEST] Card action has no card');
    await click(await view.findByTestId(TESTIDS.stepCardOption(submission.cardIndex)));
    await click(await view.findByTestId(TESTIDS.stepCardConfirm));
  }
}

/** Exercise an action through the production screen and require a real engine commit. */
export async function assertBoardNightScenario(scenario: BoardNightScenario): Promise<void> {
  const harness = new RoomScreenTestHarness();
  const detach = recordAlerts(harness);
  try {
    const { mock, view } = await mountBoardNightState(scenario.state, scenario.viewerSeat);
    await selectActionInput(view, scenario);
    // A picked card is confirmed inside its sheet; everything else is answered in the action zone.
    if (scenario.action?.kind !== 'pickCard') {
      await waitFor(() => expect(harness.getLastEvent()).not.toBeNull());
    }
    if (scenario.action?.kind === 'view') {
      await harness.pressLastPrimary();
      await waitFor(() =>
        expect(harness.getLastEvent()?.title).toBe(
          scenario.action?.kind === 'view' ? (scenario.action.content?.title ?? null) : null,
        ),
      );
    } else if (scenario.action === null) {
      expect(harness.getLastEvent()?.title).toBe(scenario.presentation.pendingResult?.title);
    }
    if (scenario.action?.kind !== 'pickCard') await harness.pressLastPrimary();
    await waitFor(() =>
      expect(mock.dispatch).toHaveBeenCalledWith(
        {
          type: 'werewolf.step.submit',
          gameSequence: scenario.state.gameSequence,
          submission: scenario.submission,
        },
        expect.anything(),
      ),
    );
    const callIndex = mock.dispatch.mock.calls.findIndex(
      ([command]) => command.type === 'werewolf.step.submit',
    );
    const result = await getDispatchOutcome(mock, callIndex);
    expect(result.kind).toBe('committed');
    if (result.kind === 'committed') expect(result.outcome.kind).toBe('success');
    view.unmount();
  } finally {
    detach();
  }
}
