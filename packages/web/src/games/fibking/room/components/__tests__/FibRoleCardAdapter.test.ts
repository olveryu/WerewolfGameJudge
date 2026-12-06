/**
 * FibRoleCardAdapter — BoardInfo 角色介绍（批：BoardInfo 角色预览）。
 * 介绍只含种类级信息（名称/立绘/角色说明），绝不带本轮词语与释义，
 * 且与身份卡的角色说明共用同一文案来源。
 */
import type { FibRoundView } from '@game-judge/game-engine/games/fibking/public';

import type { DescriptionField } from '@/features/room/model/DescriptionField';

import { FIB_REVEAL_BACKGROUND, getRevealCardPortrait } from '../../../assets/revealArt';
import { getRolePortrait } from '../../../assets/roleAvatars';
import {
  getFibRoleInstruction,
  isFibRole,
  toFibIdentityReveal,
  toFibRoleIntro,
} from '../FibRoleCardAdapter';

function previewFields(role: 'guesser' | 'honest' | 'fibber'): readonly DescriptionField[] {
  return toFibRoleIntro(role).role.description;
}

describe('toFibRoleIntro', () => {
  it('builds the kind-level introduction for all three roles', () => {
    expect(toFibRoleIntro('guesser')).toEqual({
      role: {
        name: '大聪明',
        description: [
          {
            label: '角色说明',
            content: '听取其他玩家的描述，找出真实释义。',
            icon: 'information-circle-outline',
          },
        ],
      },
      background: FIB_REVEAL_BACKGROUND,
      face: { kind: 'role', portrait: getRolePortrait('guesser'), details: [], news: null },
    });
    expect(toFibRoleIntro('honest')).toEqual({
      role: {
        name: '老实人',
        description: [
          {
            label: '角色说明',
            content: '用自己的话描述真实释义，不能直接念出答案。',
            icon: 'information-circle-outline',
          },
        ],
      },
      background: FIB_REVEAL_BACKGROUND,
      face: { kind: 'role', portrait: getRolePortrait('honest'), details: [], news: null },
    });
    expect(toFibRoleIntro('fibber')).toEqual({
      role: {
        name: '瞎掰王',
        description: [
          {
            label: '角色说明',
            content: '编出可信的释义，让大聪明难以分辨。',
            icon: 'information-circle-outline',
          },
        ],
      },
      background: FIB_REVEAL_BACKGROUND,
      face: { kind: 'role', portrait: getRolePortrait('fibber'), details: [], news: null },
    });
  });

  it('never leaks round word or definition fields into the preview', () => {
    for (const role of ['guesser', 'honest', 'fibber'] as const) {
      expect(previewFields(role).map((field) => field.label)).toEqual(['角色说明']);
    }
  });

  it('shares the instruction copy with the identity card source', () => {
    for (const role of ['guesser', 'honest', 'fibber'] as const) {
      expect(previewFields(role)[0]?.content).toBe(getFibRoleInstruction(role));
    }
  });
});

describe('isFibRole', () => {
  it('accepts the three role ids and rejects anything else', () => {
    expect(isFibRole('guesser')).toBe(true);
    expect(isFibRole('honest')).toBe(true);
    expect(isFibRole('fibber')).toBe(true);
    expect(isFibRole('werewolf')).toBe(false);
    expect(isFibRole('')).toBe(false);
  });
});

describe('toFibIdentityReveal portrait', () => {
  it.each(['guesser', 'honest', 'fibber'] as const)(
    'deals %s its 1024px portrait; the preview keeps 512px',
    (viewerRole) => {
      const view: Extract<FibRoundView, { phase: 'ongoing' }> = {
        phase: 'ongoing',
        roundId: 'round-1',
        viewerSeat: 0,
        viewerRole,
        word: '山谷',
        definition: null,
        guesserSeat: 0,
        honestSeat: null,
        guesses: [],
      };
      const { face } = toFibIdentityReveal(view);
      if (face.kind !== 'role') throw new Error(`Expected a role face for ${viewerRole}`);
      expect(face.portrait).toEqual(getRevealCardPortrait(viewerRole));
      expect(face.portrait.url).not.toBe(getRolePortrait(viewerRole).url);
      const intro = toFibRoleIntro(viewerRole).face;
      if (intro.kind !== 'role') throw new Error(`Expected a role face for ${viewerRole}`);
      expect(intro.portrait).toEqual(getRolePortrait(viewerRole));
    },
  );
});
