/** FibKing root-navigation definition and strict route parsers. */

import { defineGameNavigation } from '@/features/navigation/model/GameNavigationContribution';
import {
  createStandardConfigRouteParser,
  createStandardGuideRouteParser,
} from '@/features/navigation/model/standardRouteParsers';

export const parseFibConfigRouteParams = createStandardConfigRouteParser({
  gameType: 'fibking',
  displayName: 'FibKing',
});

const parseFibGuideRouteParams = createStandardGuideRouteParser({
  gameType: 'fibking',
  displayName: 'FibKing',
});

export const fibGameNavigation = defineGameNavigation({
  gameType: 'fibking',
  config: {
    parseParams: parseFibConfigRouteParams,
  },
  guide: {
    parseParams: parseFibGuideRouteParams,
  },
});
