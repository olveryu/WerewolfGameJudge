import { describe, expect, it } from 'vitest';

import { toRoleDescriptionFields } from '@/features/room/model/roleDescriptionFields';

import { getRevealArt, getRevealCardPortrait } from '../../assets/revealArt';
import { getRolePortrait } from '../../assets/roleAvatars';
import {
  getSecrethitlerIdentityName,
  SECRETHITLER_ROLE_DETAILS,
  toSecrethitlerIdentityReveal,
  toSecrethitlerRoleIntro,
} from '../SecrethitlerRoleCardAdapter';

describe('Secret Hitler role presentation', () => {
  it('uses the same role names and first-night guidance for role cards and the rules screen', () => {
    expect(SECRETHITLER_ROLE_DETAILS.map((role) => role.id)).toEqual([
      'liberal',
      'fascist',
      'hitler',
    ]);

    for (const role of SECRETHITLER_ROLE_DETAILS) {
      expect(getSecrethitlerIdentityName(role.id)).toBe(role.name);
      const intro = toSecrethitlerRoleIntro(role.id);
      expect(intro.role).toEqual({ name: role.name, description: role.description });
      expect(intro.background).toBe(getRevealArt(role.id).background);
      // The introduction is the own reveal's card in the same scene, without the line art and
      // with the 512px portrait (the reveal card alone ships the 1024px set).
      expect(intro.face).toEqual({
        ...toSecrethitlerIdentityReveal(role.id).face,
        portrait: getRolePortrait(role.id),
      });
      expect(role.guideDescription).not.toBe('');
    }
  });

  it('introduces every role through the shared section table, the win condition first', () => {
    const copy = [
      ['施行 5 张自由派政策，或处决希特勒。', '只知道自己的身份，不会获知其他玩家的身份。'],
      [
        '施行 6 张法西斯政策，或让希特勒在法西斯政策达到 3 张后当选总理。',
        '互认范围由人数决定；应用会私下显示获准知道的法西斯阵营座位。',
      ],
      [
        '施行 6 张法西斯政策，或在法西斯政策达到 3 张后当选总理。',
        '5–6 人局能识别普通法西斯；7–10 人局不会获知其他法西斯玩家身份。',
      ],
    ];
    expect(SECRETHITLER_ROLE_DETAILS.map((role) => role.description)).toEqual(
      copy.map(([win, night]) => [
        { label: '胜利条件', content: win, icon: 'trophy-outline', tone: 'success' },
        { label: '首夜信息', content: night, icon: 'moon-outline', tone: 'default' },
      ]),
    );
    for (const role of SECRETHITLER_ROLE_DETAILS) {
      expect(role.description).toEqual(toRoleDescriptionFields(role.sections));
      expect(toSecrethitlerIdentityReveal(role.id).role.description).toBe(role.description);
    }
  });

  it('names the faction beside the reveal card for Hitler only, as each role declares', () => {
    expect(
      SECRETHITLER_ROLE_DETAILS.map((role) => [role.id, role.revealsFactionRow] as const),
    ).toEqual([
      ['liberal', false],
      ['fascist', false],
      ['hitler', true],
    ]);
    const details = (identity: string) => {
      const { face } = toSecrethitlerIdentityReveal(identity);
      if (face.kind !== 'role') throw new Error(`Expected a role face for ${identity}`);
      return face.details;
    };
    expect(details('liberal')).toEqual([]);
    expect(details('fascist')).toEqual([]);
    expect(details('hitler')).toEqual([
      { kind: 'text', label: '阵营', value: '法西斯阵营', valueTestId: null, emphasis: 'plain' },
    ]);
  });

  it('deals each role card its 1024px portrait; the introduction keeps 512px', () => {
    for (const role of SECRETHITLER_ROLE_DETAILS) {
      const { face } = toSecrethitlerIdentityReveal(role.id);
      if (face.kind !== 'role') throw new Error(`Expected a role face for ${role.id}`);
      expect(face.portrait).toEqual(getRevealCardPortrait(role.id));
      expect(face.portrait.url).not.toBe(getRolePortrait(role.id).url);
      expect(toSecrethitlerRoleIntro(role.id).face).toMatchObject({
        portrait: getRolePortrait(role.id),
      });
    }
  });

  it('fails fast for an identity without localized copy', () => {
    expect(() => toSecrethitlerRoleIntro('unknown')).toThrow(
      '[FAIL-FAST] Unknown Secret Hitler identity: unknown',
    );
  });
});
