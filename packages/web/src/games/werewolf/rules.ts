/**
 * 狼人杀规则数据，交给共享 `GameRules` 渲染（图鉴「玩法」页签与房间里的同一页签）。完整规则是
 * 图鉴玩法页的原文；警长竞选与死讯的先后只读引擎的那一句（配置页同读）。数字取自引擎数据。
 */
import {
  type GameState,
  getAllRoleIds,
  getPlayerCount,
  getRoleCard,
  PRESET_TEMPLATES,
  WEREWOLF_DAWN_WITHOUT_SHERIFF_ELECTION,
  WEREWOLF_RULES_SCHEMA,
  WEREWOLF_SHERIFF_ELECTION_ORDER,
  WEREWOLF_SHERIFF_ELECTION_ORDER_BRIEF,
} from '@game-judge/game-engine/games/werewolf/public';

import {
  defineGameRules,
  type FlowNode,
  type GameRulesDoc,
  type RuleItem,
  type RuleSection,
} from '@/components/GameRules';
import { type RoomGameSetting, toggleSetting } from '@/features/room/model/RoomGameSetting';
import { getRolePortrait } from '@/games/werewolf/assets/roleAvatars';

import { getFactionName } from './components/roleDisplayUtils';

type WerewolfRoomConfig = Pick<GameState, 'templateRoles' | 'rules'>;

/** Whether this room runs the first-day sheriff election (an absent override is off, as in the engine). */
function hasSheriffElection(gameState: WerewolfRoomConfig): boolean {
  return gameState.rules?.isSheriffElectionEnabled === true;
}

/** Public even on the host's screen. Private rules belong only in the host's guide. */
export function getWerewolfPublicSettings(
  gameState: WerewolfRoomConfig,
): readonly RoomGameSetting[] {
  return [
    toggleSetting('star', '首日警长竞选', hasSheriffElection(gameState)),
    toggleSetting('potion', '女巫仅首夜可自救', gameState.rules?.witchCanSelfHeal === true),
  ];
}

/**
 * The dawn stage follows the room's first-day sheriff election switch: on, the first night ends in
 * the election and the night is announced after it; off, the night is announced at once. Both
 * notes are the engine's one election order (the full rules and the rules form read it too).
 */
function dawnNode(isSheriffElectionEnabled: boolean): FlowNode {
  return {
    icon: 'sunny-outline',
    title: '天亮',
    note: isSheriffElectionEnabled
      ? WEREWOLF_SHERIFF_ELECTION_ORDER_BRIEF
      : WEREWOLF_DAWN_WITHOUT_SHERIFF_ELECTION,
  };
}

function buildWerewolfRules(isSheriffElectionEnabled: boolean) {
  return defineGameRules({
    gameType: 'werewolf',
    title: '狼人杀玩法',
    heading: '狼人杀',
    intro: '隐藏身份，通过夜间行动、白天讨论和投票，为自己的阵营争取胜利。',
    facts: [
      { label: '角色', value: `${getAllRoleIds().length} 个` },
      { label: '预设板子', value: `${PRESET_TEMPLATES.length} 套` },
    ],
    quickStart: {
      flow: {
        nodes: [
          { icon: 'eye-outline', title: '看身份', note: ['私下看'] },
          { icon: 'moon-outline', title: '夜晚', note: ['首夜', '按提示'] },
          dawnNode(isSheriffElectionEnabled),
          { icon: 'hand-left-outline', title: '投票', note: ['放逐'] },
        ],
        loopFrom: 1,
        loop: ['未分胜负进下一夜，', '由现场主持'],
      },
      perspectives: [
        {
          title: '好人',
          art: getRolePortrait('villager'),
          rows: [
            ['goal', '目标', { before: '让', focus: '狼人全部出局' }],
            ['action', '要做', '发言、查验，投票放逐狼人'],
          ],
        },
        {
          title: '狼人',
          art: getRolePortrait('wolf'),
          rows: [
            ['goal', '目标', { focus: '淘汰对手', after: '，屠边还是屠城开局前约定' }],
            ['action', '要做', '夜里行动，白天藏好身份'],
          ],
        },
        {
          title: '房主',
          art: 'person-outline',
          rows: [
            ['action', '要做', { before: '配板子、开始、放语音、', focus: '推进流程' }],
            ['skill', '技能', '照自己的身份操作'],
          ],
        },
      ],
    },
    sections: [
      {
        title: '胜负目标',
        items: [
          {
            icon: 'people-outline',
            title: '好人阵营',
            description: {
              before: '通过发言、查验等信息辨认狼人，投票放逐狼人。通常以',
              focus: '所有狼人出局',
              after: '为胜利目标。',
            },
          },
          {
            icon: 'moon-outline',
            title: '狼人阵营',
            description: {
              before: '隐藏身份、干扰好人判断，通过夜间行动和白天投票淘汰对手。',
              focus: '屠边、屠城',
              after: '等胜利条件须在开局前按本桌板子约定。',
            },
          },
          {
            icon: 'flag-outline',
            title: '特殊阵营与角色',
            description: '部分板子包含特殊阵营、身份转换或独立胜利条件，以对应角色和板子说明为准。',
          },
        ],
      },
      {
        title: '基本流程',
        items: [
          {
            icon: 'eye-outline',
            title: '入座与查看身份',
            description:
              '确认板子和规则后入座，等待房主分配身份。私下查看自己的身份，不向其他玩家展示身份界面。',
          },
          {
            icon: 'moon-outline',
            title: '夜间行动',
            description: {
              before: '按语音和界面提示行动。',
              focus: '只有当前行动角色',
              after: '进行选择或确认，其他玩家等待，避免用言语或动作泄露信息。',
            },
          },
          {
            icon: 'sunny-outline',
            title: '天亮与讨论',
            description: `开启首日警长竞选时，${WEREWOLF_SHERIFF_ELECTION_ORDER}玩家轮流发言，结合公开信息讨论身份。`,
          },
          {
            icon: 'hand-left-outline',
            title: '投票与后续轮次',
            description: {
              rows: [
                ['应用负责', '首夜行动、天亮结算和已开启的首日警长竞选。'],
                [
                  '现场主持',
                  '按本桌约定投票放逐玩家，处理角色技能并判断胜负。未结束时继续下一轮昼夜，后续夜晚由现场主持。',
                ],
              ],
            },
          },
        ],
      },
      {
        title: '玩家与房主',
        items: [
          {
            icon: 'person-outline',
            title: '每位玩家',
            description:
              '使用自己的座位查看身份，并按提示提交夜间行动。身份、技能信息和公开结果的可见范围不同，不要把私密界面展示给其他人。',
          },
          {
            icon: 'volume-high-outline',
            title: '房主也是玩家',
            description: {
              before: '房主负责配置板子、开始游戏、播放公共语音和推进公共流程；个人技能仍按',
              focus: '自己的身份',
              after: '操作。',
            },
          },
        ],
      },
    ],
    notices: [
      '助手处理首夜行动与结算，并提供已实现的公共流程工具；不是整局自动裁判。后续夜晚、现场讨论及最终胜负由本桌按约定规则主持和确认。',
    ],
  });
}

const WEREWOLF_RULES_WITH_SHERIFF = buildWerewolfRules(true);
const WEREWOLF_RULES_WITHOUT_SHERIFF = buildWerewolfRules(false);

function werewolfRulesFor(isSheriffElectionEnabled: boolean): GameRulesDoc {
  return isSheriffElectionEnabled ? WEREWOLF_RULES_WITH_SHERIFF : WEREWOLF_RULES_WITHOUT_SHERIFF;
}

/** The rules outside a room (the encyclopedia): a new room's defaults. */
export const WEREWOLF_RULES = werewolfRulesFor(
  WEREWOLF_RULES_SCHEMA.defaults.isSheriffElectionEnabled,
);

/** The rules inside a room: its own house rules once its config has arrived, the defaults before. */
export function getWerewolfRoomRulesDoc(gameState: WerewolfRoomConfig | null): GameRulesDoc {
  return gameState === null ? WEREWOLF_RULES : werewolfRulesFor(hasSheriffElection(gameState));
}

const PLAGUE_MODE_RULE: RuleItem = {
  icon: 'information-circle-outline',
  title: '黑死病模式（仅房主可见）',
  description:
    '已开启：狼人牌暗中替换为平民，公开板子仍保留狼人配置。发牌后请由房主担任真人法官主持后续流程。',
};

/**
 * This room's own rules, the first tab 本局 of the room's rules: the board and the house rules
 * (plague mode only for the host). A `null` state: the room has not received its config yet.
 */
export function buildWerewolfRoomRules(
  gameState: WerewolfRoomConfig | null,
  isHost: boolean,
): RuleSection {
  if (gameState === null) {
    return {
      title: '本局规则',
      items: [
        {
          icon: 'cloud-offline-outline',
          title: '本局配置',
          description: '暂未获取本局配置，请返回房间确认连接后重试。',
        },
      ],
    };
  }
  const byFaction = new Map<string, Map<string, number>>();
  for (const role of gameState.templateRoles) {
    const faction = getFactionName(role);
    const members = byFaction.get(faction) ?? new Map<string, number>();
    const name = getRoleCard(role).displayName;
    members.set(name, (members.get(name) ?? 0) + 1);
    byFaction.set(faction, members);
  }
  return {
    title: '本局规则',
    items: [
      {
        icon: 'people-outline',
        title: `本局板子 · ${getPlayerCount(gameState.templateRoles)} 人`,
        description: {
          rows: Array.from(
            byFaction,
            ([faction, members]) =>
              [
                faction,
                Array.from(members, ([name, count]) =>
                  count > 1 ? `${name} ×${count}` : name,
                ).join('、'),
              ] as const,
          ),
        },
      },
      {
        icon: 'ribbon-outline',
        title: '首日警长竞选',
        description: hasSheriffElection(gameState)
          ? `已开启：${WEREWOLF_SHERIFF_ELECTION_ORDER}`
          : '未开启：本局不进行首日警长竞选。',
      },
      {
        icon: 'flask-outline',
        title: '女巫自救',
        description: gameState.rules?.witchCanSelfHeal
          ? '已开启：女巫仅首夜可以对自己使用解药。'
          : '未开启：女巫不能对自己使用解药。',
      },
      ...(isHost && gameState.rules?.isPlagueMode ? [PLAGUE_MODE_RULE] : []),
    ],
  };
}
