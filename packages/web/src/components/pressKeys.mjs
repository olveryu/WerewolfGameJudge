/**
 * Every key class (docs/DESIGN.md「按键」), the one list read by stylelint.config.mjs (the press
 * lock) and by __tests__/press.contract.test.ts (the content table). What sits inside each key is
 * read from the JSX (__tests__/support/keyContentJsx.ts), not from class-name conventions.
 */
export const PRESS_KEYS = [
  // components
  'button',
  'icon-button',
  'chip',
  'choice-card',
  'disclosure-summary',
  'field-shortcut',
  'game-settings-option',
  'numpad-key',
  'option-row',
  'pressable',
  'select-trigger',
  'badge',
  'tab',
  // features
  'assistant-bubble',
  'drawing-toolbar-button',
  'drawing-width-option',
  'drawing-swatch',
  'encyclopedia-role-card',
  'feedback-history-item',
  'room-game-summary-toggle',
  'room-game-summary-chevron',
  'room-menu-tile',
  'room-player-pick-row',
  'seat-tile-button',
  'step-card-picker-option',
  // games
  'decrypto-cell',
  'decrypto-key',
  'decrypto-judge-row',
  'pictionary-drawing-image-face',
  'spotmatch-symbol',
  'sheriff-ballot-choice',
  'config-role-chip-body',
  // routes
  'appearance-cell',
  'gacha-shard-row',
  'picker-option',
  'home-hero',
  'home-action',
  'home-card',
  'music-random',
  'music-track-select',
  'settings-entry',
];
