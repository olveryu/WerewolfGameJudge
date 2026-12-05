/**
 * FibRoleCardAdapter - 把瞎掰王的身份交给共享身份卡：本人开牌、BoardInfo 角色介绍、公开视图。
 *
 * 可见性由服务端裁剪（FibRoundView 已按 viewer 权限给/不给 definition），
 * 本 adapter 只做展示映射，不做权限判断：
 * - 身份全部显示（产品裁决）：大聪明/老实人/瞎掰王、观战、已结束公开结果。
 * - 身份卡不按阵营着色；没有立绘的公开视图（观战、已结束无角色）是字形卡。
 */
import type { FibRole, FibRoundView } from '@game-judge/game-engine/games/fibking/public';

import type {
  IdentityIntroContent,
  IdentityRevealContent,
  RevealTextDetail,
} from '@/features/room/components/identityReveal/IdentityRevealDialog';
import type { DescriptionField } from '@/features/room/model/RevealRoleData';
import { formatRoomSeat } from '@/features/room/model/RoomSeatDataSource';
import { TESTIDS } from '@/testids';

import {
  FIB_REVEAL_BACKGROUND,
  getRevealArt,
  getRevealCardPortrait,
} from '../../assets/revealArt';
import { getRolePortrait } from '../../assets/roleAvatars';
import { FIB_DEFINITION_LABELS, getFibRoleName } from '../fibRoomAdapter';
import { formatFibWordPinyin } from '../formatFibWordPinyin';

/** 按身份种类的说明（与轮次无关）：身份卡与 BoardInfo 角色预览共用同一文案。 */
export function getFibRoleInstruction(role: FibRole): string {
  switch (role) {
    case 'guesser':
      return '听取其他玩家的描述，找出真实释义。';
    case 'honest':
      return '用自己的话描述真实释义，不能直接念出答案。';
    case 'fibber':
      return '编出可信的释义，让大聪明难以分辨。';
  }
}

function getRoleInstruction(view: FibRoundView): string {
  if (view.phase === 'ended') return '本轮身份与真实释义已经公开。';
  if (view.viewerRole === null) {
    return view.phase === 'viewing'
      ? '观战时可以查看本轮词语；真实释义将在公布答案时揭晓。'
      : '观战时可以查看本轮词语和真实释义。';
  }
  return getFibRoleInstruction(view.viewerRole);
}

/** BoardInfo 角色行回传的是字符串 id；判断是否为合法的瞎掰王身份种类。 */
export function isFibRole(roleId: string): roleId is FibRole {
  return roleId === 'guesser' || roleId === 'honest' || roleId === 'fibber';
}

/**
 * BoardInfo 角色介绍：只有种类名、立绘与角色说明——不含本轮词语/释义，
 * 不触发身份查看协议（介绍不播动画、不落查看记录，与阿瓦隆一致）。
 */
export function toFibRoleIntro(role: FibRole): IdentityIntroContent {
  return {
    role: {
      name: getFibRoleName(role),
      description: [
        {
          label: '角色说明',
          content: getFibRoleInstruction(role),
          icon: 'information-circle-outline',
        },
      ],
    },
    background: FIB_REVEAL_BACKGROUND,
    face: { kind: 'role', portrait: getRolePortrait(role), details: [], news: null },
  };
}

/** 本轮的说明与公开信息；本轮词语在左栏（开牌与公开视图都是），技能框里不再重复。 */
function toFibRoundFields(view: FibRoundView): readonly DescriptionField[] {
  const fields: DescriptionField[] = [
    { label: '角色说明', content: getRoleInstruction(view), icon: 'information-circle-outline' },
  ];
  const wordPinyin = formatFibWordPinyin(view.word);
  if (wordPinyin !== null) {
    fields.push({
      label: '拼音',
      content: wordPinyin,
      icon: 'language-outline',
      contentTestID: TESTIDS.fibIdentityPinyin,
    });
  }
  if (view.definition !== null) {
    fields.push({
      label: FIB_DEFINITION_LABELS.coreMeaning,
      content: view.definition.coreMeaning,
      icon: 'bulb-outline',
      testID: TESTIDS.fibIdentityDefinition,
      contentTestID: TESTIDS.fibIdentityCoreMeaning,
    });
    fields.push({
      label: FIB_DEFINITION_LABELS.usageNote,
      content: view.definition.usageNote,
      icon: 'help-circle-outline',
      contentTestID: TESTIDS.fibIdentityUsageNote,
    });
  }
  const assignments = [`${formatRoomSeat(view.guesserSeat)} · 大聪明`];
  if (view.honestSeat !== null) {
    assignments.push(`${formatRoomSeat(view.honestSeat)} · 老实人`);
    assignments.push('其余座位 · 瞎掰王');
  }
  fields.push({ label: '公开身份', content: assignments.join('；'), icon: 'people-outline' });
  return fields;
}

function roundWord(view: FibRoundView, emphasis: RevealTextDetail['emphasis']): RevealTextDetail {
  return {
    kind: 'text',
    label: '本轮词语',
    value: view.word,
    valueTestId: TESTIDS.fibIdentityWord,
    emphasis,
  };
}

/**
 * 公开视图（身份卡的角色介绍入口）：观战者的「观战视角」与结束阶段的「公开结果」。不是本人开牌，
 * 没有线稿。本轮词语大字领起左栏；观战（与结束时未入座）是字形卡，结束阶段的在座玩家仍带着
 * 自己的立绘与身份。
 */
/** The glyph card's one character: the view name's first, as the toolbox derives its glyph. */
function firstCharacter(name: string): string {
  const glyph = Array.from(name)[0];
  if (glyph === undefined) throw new Error('[FAIL-FAST] FibKing public view has an empty name');
  return glyph;
}

export function toFibPublicView(view: FibRoundView): IdentityIntroContent {
  const isEnded = view.phase === 'ended';
  const role = view.viewerRole;
  if (!isEnded && role !== null) {
    throw new Error('[FAIL-FAST] FibKing public view is for spectators and the ended round');
  }
  const name = isEnded ? '公开结果' : '观战视角';
  const news = roundWord(view, 'word');
  return {
    role: { name, description: toFibRoundFields(view) },
    background: FIB_REVEAL_BACKGROUND,
    face:
      role === null
        ? { kind: 'glyph', glyph: firstCharacter(name), plate: { kind: 'name' }, news, details: [] }
        : {
            kind: 'role',
            portrait: getRolePortrait(role),
            details: [
              {
                kind: 'text',
                label: '身份',
                value: getFibRoleName(role),
                valueTestId: null,
                emphasis: 'plain',
              },
            ],
            news,
          },
  };
}

/**
 * 本人开牌：在座玩家的身份、线稿与卡内场景，左栏是本轮词语。开牌只从进行中的一轮打开；
 * 开着时本轮结束，卡照旧显示自己的身份直到收起。
 */
export function toFibIdentityReveal(view: FibRoundView): IdentityRevealContent {
  const role = view.viewerRole;
  if (role === null) {
    throw new Error('[FAIL-FAST] FibKing identity reveal needs a seated viewer');
  }
  const portrait = getRevealCardPortrait(role);
  return {
    role: { name: getFibRoleName(role), description: toFibRoundFields(view) },
    art: getRevealArt(role),
    face: {
      kind: 'role',
      portrait,
      details: [],
      // The plate names the role; the word is the round's news, so the dialog announces it.
      news: roundWord(view, 'plain'),
    },
  };
}
