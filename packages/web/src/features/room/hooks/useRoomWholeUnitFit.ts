import { type RefObject, useLayoutEffect } from 'react';

import {
  applyWholeUnitFit,
  fitWholeUnits,
  measureWholeUnits,
  parseComputedPx as px,
  readScrollShadowSize,
} from '@/components/scrollEdge';

import type { RoomArrangement } from './useRoomLayout';

/**
 * Ends the room's scrolling blocks under whole units (scrollEdge.ts `fitWholeUnits`), so no
 * block shows an empty band where a unit lies past its edge, and the height it would waste goes
 * to the other block or the seats (DESIGN.md Room arrangement).
 *
 * Split, the information and the action zone share the side column under the context header.
 * In the column, the docked zone ends within its cap (`max-block-size`, RoomActionZone.css).
 *
 * Measured on every render and whenever the room, the context header or a block's content
 * resizes; never on a block's own size, which this sets.
 */
export function useRoomWholeUnitFit(
  contentRef: RefObject<HTMLDivElement | null>,
  arrangement: RoomArrangement,
) {
  useLayoutEffect(() => {
    const content = contentRef.current;
    if (content === null) throw new Error('[FAIL-FAST] room content is not mounted');
    const information = content.querySelector<HTMLElement>('.room-board-information');
    const header = content.querySelector<HTMLElement>('.room-context-header');
    const zone = content.querySelector<HTMLElement>(':scope > .room-action-zone');
    const isSplit = arrangement === 'split';
    // The information scrolls on its own only when split.
    if (!isSplit && information !== null) applyWholeUnitFit(information, null);
    const scrollers = [isSplit ? information : null, zone].filter(
      (scroller): scroller is HTMLElement => scroller !== null,
    );
    if (scrollers.length === 0) return undefined;

    const fit = () => {
      const shadowSize = readScrollShadowSize(content);
      let available: number;
      if (isSplit) {
        const zoneStyle = zone === null ? null : getComputedStyle(zone);
        const zoneMargins =
          zoneStyle === null ? 0 : px(zoneStyle.marginBlockStart) + px(zoneStyle.marginBlockEnd);
        available = content.clientHeight - (header?.offsetHeight ?? 0) - zoneMargins;
      } else {
        if (zone === null) throw new Error('[FAIL-FAST] column room fits only its action zone');
        available = px(getComputedStyle(zone).maxBlockSize);
      }
      const priorityRow =
        isSplit && information && zone
          ? zone.querySelector<HTMLElement>('.room-zone-row.lead-unit')
          : null;
      const sizes = fitWholeUnits(
        available,
        scrollers.map((scroller) =>
          measureWholeUnits(scroller, shadowSize, scroller === zone ? priorityRow : null),
        ),
      );
      scrollers.forEach((scroller, index) => applyWholeUnitFit(scroller, sizes[index] ?? null));
    };

    const observer = new ResizeObserver(fit);
    observer.observe(content);
    if (header !== null) observer.observe(header);
    for (const scroller of scrollers) {
      for (const child of scroller.children) observer.observe(child);
    }
    // WebKit can round translated DOMRects across a whole-unit boundary during entrance.
    // The translation settling does not resize any observed box.
    const refitAfterEntrance = (event: AnimationEvent) => {
      if (event.target === zone && event.animationName === 'room-zone-in') fit();
    };
    zone?.addEventListener('animationend', refitAfterEntrance);
    zone?.addEventListener('animationcancel', refitAfterEntrance);
    return () => {
      observer.disconnect();
      zone?.removeEventListener('animationend', refitAfterEntrance);
      zone?.removeEventListener('animationcancel', refitAfterEntrance);
    };
  });
}
