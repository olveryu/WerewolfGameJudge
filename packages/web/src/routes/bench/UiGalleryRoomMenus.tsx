/**
 * The UI gallery's room-menu page (`/__bench/ui/room-menu`): the gallery menus
 * (`GALLERY_ROOM_MENUS`), each as wide as it is in its sheet. They have their own page
 * so the shared-component gallery (`/__bench/ui`) is laid out without them: a menu's height never
 * moves a gallery block, and the overlay shots, taken over the gallery scrolled to its end, never
 * have a menu behind them.
 */
import './UiGallery.css';

import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import { RoomMenuContent } from '@/features/room/components/RoomMenuSheet';
import { TESTIDS } from '@/testids';

import { GALLERY_ROOM_MENUS } from './galleryRoomMenus';

export function UiGalleryRoomMenus() {
  const keys = useKeyGroup('陈列页');
  return (
    <KeyGroupProvider group={keys}>
      <main className="ui-gallery" data-testid={TESTIDS.uiGalleryRoomMenusRoot}>
        {GALLERY_ROOM_MENUS.map(({ id, menu }) => (
          <section key={id} className="ui-gallery-sheet-row">
            <div
              className="ui-gallery-sheet"
              data-testid={TESTIDS.uiGalleryBlock(`room-menu-${id}`)}
            >
              <RoomMenuContent menu={menu} onClose={() => undefined} />
            </div>
          </section>
        ))}
      </main>
    </KeyGroupProvider>
  );
}
