import { stageLimitField } from '../../config/configSchema';
import { RELAY_GALLERY_ITEM_DURATIONS } from './types';

export const RELAY_TRANSITION_DURATIONS = [0, 3, 5, 7, 10] as const;

export interface RelayTiming {
  readonly stageLimitSeconds: number | null;
  readonly transitionDurationSeconds: (typeof RELAY_TRANSITION_DURATIONS)[number];
  readonly galleryItemDurationSeconds: (typeof RELAY_GALLERY_ITEM_DURATIONS)[number];
}

export const RELAY_TIMING_DEFAULTS: RelayTiming = {
  stageLimitSeconds: null,
  transitionDurationSeconds: 3,
  galleryItemDurationSeconds: 5,
};

export const RELAY_TIMING_FIELDS = {
  stageLimitSeconds: {
    ...stageLimitField('每棒限时'),
    hint: '每棒开始时重新计时，限时可按秒调整',
  },
  transitionDurationSeconds: {
    kind: 'duration',
    label: '每棒间隔',
    hint: '收齐后到下一棒或揭晓的间隔，0 秒立即切换',
    values: RELAY_TRANSITION_DURATIONS,
  },
  galleryItemDurationSeconds: {
    kind: 'duration',
    label: '揭晓后停留',
    hint: '每次揭晓动画结束后开始计时，每条接龙末尾等房主继续',
    values: RELAY_GALLERY_ITEM_DURATIONS,
  },
} as const;
