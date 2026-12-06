/**
 * The action keys Pictionary's keys submit their room commands with: the room submission reports
 * the in-flight one, so `commandKeyPress` draws that key busy and holds the rest.
 */
export const PICTIONARY_ACTION_KEYS = {
  taskReady: 'pictionary-task-ready',
  retrySettle: 'pictionary-retry-settle',
  galleryRewind: 'pictionary-gallery-rewind',
  galleryAdvance: 'pictionary-gallery-advance',
  galleryTogglePlay: 'pictionary-gallery-toggle-play',
  galleryFinish: 'pictionary-gallery-finish',
} as const;
