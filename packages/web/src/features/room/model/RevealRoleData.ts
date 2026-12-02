/**
 * 角色揭示动画的泛型数据类型。
 *
 * 与游戏无关，各游戏将自己的角色数据转为此格式。
 * 狼人杀：RoleData → RevealRoleData（适配器）
 * 阿瓦隆：AvalonRoleId → RevealRoleData（直接构造）
 */

import type { IoniconName } from '@/components/icons/IonIcon';
import type { RolePortraitImage } from '@/components/RolePortrait';

/**
 * 角色阵营（用于视觉主题：辉光/粒子/渐变色）
 * 狼人杀：wolf/god/villager/third
 * 阿瓦隆：evil → wolf（红），good → god（蓝）
 * neutral：中立灰，用于身份本身不可见的场景（如谁是卧底的词卡），
 * 不暗示任何阵营。
 */
export type RevealAlignment = 'wolf' | 'god' | 'villager' | 'third' | 'neutral';

/**
 * 结构化描述字段（如"主动技能：..."）。
 * 狼人杀：6 字段（主动技能/被动特性/触发效果/限制条件/特殊规则/胜利条件）
 * 阿瓦隆：多字段（主动技能/被动特性/触发效果/限制条件/特殊规则/胜利条件）
 */
export interface DescriptionField {
  readonly label: string;
  readonly content: string;
  /** Ionicons 图标名（可选） */
  readonly icon?: IoniconName;
  /** 测试定位（可选）：渲染到该字段的内容行，供单测/e2e 精确定位。 */
  readonly testID?: string;
  /** 正文测试定位（可选）：渲染到包裹正文的容器，粒度比整行更细。 */
  readonly contentTestID?: string;
  /**
   * 语义色调（影响 accent bar 和标签颜色）。
   * - default: 阵营色
   * - warning: 警告色（用于"限制条件"）
   * - success: 成功色（用于"胜利条件"）
   */
  readonly tone?: 'default' | 'warning' | 'success';
}

/** Table cards still face-down for a reveal: seats taken minus seats whose view is on record. */
export function deriveRemainingRevealCards(
  occupiedSeatCount: number,
  viewedSeatCount: number,
): number {
  return Math.max(0, occupiedSeatCount - viewedSeatCount);
}

export interface RevealRoleData {
  /**
   * 角色唯一标识（各游戏自己的 ID，如 'merlin'、'werewolf'）。
   * 这是匹配用身份：动画 effect 按它在候选池中定位目标卡。
   */
  readonly id: string;
  /**
   * 展示用身份：卡面呈现的身份 ID。仅当角色以伪装身份示人时与 id
   * 不同（如狼人杀 mirrorSeer 以预言家身份示人，displayId='seer'）。
   * 英文副标题等纯展示元素用它，绝不用 id——id 是真实身份，会泄漏伪装。
   * 缺省时与 id 相同。
   */
  readonly displayId?: string;
  /** 显示名（中文） */
  readonly name: string;
  /** 阵营（用于视觉主题） */
  readonly alignment: RevealAlignment;
  /** 立绘；null 表示这个角色没有立绘，卡面显示占位块。 */
  readonly portrait: RolePortraitImage | null;
  /** 无立绘时的占位文字，缺省为显示名的首字。 */
  readonly placeholderText?: string;
  /**
   * 角色描述：结构化字段数组，或简单字符串。
   * 结构化：狼人杀/阿瓦隆多字段；简单：单段文本（居中显示）。
   */
  readonly description?: readonly DescriptionField[] | string;
  /** 阵营名（显示用，如"好人"/"坏人"） */
  readonly factionName?: string;
}
