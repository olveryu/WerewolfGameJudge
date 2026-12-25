/**
 * UndercoverRoleCardAdapter - 把卧底身份交给共享身份卡：本人词卡开牌，与 BoardInfo 的角色介绍。
 *
 * 介绍是公开信息：名称、立绘、角色说明与胜利条件。这两句只写在这里（`UNDERCOVER_ROLE_DESCRIPTIONS`），
 * 规则数据（undercover/rules.ts）的身份与获胜条件条目读同一份。身份卡不按阵营着色（防偷看），介绍也一样。
 */
import {
  UNDERCOVER_BLANK_WIN_TOTAL_SURVIVORS,
  UNDERCOVER_ROLE_NAMES,
  type UndercoverRole,
  type UndercoverWordCard,
} from '@game-judge/game-engine/games/undercover/public';

import type {
  IdentityRevealContent,
  IdentityRevealRole,
  PortraitIntroContent,
} from '@/features/room/components/identityReveal/IdentityRevealDialog';
import { toRoleDescriptionFields } from '@/features/room/model/roleDescriptionFields';

import { getRevealArt } from '../../assets/revealArt';
import { getRolePortrait } from '../../assets/roleAvatars';

/** 角色说明与胜利条件：身份介绍卡与规则页（三个身份、获胜条件）共用的唯一一份。 */
export const UNDERCOVER_ROLE_DESCRIPTIONS: Readonly<
  Record<UndercoverRole, { readonly instruction: string; readonly winCondition: string }>
> = {
  civilian: {
    instruction: '与其他平民拿到相同的词，词卡不显示所属阵营。找出拿到不同词语的玩家。',
    winCondition: '没有存活白板，且卧底全部出局。',
  },
  undercover: {
    instruction: '拿到与平民相关但不同的词，词卡同样不显示所属阵营。通过描述判断局势，避免被投出。',
    winCondition: '没有存活白板，且存活卧底人数不少于存活平民人数。',
  },
  blank: {
    instruction: '没有词语，但知道自己是白板。根据其他人的描述寻找线索，争取留到最后。',
    winCondition: `白板存活且场上只剩 ${UNDERCOVER_BLANK_WIN_TOTAL_SURVIVORS} 人时，白板独赢。白板仍在且超过 ${UNDERCOVER_BLANK_WIN_TOTAL_SURVIVORS} 人时，继续游戏。`,
  },
};

/** BoardInfo 角色行回传的是字符串 id；判断是否为合法的卧底身份种类。 */
export function isUndercoverRole(roleId: string): roleId is UndercoverRole {
  return roleId === 'civilian' || roleId === 'undercover' || roleId === 'blank';
}

/**
 * BoardInfo 角色介绍：只有种类级公开信息——不含本局词语，
 * 不触发身份查看协议（介绍不播动画、不落确认记录，与阿瓦隆/瞎掰王一致）。
 */
export function toUndercoverRoleIntro(role: UndercoverRole): PortraitIntroContent {
  const description = UNDERCOVER_ROLE_DESCRIPTIONS[role];
  return {
    role: {
      name: UNDERCOVER_ROLE_NAMES[role],
      description: [
        {
          label: '角色说明',
          content: description.instruction,
        },
        // 胜利条件节的标签与色调只来自共享字段表，不在这里抄第二份。
        ...toRoleDescriptionFields({ winCondition: description.winCondition }),
      ],
    },
    background: getRevealArt().background,
    face: { kind: 'role', portrait: getRolePortrait(role), details: [], news: null },
  };
}

/**
 * 本人词卡的「玩法」：平民与卧底共用一份（他们不知道自己是哪边，卡上一个字都不能不同），
 * 不放胜利条件（两边不同，放上去就等于告诉玩家自己是哪边）。白板知道自己是白板，拆自规则页原文。
 */
const UNDERCOVER_UNKNOWN_PLAY: IdentityRevealRole = {
  name: '你的词',
  description: [
    {
      label: '玩法',
      drawing: 'speech',
      content:
        '你不知道自己是平民还是卧底；轮流描述你的词，别直接说出来；听大家的描述，找出词和你不一样的人',
    },
  ],
};

const UNDERCOVER_BLANK_PLAY: IdentityRevealRole = {
  name: '你是白板',
  description: [
    {
      label: '玩法',
      drawing: 'speech',
      content: '没有词语，但知道自己是白板；根据其他人的描述寻找线索；争取留到最后',
    },
  ],
};

/**
 * 本人词卡开牌：平民与卧底同一张卡、同一线稿与场景，只有词不同；`takeover` 时左栏多一行接管提示。
 */
export function toUndercoverIdentityReveal(
  card: UndercoverWordCard,
  takeover: boolean,
): IdentityRevealContent {
  return card.kind === 'blank'
    ? {
        role: UNDERCOVER_BLANK_PLAY,
        art: getRevealArt(),
        face: { kind: 'undercoverBlank', takeover },
      }
    : {
        role: UNDERCOVER_UNKNOWN_PLAY,
        art: getRevealArt(),
        face: { kind: 'undercoverWord', word: card.word, takeover },
      };
}
