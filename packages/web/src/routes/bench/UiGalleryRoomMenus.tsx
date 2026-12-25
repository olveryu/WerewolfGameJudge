/**
 * The UI gallery's room-menu page (`/__bench/ui/room-menu?menu=<id>`): one gallery menu
 * (`galleryRoomMenus.ts`) in the room's own menu sheet, opened from a menu key as the room header
 * opens it, so the visual gate shoots it at the width, border and inset the room draws, with focus
 * as a tap leaves it. The menus have their own page so the shared-component gallery
 * (`/__bench/ui`) and its overlay shots never have a menu sheet over them.
 */
import './UiGallery.css';

import { useState } from 'react';
import { useSearchParams } from 'react-router';

import { IconButton } from '@/components/IconButton';
import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import { RoomMenuSheet } from '@/features/room/components/RoomMenuSheet';
import { TESTIDS } from '@/testids';
import IconMenu from '~icons/ion/menu';

import { selectGalleryRoomMenu } from './galleryRoomMenus';

export function UiGalleryRoomMenus() {
  const [searchParams] = useSearchParams();
  const keys = useKeyGroup('陈列页');
  const [isOpen, setIsOpen] = useState(searchParams.get('open') === '1');
  const menu = selectGalleryRoomMenu(searchParams.get('menu'));
  return (
    <KeyGroupProvider group={keys}>
      <main className="ui-gallery" data-testid={TESTIDS.uiGalleryRoomMenusRoot}>
        <div className="ui-gallery-row">
          <IconButton
            label="菜单"
            icon={<IconMenu aria-hidden />}
            aria-haspopup="dialog"
            onClick={() => setIsOpen(true)}
            data-testid={TESTIDS.uiGalleryTarget('room-menu-open')}
          />
        </div>
        <RoomMenuSheet menu={menu} open={isOpen} onClose={() => setIsOpen(false)} />
      </main>
    </KeyGroupProvider>
  );
}
