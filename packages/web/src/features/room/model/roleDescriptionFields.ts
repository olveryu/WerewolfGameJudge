/**
 * 结构化角色介绍 → 共享 DescriptionField[] 的唯一转换。
 *
 * 各游戏把自己的分节介绍交给这一份字段表转换：标签、图标、语义色调与顺序全仓只有这一处，
 * 角色卡、图鉴/说明页都经它渲染，不许在展示层再抄一份。
 * 顺序：skill → passive → trigger → restriction → special → winCondition → firstNight。
 * firstNight（首夜信息）目前只有秘密希特勒用：它没有技能节，胜利条件就是首节。
 */
import type { IoniconName } from '@/components/icons/IonIcon';

import type { DescriptionField } from './DescriptionField';

/** 分节键：各游戏的结构化介绍按这几节组织。 */
export type RoleDescriptionKey =
  'skill' | 'passive' | 'trigger' | 'restriction' | 'special' | 'winCondition' | 'firstNight';

/** 渲染顺序。 */
export const ROLE_DESCRIPTION_ORDER: readonly RoleDescriptionKey[] = [
  'skill',
  'passive',
  'trigger',
  'restriction',
  'special',
  'winCondition',
  'firstNight',
] as const;

/** 每节的标签。 */
export const ROLE_DESCRIPTION_LABELS: Readonly<Record<RoleDescriptionKey, string>> = {
  skill: '主动技能',
  passive: '被动特性',
  trigger: '触发效果',
  restriction: '限制条件',
  special: '特殊规则',
  winCondition: '胜利条件',
  firstNight: '首夜信息',
} as const;

const FIELD_ICONS: Readonly<Record<RoleDescriptionKey, IoniconName>> = {
  skill: 'flash-outline',
  passive: 'shield-outline',
  trigger: 'locate-outline',
  restriction: 'close-circle-outline',
  special: 'star-outline',
  winCondition: 'trophy-outline',
  firstNight: 'moon-outline',
} as const;

const FIELD_TONES: Readonly<Record<RoleDescriptionKey, DescriptionField['tone']>> = {
  skill: 'default',
  passive: 'default',
  trigger: 'default',
  restriction: 'warning',
  special: 'default',
  winCondition: 'success',
  firstNight: 'default',
} as const;

/** 把结构化介绍转成共享渲染字段；缺省或空串的节跳过不渲染。 */
export function toRoleDescriptionFields(
  description: Readonly<Partial<Record<RoleDescriptionKey, string>>>,
): readonly DescriptionField[] {
  const fields: DescriptionField[] = [];
  for (const key of ROLE_DESCRIPTION_ORDER) {
    const content = description[key];
    if (content !== undefined && content.length > 0) {
      fields.push({
        label: ROLE_DESCRIPTION_LABELS[key],
        content,
        icon: FIELD_ICONS[key],
        tone: FIELD_TONES[key],
      });
    }
  }
  return fields;
}
