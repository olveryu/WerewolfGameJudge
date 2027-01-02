import { type RefObject, useLayoutEffect } from 'react';

import { PINNED_END_ROW_CLASS } from '@/components/pinnedEndRow';
import {
  applyWholeUnitFit,
  fitWholeUnits,
  measureWholeUnits,
  parseComputedPx as px,
  readScrollShadowSize,
  readWholeUnits,
} from '@/components/scrollEdge';

import type { RoomArrangement } from './useRoomLayout';

function pinEnd(zone: HTMLElement, row: HTMLElement | null, height: number) {
  const previous = zone.querySelector(`.${PINNED_END_ROW_CLASS}`);
  if (previous !== row) {
    previous?.classList.remove(PINNED_END_ROW_CLASS);
    row?.classList.add(PINNED_END_ROW_CLASS);
  }
  const size = `${Math.ceil(height)}px`;
  if (zone.style.getPropertyValue('--pinned-end-row-size') !== size) {
    zone.style.setProperty('--pinned-end-row-size', size);
  }
}

// Only measure intrinsic inputs. Neither a sticky row's position nor the zone's current
// scrollHeight describes its natural size after a resize or a change of question.
function fitSeatDock(content: HTMLElement, grid: HTMLElement, zone: HTMLElement, shadow: number) {
  if (content.getClientRects().length === 0) return;
  const tiles = grid.querySelectorAll<HTMLElement>(':scope > .seat-tile');
  const tallest = Math.max(...Array.from(tiles, (tile) => tile.getBoundingClientRect().height));
  if (!(tallest > 0)) throw new Error('[FAIL-FAST] seat dock has no measurable seat row');
  const available = content.getBoundingClientRect().height - tallest;
  const style = getComputedStyle(zone);
  const gap = px(style.rowGap);
  const inset = px(style.paddingBlockEnd);
  const border = px(style.borderBlockStartWidth);
  const start = border + px(style.paddingBlockStart);
  const end = px(style.borderBlockEndWidth);
  const answer = zone.querySelector<HTMLElement>('.room-zone-answer');
  const lookup = zone.querySelector<HTMLElement>('.room-zone-lookups');
  const answerHeight = answer?.firstElementChild?.getBoundingClientRect().height ?? 0;
  const lookupHeight = lookup?.getBoundingClientRect().height ?? 0;
  const footer = answerHeight + (lookup ? lookupHeight + (answer ? gap : 0) : inset);
  const body = [...zone.children].filter((child) => child !== answer && child !== lookup);
  const bodyHeight = body.reduce((sum, child) => sum + child.getBoundingClientRect().height, 0);
  const gaps = Math.max(0, body.length - (answer || lookup ? 0 : 1));
  const footerTop = start + bodyHeight + gap * gaps;
  const full = footerTop + footer + end;
  if (full <= available) {
    content.removeAttribute('data-unified-scroll');
    pinEnd(zone, answer ?? lookup, answer || lookup ? footer : 0);
    applyWholeUnitFit(zone, null);
    return;
  }
  const units = readWholeUnits(zone, answer);
  const firstEnd = units[0]?.bottom ?? start;
  const actionHeight = answer
    ? answerHeight
    : Math.max(
        0,
        ...Array.from(
          zone.querySelectorAll('.room-zone-row'),
          (row) => row.getBoundingClientRect().height,
        ),
      );
  const pinLookup =
    units.length > 0 &&
    Math.max(firstEnd, start + actionHeight) + shadow + lookupHeight + end <= available;
  const pinAnswer = answer && firstEnd + shadow + footer + end <= available;
  const pinned = pinAnswer ? answer : pinLookup ? lookup : null;
  const pinnedHeight = pinAnswer ? footer : pinned ? lookupHeight : 0;
  const lookupKey = lookup?.firstElementChild?.getBoundingClientRect().height ?? 0;
  const minimum = Math.ceil(border + Math.max(actionHeight, lookupKey) + inset + end);
  const unified = available < minimum;
  let size = null;
  if (!unified) {
    // A released answer is the next whole unit, even if it was sticky on the last frame.
    if (answer && !pinAnswer) {
      units.push({
        top: footerTop,
        bottom: footerTop + answerHeight,
        isLead: false,
        name: answer.className,
      });
    }
    if (lookup && !pinned) {
      units.push({
        top: footerTop + (answer ? answerHeight + gap : 0),
        bottom: full - inset - end,
        isLead: false,
        name: lookup.className,
      });
    }
    const measured = measureWholeUnits(zone, shadow, null, { full, pinnedHeight, units });
    const [stop] = fitWholeUnits(available, [measured]);
    if (stop === undefined || stop === null)
      throw new Error('[FAIL-FAST] overflowing dock lacks a scroll stop');
    const usable =
      pinned === lookup && lookup ? border + actionHeight + pinnedHeight + end : minimum;
    size = stop >= usable ? stop : available;
  }
  content.toggleAttribute('data-unified-scroll', unified);
  pinEnd(zone, unified ? null : pinned, unified ? 0 : pinnedHeight);
  applyWholeUnitFit(zone, size);
}

/**
 * Ends the room's scrolling blocks under whole units (scrollEdge.ts `fitWholeUnits`), so no
 * block shows an empty band where a unit lies past its edge, and the height it would waste goes
 * to the other block or the seats (DESIGN.md Room arrangement).
 *
 * Split, the information and the action zone share the side column under the context header.
 * In a seat column the dock takes at most what one complete seat row leaves.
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
    const board = content.querySelector<HTMLElement>(':scope > .room-board-column');
    const information =
      board?.querySelector<HTMLElement>(':scope > .room-board-information') ?? null;
    const header = board?.querySelector<HTMLElement>(':scope > .room-context-header') ?? null;
    const zone = content.querySelector<HTMLElement>(':scope > .room-action-zone');
    const isSplit = arrangement === 'split';
    const grid =
      !isSplit && zone && board
        ? board.querySelector<HTMLElement>(':scope > .room-board-seats > .seat-grid')
        : null;
    if (!isSplit && board && zone && !grid) {
      throw new Error('[FAIL-FAST] seat room is missing its grid');
    }
    const lookup = zone?.querySelector<HTMLElement>('.room-zone-lookups') ?? null;
    if (!grid) {
      content.removeAttribute('data-unified-scroll');
      if (zone) pinEnd(zone, lookup, lookup?.offsetHeight ?? 0);
    }
    // The information scrolls on its own only when split.
    if (!isSplit && information !== null) applyWholeUnitFit(information, null);
    const scrollers = [isSplit ? information : null, zone].filter(
      (scroller): scroller is HTMLElement => scroller !== null,
    );
    if (scrollers.length === 0) return undefined;

    const fit = () => {
      const shadowSize = readScrollShadowSize(content);
      if (grid && zone) {
        fitSeatDock(content, grid, zone, shadowSize);
        return;
      }
      let available: number;
      if (isSplit) {
        const zoneStyle = zone === null ? null : getComputedStyle(zone);
        const zoneMargins =
          zoneStyle === null ? 0 : px(zoneStyle.marginBlockStart) + px(zoneStyle.marginBlockEnd);
        available = content.clientHeight - (header?.offsetHeight ?? 0) - zoneMargins;
      } else {
        if (!zone || !content.querySelector(':scope > .room-workspace')) {
          throw new Error('[FAIL-FAST] only workspace docks use the CSS cap');
        }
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
      if (zone) pinEnd(zone, lookup, lookup?.offsetHeight ?? 0);
      scrollers.forEach((scroller, index) => applyWholeUnitFit(scroller, sizes[index] ?? null));
    };

    const observer = new ResizeObserver(fit);
    observer.observe(content);
    if (isSplit && header !== null) observer.observe(header);
    for (const scroller of scrollers) {
      for (const child of scroller.children) {
        if (child.classList.contains('room-zone-answer')) {
          for (const key of child.children) observer.observe(key);
        } else observer.observe(child);
      }
    }
    const pages = new MutationObserver((changes) => {
      for (const change of changes) {
        for (const tile of change.removedNodes) {
          if (tile instanceof Element) observer.unobserve(tile);
        }
        for (const tile of change.addedNodes) {
          if (tile instanceof Element && tile.matches('.seat-tile')) observer.observe(tile);
        }
      }
    });
    if (grid) {
      grid.querySelectorAll(':scope > .seat-tile').forEach((tile) => observer.observe(tile));
      pages.observe(grid, { childList: true });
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
      pages.disconnect();
      zone?.removeEventListener('animationend', refitAfterEntrance);
      zone?.removeEventListener('animationcancel', refitAfterEntrance);
    };
  });
}
