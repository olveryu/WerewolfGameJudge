/**
 * Night step stances (UI hierarchy plan A2): each action declares, where it is defined, whether it
 * commits to the step or declines it; the action zone draws its weight from that declaration by
 * lookup. These are the steps whose screens the plan pins: the witch keeps her antidote as the
 * filled key (用户 2026-12-04 03:17), the wolves' abstention is a decline, the seer commits.
 */
import { WEREWOLF_STEP_DEFINITIONS } from '../roles/nightPlan';

function stancesOf(stepId: string): ReadonlyArray<readonly [string, string]> {
  const step = WEREWOLF_STEP_DEFINITIONS[stepId];
  if (step === undefined) throw new Error(`No step ${stepId}`);
  return step.actions.map((action) => [action.key, action.stance] as const);
}

describe('Werewolf night step stances', () => {
  it('declares both of the witch’s potions as committing to her step', () => {
    expect(stancesOf('witchAction')).toEqual([
      ['antidote', 'commit'],
      ['poison', 'commit'],
    ]);
  });

  it('declares the wolves’ kill as committing and abstaining or withdrawing as declining', () => {
    expect(stancesOf('wolfKill')).toEqual([
      ['wolfKill', 'commit'],
      ['wolfKillAbstain', 'decline'],
      ['wolfKillWithdraw', 'decline'],
    ]);
  });

  it('declares the seer’s check as committing', () => {
    expect(stancesOf('seerCheck')).toEqual([['seerCheck', 'commit']]);
  });
});
