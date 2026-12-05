/**
 * 身份牌的公开配置投影到共享信息卡：小标签列出名称×数量，点开共享身份卡（角色介绍入口）看说明。
 * 只含公开配置，不含任何人的抽牌结果。
 */

import type { ToolboxIdentityConfig } from '@game-judge/game-engine/games/toolbox/public';

import type { IdentityIntroContent } from '@/features/room/components/identityReveal/IdentityRevealDialog';
import { getRevealBackground } from '@/features/room/components/identityReveal/revealAssets';
import type { BoardInfoSection } from '@/features/room/model/BoardInfoSection';

/** 小标签的 roleId 是身份在配置中的下标，与 `config.identities` 一一对应。 */
export function createToolboxIdentityBoardSections(
  identity: ToolboxIdentityConfig,
): readonly BoardInfoSection[] {
  return [
    {
      title: '身份',
      items: identity.identities.map((definition, index) => ({
        roleId: String(index),
        displayName: definition.name,
        count: definition.count,
      })),
      tone: 'muted',
    },
  ];
}

/** 房主没写说明时技能框的那一句：卡上不留空框。 */
const NO_DESCRIPTION = '房主没有填写说明';

/**
 * 信息卡点开的身份卡：房主自定义的身份没有立绘与阵营，是字形卡（身份名首字）。名牌只容一行而身份
 * 名最长 20 字，所以名牌固定写「身份牌」、身份名大字放左栏（同卧底词卡「你的词」），数量随后；
 * 说明在技能框，没写时写明「房主没有填写说明」。
 */
export function toToolboxIdentityIntro(
  identity: ToolboxIdentityConfig,
  roleId: string,
): IdentityIntroContent {
  const definition = identity.identities[Number(roleId)];
  if (definition === undefined)
    throw new Error(`[FAIL-FAST] Toolbox identity chip ${roleId} is outside the public config`);
  const glyph = Array.from(definition.name)[0];
  if (glyph === undefined)
    throw new Error(`[FAIL-FAST] Toolbox identity ${roleId} has an empty name`);
  return {
    role: {
      name: '身份牌',
      description: [
        {
          label: '说明',
          content: definition.description === '' ? NO_DESCRIPTION : definition.description,
          icon: 'information-circle-outline',
        },
      ],
    },
    background: getRevealBackground('toolbox', 'neutral'),
    face: {
      kind: 'glyph',
      glyph,
      news: {
        kind: 'text',
        label: '身份',
        value: definition.name,
        valueTestId: null,
        emphasis: 'word',
      },
      details: [
        {
          kind: 'text',
          label: '数量',
          value: `${definition.count} 张`,
          valueTestId: null,
          emphasis: 'plain',
        },
      ],
    },
  };
}
