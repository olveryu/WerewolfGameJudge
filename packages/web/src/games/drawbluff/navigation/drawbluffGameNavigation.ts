/**
 * 画里有话路由解析；导航宿主收到校验过的游戏参数。
 */

import { defineGameNavigation } from '@/features/navigation/model/GameNavigationContribution';
import {
  createStandardConfigRouteParser,
  createStandardGuideRouteParser,
  type StandardConfigRouteParams,
} from '@/features/navigation/model/standardRouteParsers';

export type DrawbluffConfigRouteParams = StandardConfigRouteParams<'drawbluff'>;

/** 只解析创建或活跃房间的设置编辑路由。 */
export const parseDrawbluffConfigRouteParams = createStandardConfigRouteParser({
  gameType: 'drawbluff',
  displayName: 'Drawbluff',
});

const parseGuide = createStandardGuideRouteParser({
  gameType: 'drawbluff',
  displayName: 'Drawbluff',
});

export const drawbluffGameNavigation = defineGameNavigation({
  gameType: 'drawbluff',
  config: { parseParams: parseDrawbluffConfigRouteParams },
  guide: { parseParams: parseGuide },
});
