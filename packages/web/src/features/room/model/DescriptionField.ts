/**
 * 身份卡技能框的分节字段：与游戏无关，各游戏经共享字段表（`roleDescriptionFields.ts`）
 * 或直接构造给出，身份卡（开牌与角色介绍）与图鉴/说明页共用。
 */

/**
 * 结构化描述字段（如"主动技能：..."），一节一个。
 */
export interface DescriptionField {
  readonly drawing?: import('@/components/ActionArt').ActionDrawing;
  readonly label: string;
  readonly content: string | readonly string[];
  /** 测试定位（可选）：渲染到该字段的内容行，供单测/e2e 精确定位。 */
  readonly testID?: string;
  /** 正文测试定位（可选）：渲染到包裹正文的容器，粒度比整行更细。 */
  readonly contentTestID?: string;
  /**
   * 语义色调，决定节标题的标记（`IdentitySkillBox` 的 `SkillHeading`）。
   * - default: 普通标题
   * - warning: 标题做成警示徽章（用于"限制条件"）
   * - success: 标题前加奖杯（用于"胜利条件"）
   */
  readonly tone?: 'default' | 'warning' | 'success';
}
