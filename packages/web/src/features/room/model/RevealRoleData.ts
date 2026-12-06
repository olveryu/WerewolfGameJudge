/**
 * 身份卡技能框的分节字段：与游戏无关，各游戏经共享字段表（`roleDescriptionFields.ts`）
 * 或直接构造给出，身份卡（开牌与角色介绍）与图鉴/说明页共用。
 */

import type { IoniconName } from '@/components/icons/IonIcon';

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
   * 语义色调（影响标签的图标与颜色）。
   * - default: 普通
   * - warning: 警告色（用于"限制条件"）
   * - success: 成功色（用于"胜利条件"，带奖杯）
   */
  readonly tone?: 'default' | 'warning' | 'success';
}
