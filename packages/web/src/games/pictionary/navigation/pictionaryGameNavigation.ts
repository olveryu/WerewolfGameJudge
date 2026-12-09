/** Pictionary root-navigation definition and strict route parsers. */

import { defineGameNavigation } from '@/features/navigation/model/GameNavigationContribution';
import {
  createStandardConfigRouteParser,
  createStandardGuideRouteParser,
} from '@/features/navigation/model/standardRouteParsers';

export const parsePictionaryConfigRouteParams = createStandardConfigRouteParser({
  gameType: 'pictionary',
  displayName: 'Pictionary',
});

const parsePictionaryGuideRouteParams = createStandardGuideRouteParser({
  gameType: 'pictionary',
  displayName: 'Pictionary',
});

export const pictionaryGameNavigation = defineGameNavigation({
  gameType: 'pictionary',
  config: { parseParams: parsePictionaryConfigRouteParams },
  guide: { parseParams: parsePictionaryGuideRouteParams },
});
