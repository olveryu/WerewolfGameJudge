/**
 * The action keys Pictionary's keys submit their room commands with (`commandSubmitKey`): the room's
 * key group names the in-flight one, so that key draws busy and the rest held (keyPress.ts).
 */
export const PICTIONARY_ACTION_KEYS = {
  taskReady: 'pictionary-task-ready',
  retrySettle: 'pictionary-retry-settle',
  galleryRewind: 'pictionary-gallery-rewind',
  galleryAdvance: 'pictionary-gallery-advance',
  galleryTogglePlay: 'pictionary-gallery-toggle-play',
  galleryFinish: 'pictionary-gallery-finish',
} as const;
