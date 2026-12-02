/**
 * Night step portraits: every Werewolf step is shown to its actor as the role that owns it,
 * under that role's disguise, and a board preloads every portrait its night can show.
 */
import { getAllRoleIds, getWerewolfShownRoleId, type RoleId } from '../roles/catalog';
import {
  getWerewolfBoardPortraitRoleIds,
  getWerewolfStepOwnerRoleId,
  WEREWOLF_STEP_DEFINITIONS,
  type WerewolfRoleStep,
} from '../roles/nightPlan';

/** The portrait ignores its context: a step is shown as its owner whoever acts it. */
const ANY_CONTEXT = {} as Parameters<WerewolfRoleStep['portrait']>[0];

function portraitOf(stepId: string): string {
  const step = WEREWOLF_STEP_DEFINITIONS[stepId];
  if (step === undefined) throw new Error(`No step ${stepId}`);
  return step.portrait(ANY_CONTEXT);
}

/** The approved table (plan v2 §2.6): step id → the role its actor sees. */
const EXPECTED_PORTRAITS: Readonly<Record<string, string>> = {
  thiefChoose: 'thief',
  treasureMasterChoose: 'treasureMaster',
  cupidChooseLovers: 'cupid',
  cupidLoversReveal: 'cupid',
  magicianSwap: 'magician',
  slackerChooseIdol: 'slacker',
  wildChildChooseIdol: 'wildChild',
  shadowChooseMimic: 'shadow',
  avengerConfirm: 'avenger',
  eclipseWolfQueenShelter: 'eclipseWolfQueen',
  nightmareBlock: 'nightmare',
  dreamcatcherDream: 'dreamcatcher',
  guardProtect: 'guard',
  silenceElderSilence: 'silenceElder',
  votebanElderBan: 'votebanElder',
  crowCurse: 'crow',
  wolfGirlConfess: 'wolfGirl',
  wolfGirlConfessReveal: 'wolfGirl',
  wolfKill: 'wolf',
  scarletWolfKingMark: 'scarletWolfKing',
  seedWolfInfect: 'seedWolf',
  seedWolfInfectReveal: 'seedWolf',
  wolfQueenCharm: 'wolfQueen',
  hiddenWolfReveal: 'hiddenWolf',
  witchAction: 'witch',
  poisonerPoison: 'poisoner',
  hunterConfirm: 'hunter',
  darkWolfKingConfirm: 'darkWolfKing',
  wolfRobotLearn: 'wolfRobot',
  seerCheck: 'seer',
  mirrorSeerCheck: 'seer',
  drunkSeerCheck: 'seer',
  wolfWitchCheck: 'wolfWitch',
  gargoyleCheck: 'gargoyle',
  pureWhiteCheck: 'pureWhite',
  psychicCheck: 'psychic',
  awakenedGargoyleConvert: 'awakenedGargoyle',
  awakenedGargoyleConvertReveal: 'awakenedGargoyle',
  piperHypnotize: 'piper',
  piperHypnotizedReveal: 'piper',
};

describe('Werewolf night step portraits', () => {
  it('shows every step as its owner under the owner’s disguise', () => {
    const allRoles = getAllRoleIds();
    for (const stepId of Object.keys(WEREWOLF_STEP_DEFINITIONS)) {
      const owner = getWerewolfStepOwnerRoleId(allRoles, stepId);
      if (owner === null) throw new Error(`Step ${stepId} has no owner`);
      expect({ stepId, portrait: portraitOf(stepId) }).toEqual({
        stepId,
        portrait: getWerewolfShownRoleId(owner),
      });
    }
  });

  it('matches the approved table for all 40 steps', () => {
    expect(Object.keys(WEREWOLF_STEP_DEFINITIONS).sort()).toEqual(
      Object.keys(EXPECTED_PORTRAITS).sort(),
    );
    for (const [stepId, portrait] of Object.entries(EXPECTED_PORTRAITS)) {
      expect({ stepId, portrait: portraitOf(stepId) }).toEqual({ stepId, portrait });
    }
  });

  it('shows the disguised seers as the seer', () => {
    expect(portraitOf('drunkSeerCheck')).toBe('seer');
    expect(portraitOf('mirrorSeerCheck')).toBe('seer');
  });

  it('fails fast on a role no card has', () => {
    expect(() => getWerewolfShownRoleId('noSuchRole')).toThrow();
  });
});

describe('Werewolf board portraits', () => {
  it('preloads the wolf attack’s wolf on a board with wolf voters but no plain wolf', () => {
    const board: readonly RoleId[] = ['nightmare', 'seer', 'villager'];
    expect(board).not.toContain('wolf');
    expect(getWerewolfBoardPortraitRoleIds(board)).toContain('wolf');
  });

  it('preloads the seer a drunk seer is shown as, and keeps the card itself', () => {
    const portraits = getWerewolfBoardPortraitRoleIds(['drunkSeer', 'wolf', 'villager']);
    expect(portraits).toEqual(expect.arrayContaining(['drunkSeer', 'seer', 'wolf', 'villager']));
  });

  it('lists each portrait once', () => {
    const portraits = getWerewolfBoardPortraitRoleIds(['wolf', 'wolf', 'seer', 'mirrorSeer']);
    expect(new Set(portraits).size).toBe(portraits.length);
  });
});
