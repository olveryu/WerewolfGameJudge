/**
 * KeyRoleRow — a folded board card's one row of key-role chips, then 「+N」 for the special roles
 * the chips leave out (a role held twice counts in N). How many chips show is measured, never
 * estimated, as priority+ rows do it (rc-overflow, antd's measured ellipsis): a hidden layer draws
 * every chip and every 「+N」 the row may end with, unwrapped and in the row's own classes, and the
 * row shows the most chips that end, with the 「+N」 they leave, inside its width. The layer is
 * measured again whenever the row or the layer resizes (a font arriving, the viewport turning).
 *
 * Every width is a layout box (`clientWidth`, `offsetLeft`, `offsetWidth`), which a transform such
 * as a dialog's pop-in scale does not change, so the first measure and the later ones agree.
 */
import { useLayoutEffect, useRef, useState } from 'react';

import { FactionChip } from '@/components/FactionChip';
import {
  FACTION_COLOR_MAP,
  type TemplateRoleItem,
} from '@/games/werewolf/screens/ConfigScreen/configHelpers';

/**
 * The most leading chips the row shows: chip `k - 1` ends at `chipEnds[k - 1]` from the row's
 * start, and `restStep(k)` is what the 「+N」 after `k` chips adds (its gap and its width; 0 when no
 * role is left). With no chip at all only the 「+N」 shows.
 */
export function fitKeyRoleChips(
  rowWidth: number,
  chipEnds: readonly number[],
  restStep: (shown: number) => number,
): number {
  return chipEnds.findLastIndex((end, index) => end + restStep(index + 1) <= rowWidth) + 1;
}

/** The chip counts that leave a special role for 「+N」, fewest chips first. */
function restCountsOf(chipCount: number, specialCount: number): number[] {
  return Array.from({ length: chipCount + 1 }, (_, count) => count).filter(
    (count) => specialCount - count > 0,
  );
}

function KeyRoleChip({ item }: { readonly item: TemplateRoleItem }) {
  return (
    <span className="board-card-key-role">
      <FactionChip label={item.displayName} tone={FACTION_COLOR_MAP[item.faction]} fill="brush" />
    </span>
  );
}

/** Where the layer's element at `index` ends, from the layer's start. */
function endInLayer(layer: HTMLElement, index: number): number {
  const element = layer.children.item(index);
  if (!(element instanceof HTMLElement)) {
    throw new Error(`[FAIL-FAST] KeyRoleRow: the measure layer has no element at ${index}`);
  }
  return element.offsetLeft + element.offsetWidth;
}

interface KeyRoleRowProps {
  /** Every distinct key role of the board (at least one), in the order the chips name them. */
  readonly keyRoles: readonly [TemplateRoleItem, ...TemplateRoleItem[]];
  /** The board's special roles, counting a role held twice: what the chips and 「+N」 account for. */
  readonly specialCount: number;
}

export function KeyRoleRow({ keyRoles, specialCount }: KeyRoleRowProps) {
  const row = useRef<HTMLSpanElement>(null);
  const layer = useRef<HTMLSpanElement>(null);
  const chipCount = keyRoles.length;
  const [shown, setShown] = useState(chipCount);

  useLayoutEffect(() => {
    const rowElement = row.current;
    const layerElement = layer.current;
    if (rowElement === null || layerElement === null) {
      throw new Error('[FAIL-FAST] KeyRoleRow: the row or its measure layer is not mounted');
    }
    const restCounts = restCountsOf(chipCount, specialCount);
    const measure = () => {
      const chipEnds = Array.from({ length: chipCount }, (_, index) =>
        endInLayer(layerElement, index),
      );
      // The layer draws the chips, then the 「+N」 in the order of restCounts, each after the
      // element before it: the step from that element's end is the 「+N」's gap and width.
      const restStep = (count: number) => {
        const restIndex = restCounts.indexOf(count);
        if (restIndex === -1) return 0;
        const index = chipCount + restIndex;
        return endInLayer(layerElement, index) - endInLayer(layerElement, index - 1);
      };
      // The row draws no padding, so its client width is its content box.
      setShown(fitKeyRoleChips(rowElement.clientWidth, chipEnds, restStep));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(rowElement);
    observer.observe(layerElement);
    return () => observer.disconnect();
  }, [chipCount, specialCount]);

  const rest = specialCount - shown;
  return (
    <span className="board-card-key-roles" ref={row}>
      {keyRoles.slice(0, shown).map((item) => (
        <KeyRoleChip key={item.roleId} item={item} />
      ))}
      {rest > 0 && <span className="board-card-key-role-more">+{rest}</span>}
      <span className="board-card-key-roles-layer" ref={layer} aria-hidden>
        {keyRoles.map((item) => (
          <KeyRoleChip key={item.roleId} item={item} />
        ))}
        {restCountsOf(chipCount, specialCount).map((count) => (
          <span key={count} className="board-card-key-role-more">
            +{specialCount - count}
          </span>
        ))}
      </span>
    </span>
  );
}
