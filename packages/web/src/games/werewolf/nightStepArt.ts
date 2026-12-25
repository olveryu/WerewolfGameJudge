import { isNightStepId, type NightStepId } from '@game-judge/game-engine/games/werewolf/public';

import type { ActionDrawing } from '@/components/ActionArt';

const STEP_ART: Record<NightStepId, ActionDrawing> = {
  thiefChoose: 'cards',
  treasureMasterChoose: 'cards',
  cupidChooseLovers: 'heart',
  cupidLoversReveal: 'heart',
  magicianSwap: 'cards',
  slackerChooseIdol: 'seal',
  wildChildChooseIdol: 'vines',
  shadowChooseMimic: 'mask',
  avengerConfirm: 'sword',
  eclipseWolfQueenShelter: 'moon',
  nightmareBlock: 'lock',
  dreamcatcherDream: 'moon',
  guardProtect: 'shield',
  silenceElderSilence: 'hush',
  votebanElderBan: 'ballot',
  crowCurse: 'raven',
  wolfGirlConfess: 'heart',
  wolfKill: 'claw',
  scarletWolfKingMark: 'target',
  seedWolfInfect: 'vines',
  wolfQueenCharm: 'heart',
  hiddenWolfReveal: 'eye',
  witchAction: 'poison',
  poisonerPoison: 'poison',
  hunterConfirm: 'weapon',
  darkWolfKingConfirm: 'weapon',
  wolfRobotLearn: 'robot',
  seerCheck: 'orb',
  mirrorSeerCheck: 'orb',
  drunkSeerCheck: 'orb',
  wolfWitchCheck: 'lens',
  gargoyleCheck: 'lens',
  pureWhiteCheck: 'eye',
  psychicCheck: 'lens',
  awakenedGargoyleConvert: 'mask',
  piperHypnotize: 'flute',
  piperHypnotizedReveal: 'flute',
  awakenedGargoyleConvertReveal: 'mask',
  seedWolfInfectReveal: 'vines',
  wolfGirlConfessReveal: 'heart',
};

/** One illustration per narrated step, shared by the action zone and night report. */
export function nightStepArt(stepId: string) {
  if (!isNightStepId(stepId)) throw new Error(`[FAIL-FAST] Unknown night step: ${stepId}`);
  const sharedReveal =
    stepId === 'cupidLoversReveal' ||
    stepId === 'piperHypnotizedReveal' ||
    stepId === 'awakenedGargoyleConvertReveal' ||
    stepId === 'seedWolfInfectReveal' ||
    stepId === 'wolfGirlConfessReveal';
  return { stepId, drawing: STEP_ART[stepId], sharedReveal };
}
