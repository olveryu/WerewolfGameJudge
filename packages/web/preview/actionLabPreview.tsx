/** Registers the room action comparison with the preview host: scenarios as phases, variants as viewers. */
import { type ComponentType, createElement } from 'react';

import { AlertHostSlot } from '@/components/AlertHostSlot';

import { HandVariant } from './actionLab/HandVariant';
import { OctoberVariant } from './actionLab/OctoberVariant';
import { getLabScenario, type LabScenario, labScenarios } from './actionLab/scenarios';
import { SeatFirstVariant } from './actionLab/SeatFirstVariant';
import { TakeoverVariant } from './actionLab/TakeoverVariant';
import { type LabSession, useLabSession } from './actionLab/useLabSession';
import { ZoneVariant } from './actionLab/ZoneVariant';
import type { PreviewGame } from './previewGames';

interface LabVariant {
  readonly id: string;
  readonly label: string;
  readonly Variant: ComponentType<{ readonly session: LabSession }>;
}

const variants: readonly LabVariant[] = [
  { id: 'hand', label: 'A 现行手牌', Variant: HandVariant },
  { id: 'october', label: 'B 10 月版', Variant: OctoberVariant },
  { id: 'zone', label: 'C 行动区', Variant: ZoneVariant },
  { id: 'takeover', label: 'D 轮到你接管', Variant: TakeoverVariant },
  { id: 'seat-first', label: 'E 点座位出操作', Variant: SeatFirstVariant },
];

function LabPlay({
  scenario,
  variant,
}: {
  readonly scenario: LabScenario;
  readonly variant: LabVariant;
}) {
  const session = useLabSession(scenario);
  return createElement(variant.Variant, { session });
}

function ActionLabScreen({ phase, viewer }: { readonly phase: string; readonly viewer: string }) {
  const variant = variants.find((candidate) => candidate.id === viewer);
  if (variant === undefined) throw new Error(`Unknown action lab variant: ${viewer}`);
  return (
    <>
      <LabPlay scenario={getLabScenario(phase)} variant={variant} />
      <AlertHostSlot />
    </>
  );
}

/** Five ways to act in a room, played side by side over the same fictional step. */
export const actionLabPreview: PreviewGame = {
  id: 'action-lab',
  label: '房间操作方案对比',
  phases: labScenarios.map(({ id, label }) => ({ id, label })),
  viewers: () => variants.map(({ id, label }) => ({ id, label })),
  supportsPopulation: false,
  compareViewers: true,
  Screen: ActionLabScreen,
};
