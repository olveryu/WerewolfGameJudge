/** Browser probe: move only user-scrollable ancestors, never hidden overflow. */
export function probeTargets(elements: Element[], focus: boolean) {
  const previous = document.activeElement;
  const problems: string[] = [];
  for (const element of elements) {
    if (!(element instanceof HTMLElement)) throw new Error('Expected an HTML target');
    const id = element.dataset.testid ?? element.tagName;
    const saved = new Map<HTMLElement, number>();
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      const viewport = parent === document.scrollingElement;
      const overflow = getComputedStyle(parent).overflowY;
      if (!/^(auto|scroll)$/.test(overflow) && !(viewport && overflow === 'visible')) continue;
      const pinned = parent.querySelector(':scope > .pinned-end-row');
      if (pinned?.contains(element)) continue;
      const top = viewport ? 0 : parent.getBoundingClientRect().top + parent.clientTop;
      const usableHeight = parent.clientHeight - (pinned?.getBoundingClientRect().height ?? 0);
      const box = element.getBoundingClientRect();
      saved.set(parent, parent.scrollTop);
      parent.scrollTo({
        top: parent.scrollTop + box.top - top + (box.height - usableHeight) / 2,
        behavior: 'instant',
      });
    }
    if (focus && !element.matches(':disabled')) {
      element.focus({ preventScroll: true });
      if (document.activeElement !== element || element.tabIndex < 0) problems.push(`${id}: focus`);
    }
    const box = element.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    if (!element.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
      problems.push(`${id}: hidden`);
    if (box.left < -1 || box.top < -1 || box.right > innerWidth + 1 || box.bottom > innerHeight + 1)
      problems.push(`${id}: clipped`);
    for (const [dx, dy] of [
      [0, 0],
      [21, 0],
      [-21, 0],
      [0, 21],
      [0, -21],
    ] as const) {
      if (!element.contains(document.elementFromPoint(x + dx, y + dy)))
        problems.push(`${id}: blocked at ${dx},${dy}`);
    }
    for (const [parent, top] of saved) parent.scrollTo({ top, behavior: 'instant' });
  }
  if (previous instanceof HTMLElement && previous !== document.body)
    previous.focus({ preventScroll: true });
  else if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  return problems;
}
