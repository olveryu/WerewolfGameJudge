/**
 * The action keys Story Relay's keys submit their room commands with: the room submission reports
 * the in-flight one, so `commandKeyPress` draws that key busy and holds the rest.
 */
export const STORY_RELAY_ACTION_KEYS = {
  taskReady: 'storyrelay-task-ready',
  retrySettle: 'storyrelay-retry-settle',
  galleryRewind: 'storyrelay-gallery-rewind',
  galleryAdvance: 'storyrelay-gallery-advance',
  galleryTogglePlay: 'storyrelay-gallery-toggle-play',
  galleryFinish: 'storyrelay-gallery-finish',
} as const;
