/**
 * 你画我猜的结果呈现：房间内榜单与本局复盘共用的得分文案、机器人标注与全员猜中清零说明。
 * 竞赛排名由共享 `rankByScore` 给出。
 */

/** 机器人席位在榜单上的标注。 */
export const DRAWGUESS_BOT_TAG = '机器人';

/** 全员猜中致画手本轮收入清零：提示的标题。 */
export const DRAWGUESS_DRAWER_ZEROED_TITLE = '全员猜中';

/** 全员猜中致画手本轮收入清零：提示的说明。 */
export const DRAWGUESS_DRAWER_ZEROED_DETAIL = '画得太简单了，画手本轮 0 分';

/** 榜单得分文案，如「120 分」。 */
export function formatDrawGuessScore(score: number): string {
  return `${score} 分`;
}
