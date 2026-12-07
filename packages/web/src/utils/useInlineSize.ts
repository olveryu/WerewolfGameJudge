import { type RefObject, useLayoutEffect, useState } from 'react';

/**
 * The content-box inline size of an always-rendered element, in CSS pixels, kept current by a
 * ResizeObserver. The first measure runs in a layout effect, so the first paint already uses it.
 * The element is the one whose box the layout decides: a caller derives from it instead of
 * re-adding the paddings around it.
 */
export function useInlineSize(ref: RefObject<HTMLElement | null>): number {
  const [size, setSize] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (element === null) {
      throw new Error('[FAIL-FAST] useInlineSize: the measured element is not mounted');
    }
    setSize(element.getBoundingClientRect().width);
    // One observed element: every notification carries its one entry with one content box.
    const observer = new ResizeObserver(([entry]) => {
      const box = entry?.contentBoxSize[0];
      if (box === undefined) {
        throw new Error('[FAIL-FAST] useInlineSize: a resize notification without a content box');
      }
      setSize(box.inlineSize);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}
