/** Story Relay gallery playback defaults: 5 seconds per segment unless the host changes it. */

import { checkConfigShape } from '../../../platform/config/configSchema';
import { DEFAULT_STORY_RELAY_CONFIG, STORY_RELAY_CONFIG_SCHEMA } from '../state/types';

describe('Story Relay gallery defaults', () => {
  it('defaults to five seconds', () => {
    expect(DEFAULT_STORY_RELAY_CONFIG.galleryItemDurationSeconds).toBe(5);
  });

  it.each([3, 5, 7, 10])('accepts a hold of %i seconds', (galleryItemDurationSeconds) => {
    expect(
      checkConfigShape(STORY_RELAY_CONFIG_SCHEMA, {
        ...DEFAULT_STORY_RELAY_CONFIG,
        galleryItemDurationSeconds,
      }).ok,
    ).toBe(true);
  });

  it.each([null, 8, 15, 20, 30])('rejects a hold of %s', (galleryItemDurationSeconds) => {
    expect(
      checkConfigShape(STORY_RELAY_CONFIG_SCHEMA, {
        ...DEFAULT_STORY_RELAY_CONFIG,
        galleryItemDurationSeconds,
      }).ok,
    ).toBe(false);
  });
});
