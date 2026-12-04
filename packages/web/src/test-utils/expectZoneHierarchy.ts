/**
 * Cross-game property check for the action zone's hierarchy: whatever a game projects for a
 * viewer, the zone draws at most one filled (primary) key. The zone itself does not count keys at
 * runtime (a look rule must not crash a room); each game's GuidanceMatrix test runs this on every
 * cell instead, so a game that declares two awaited actions at once fails in CI.
 */
import { expect } from 'vitest';

import { buildRoomActionZone } from '@/features/room/model/RoomActionZone';
import type { RoomShellModel } from '@/features/room/model/RoomShellModel';

type ZoneShellModel = Pick<
  RoomShellModel,
  | 'gameType'
  | 'phase'
  | 'step'
  | 'isSubmitting'
  | 'pendingActionKey'
  | 'playerActions'
  | 'hostManagement'
>;

/** The zone the shell would show for `model` with no interaction in progress. */
export function expectZoneHierarchy(model: ZoneShellModel, label: string): void {
  const zone = buildRoomActionZone({
    gameType: model.gameType,
    phase: model.phase,
    stepId: model.step,
    isHidden: false,
    isSubmitting: model.isSubmitting,
    pendingActionKey: model.pendingActionKey,
    playerActions: model.playerActions,
    hostManagement: model.hostManagement,
    interaction: null,
    step: null,
    seatHint: null,
  });
  if (zone.kind !== 'choices') return;
  const primaries = zone.sections.flatMap((section) =>
    section.keys.filter((key) => key.role === 'primary').map((key) => key.label),
  );
  expect(
    primaries.length,
    `${label}: filled keys ${JSON.stringify(primaries)}`,
  ).toBeLessThanOrEqual(1);
}
