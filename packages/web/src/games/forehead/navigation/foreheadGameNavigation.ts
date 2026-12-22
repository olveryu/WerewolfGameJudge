/**
 * 猜猜我是谁路由解析；导航宿主收到校验过的游戏参数。
 */

import { defineGameNavigation } from '@/features/navigation/model/GameNavigationContribution';
import {
  createStandardConfigRouteParser,
  createStandardGuideRouteParser,
  type StandardConfigRouteParams,
} from '@/features/navigation/model/standardRouteParsers';

export type ForeheadConfigRouteParams = StandardConfigRouteParams<'forehead'>;

/** 只解析创建或活跃房间的设置编辑路由。 */
export const parseForeheadConfigRouteParams = createStandardConfigRouteParser({
  gameType: 'forehead',
  displayName: 'Forehead',
});

const parseGuide = createStandardGuideRouteParser({
  gameType: 'forehead',
  displayName: 'Forehead',
});

export const foreheadGameNavigation = defineGameNavigation({
  gameType: 'forehead',
  config: { parseParams: parseForeheadConfigRouteParams },
  guide: { parseParams: parseGuide },
});
