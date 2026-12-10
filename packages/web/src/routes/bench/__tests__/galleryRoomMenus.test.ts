import { describe, expect, it } from 'vitest';

import { selectGalleryRoomMenu } from '../galleryRoomMenus';

describe('selectGalleryRoomMenu', () => {
  it('returns the menu the id names', () => {
    const menu = selectGalleryRoomMenu('spectator');
    expect(menu.sections.length).toBeGreaterThan(0);
  });

  it('throws on an unknown id, naming it and the ids there are', () => {
    expect(() => selectGalleryRoomMenu('host-lobbyy')).toThrow(
      '[FAIL-FAST] UI gallery room menu: no menu "host-lobbyy" (?menu= one of: host-lobby, host-ended, host-locked, player, spectator)',
    );
  });

  it('throws when the page is opened without an id', () => {
    expect(() => selectGalleryRoomMenu(null)).toThrow('no menu "null"');
  });
});
