/**
 * The action keys Story Relay's keys submit their room commands with (`commandSubmitKey`): the room's
 * key group names the in-flight one, so that key draws busy and the rest held (keyPress.ts).
 */
export const STORY_RELAY_ACTION_KEYS = {
  taskReady: 'storyrelay-task-ready',
  retrySettle: 'storyrelay-retry-settle',
  galleryRewind: 'storyrelay-gallery-rewind',
  galleryAdvance: 'storyrelay-gallery-advance',
  galleryTogglePlay: 'storyrelay-gallery-toggle-play',
  galleryFinish: 'storyrelay-gallery-finish',
} as const;
