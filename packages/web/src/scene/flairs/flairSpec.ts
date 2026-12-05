/** A seat flair's decoration plus where its reward card's baked still is taken. */
import type { DecorationSpec } from '@/scene/decoration';

export interface FlairSpec extends DecorationSpec {
  /**
   * Where in the longest loop the baked still is taken (`scripts/reward-thumbs/`): the frame
   * where the effect is still on. Declared only where `FLAIR_THUMB_FRACTION` misses it.
   */
  thumbFraction?: number;
}
