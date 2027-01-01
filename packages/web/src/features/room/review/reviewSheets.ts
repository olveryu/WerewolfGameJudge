import type { ReviewStagePageHandle } from './components/RoomReviewExportStage';
import { REVIEW_PAGE_MAX_HEIGHT } from './reportTheme';
import type { ReviewBlock, RoomReviewDocument, RoomReviewPage } from './types';

interface PrintUnit {
  readonly page: RoomReviewPage;
  readonly source: number;
}

/** Reading continuations are estimates. Measure the complete work before deciding to split it. */
function printUnits(document: RoomReviewDocument, indexes: readonly number[]): PrintUnit[] {
  const units: PrintUnit[] = [];
  for (const index of indexes) {
    const page = document.pages[index];
    if (!page) throw new Error(`[FAIL-FAST] Review ${document.fileStem} has no page ${index}`);
    const previous = units.at(-1);
    if (previous && page.relay && previous.page.relay?.key === page.relay.key) {
      units[units.length - 1] = {
        source: previous.source,
        page: { ...previous.page, blocks: [...previous.page.blocks, ...page.blocks] },
      };
    } else {
      const { continuation: _continuation, ...completePage } = page;
      units.push({ page: completePage, source: index });
    }
  }
  return units;
}

/** Pack consecutive, indivisible items without rounding each item's fractional height up. */
function packReviewSheets(heights: readonly number[], limit = REVIEW_PAGE_MAX_HEIGHT) {
  const sheets: number[][] = [];
  let height = 0;
  let sheet: number[] = [];
  for (const [index, item] of heights.entries()) {
    if (!Number.isFinite(item) || item < 0 || item > limit) {
      throw new Error(`[FAIL-FAST] Invalid review item height ${item} for ${limit}px sheet`);
    }
    if (!sheet.length || height + item > limit) {
      sheet = [];
      sheets.push(sheet);
      height = 0;
    }
    sheet.push(index);
    height += item;
  }
  return sheets;
}

/** History reports may outgrow a sheet. Keep section headings with their first record. */
function splitHistory(blocks: readonly ReviewBlock[]): readonly (readonly ReviewBlock[])[] {
  const sections: ReviewBlock[][] = [];
  for (const block of blocks) {
    const last = sections.at(-1);
    if (!last || block.kind === 'section') sections.push([block]);
    else last.push(block);
  }
  if (sections.length > 1) return sections;
  const timeline = blocks.find((block) => block.kind === 'timeline' || block.kind === 'elections');
  if (!timeline || timeline.steps.length < 2) return [];
  const middle = Math.ceil(timeline.steps.length / 2);
  const at = blocks.indexOf(timeline);
  const slice = (start: number, end?: number): ReviewBlock =>
    timeline.kind === 'timeline'
      ? { kind: 'timeline', steps: timeline.steps.slice(start, end) }
      : { ...timeline, steps: timeline.steps.slice(start, end) };
  return [
    [...blocks.slice(0, at), slice(0, middle)],
    [slice(middle), ...blocks.slice(at + 1)],
  ];
}

function splitWork(
  unit: PrintUnit,
  handle: ReviewStagePageHandle,
  overBytes: boolean,
): PrintUnit[] {
  const { page, source } = unit;
  const part = (blocks: readonly ReviewBlock[], index: number) => ({
    source,
    page: { ...page, key: `${page.key}:sheet-${index + 1}`, blocks },
  });
  if (!page.relay) {
    const sections = splitHistory(page.blocks);
    if (sections.length) return sections.map(part);
  }
  const legs = Array.from(handle.element.querySelectorAll('.review-body > .gallery-relay-entry'));
  const bounds = legs.map((leg) => leg.getBoundingClientRect());
  const [first, second] = bounds;
  const last = bounds.at(-1);
  if (!page.relay || legs.length !== page.blocks.length || !first || !second || !last) {
    if (overBytes) throw new Error(`[FAIL-FAST] Review unit ${page.key} exceeds the upload limit`);
    throw new Error(
      `[FAIL-FAST] Review page ${page.key} is ${Math.round(handle.height)}px tall; pages are capped at ${REVIEW_PAGE_MAX_HEIGHT}px`,
    );
  }
  if (overBytes) {
    const middle = Math.ceil(legs.length / 2);
    return [part(page.blocks.slice(0, middle), 0), part(page.blocks.slice(middle), 1)];
  }
  const gap = second.top - first.bottom;
  const overhead = handle.height - (last.bottom - first.top);
  const parts = packReviewSheets(
    bounds.map(({ height }) => height + gap),
    REVIEW_PAGE_MAX_HEIGHT - overhead + gap,
  );
  if (parts.length < 2) throw new Error(`[FAIL-FAST] Cannot split review work ${page.key}`);
  return parts.map((indexes, index) => {
    const [start] = indexes;
    if (start === undefined) throw new Error('[FAIL-FAST] Empty relay continuation');
    return part(page.blocks.slice(start, start + indexes.length), index);
  });
}

type Mount = (
  document: RoomReviewDocument,
  groups: readonly (readonly number[])[],
) => Promise<ReadonlyMap<string, ReviewStagePageHandle>>;

/** Lay out actual, decoded content. Recheck continuation headers and the final grouped layout. */
export async function layoutReviewSheets(
  document: RoomReviewDocument,
  indexes: readonly number[],
  mount: Mount,
  oversized: ReadonlySet<string>,
) {
  let units = printUnits(document, indexes);
  for (;;) {
    const pages = units.map((unit) => {
      const { page, source } = unit;
      const siblings = units.filter((other) => other.source === source);
      return siblings.length === 1
        ? page
        : { ...page, continuation: { part: siblings.indexOf(unit) + 1, total: siblings.length } };
    });
    const printed = { ...document, pages };
    // A single drawing still carries its original n/N in the exported heading.
    const single = units.length === 1 ? units[0] : undefined;
    const handles =
      single && !single.page.relay && document.pages[single.source]?.key === single.page.key
        ? await mount(document, [[single.source]])
        : await mount(printed, [pages.map((_, index) => index)]);
    const measured = units.map(({ page }) => {
      const handle = handles.get(page.key);
      if (!handle) throw new Error(`[FAIL-FAST] Missing review page ${page.key}`);
      return handle;
    });
    if (
      measured.some(({ height }) => height > REVIEW_PAGE_MAX_HEIGHT) ||
      units.some(({ page }) => oversized.has(page.key))
    ) {
      units = units.flatMap((unit, index) => {
        const handle = measured[index];
        if (!handle) throw new Error(`[FAIL-FAST] Missing review measurement ${index}`);
        const overBytes = oversized.has(unit.page.key);
        return handle.height > REVIEW_PAGE_MAX_HEIGHT || overBytes
          ? splitWork(unit, handle, overBytes)
          : [unit];
      });
      continue;
    }
    const groups = packReviewSheets(measured.map(({ height }) => height));
    const final =
      groups.length === 1 || groups.length === pages.length
        ? handles
        : await mount(printed, groups);
    return groups.map((group) => {
      const items = group.map((i) => {
        const unit = units[i];
        if (!unit) throw new Error(`[FAIL-FAST] Missing review unit ${i}`);
        const handle = final.get(unit.page.key);
        if (!handle) throw new Error(`[FAIL-FAST] Missing review unit ${unit.page.key}`);
        return { ...handle, source: unit.source, key: unit.page.key };
      });
      const [first] = items;
      if (!first) throw new Error('[FAIL-FAST] Empty review sheet');
      const element = items.length === 1 ? first.element : first.element.parentElement;
      if (!element) throw new Error('[FAIL-FAST] Detached review sheet');
      const height = element.getBoundingClientRect().height;
      if (height > REVIEW_PAGE_MAX_HEIGHT)
        throw new Error(`[FAIL-FAST] Review sheet exceeds ${REVIEW_PAGE_MAX_HEIGHT}px`);
      return { element, height, items };
    });
  }
}
