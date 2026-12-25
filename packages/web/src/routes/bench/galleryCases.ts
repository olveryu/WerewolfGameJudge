/** Shared by the component gallery, offline links and the production visual gate. */
export const GALLERY_OVERLAY_KEYS = [
  { overlay: 'decision', label: '决定' },
  { overlay: 'decision-icon', label: '带图标标题' },
  { overlay: 'picker', label: '挑选' },
  { overlay: 'info', label: '看一眼' },
  { overlay: 'info-tall', label: '看一眼·长' },
  { overlay: 'panel', label: '面板' },
] as const;

export const GALLERY_ROOM_MENU_BLOCKS = [
  'host-lobby',
  'host-ended',
  'host-locked',
  'player',
  'spectator',
] as const;

export const GALLERY_RANKING_CASES = [
  'round-6',
  'round-15',
  'round-20',
  'round-all-zero',
  'standings-8',
  'final-6',
  'final-tie-first',
  'final-all-zero',
  'final-20',
  'spotmatch-final',
] as const;
