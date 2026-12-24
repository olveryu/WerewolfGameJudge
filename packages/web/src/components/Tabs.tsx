/**
 * The one tabs implementation (Ark UI tabs: roving focus, arrow/Home/End keys, tab ↔ panel ids).
 * `Tabs` holds the value, `TabList` draws the triggers, `TabPanel` is the
 * content of the active tab. Spacing around the list belongs to the caller's layout.
 *
 * The segmented look is also the one look of two controls that are not tabs: `SegmentedChoice`, a
 * single choice of a value with no panel (a radio group: Ark segment group over native radios),
 * and `SegmentedLinks`, page navigation (links, the current one marked). All three draw the same
 * track and keys from Tabs.css.
 */
import './Tabs.css';

import { SegmentGroup } from '@ark-ui/react/segment-group';
import { Tabs as ArkTabs, useTabsContext } from '@ark-ui/react/tabs';
import { type ReactNode, use, useEffect, useRef } from 'react';
import { Link } from 'react-router';

import type { TeamTone } from '@/theme/colors';

import { INLINE_SCROLLER_CLASS } from './inlineScroller';
import { PanelPageSlotsContext } from './panelSlots';

/**
 * Accent of a tab; the primary colour when omitted. A faction tones an underline tab (its bar,
 * label and tint); a team of a two-team game tones a segmented tab (the selected label, on a plain
 * block over a receded track).
 */
export type TabTone = 'wolf' | 'god' | 'villager' | 'third' | TeamTone;

export interface TabItem {
  readonly value: string;
  readonly label: ReactNode;
  /** An icon before the label. */
  readonly icon?: ReactNode;
  /** A trailing element after the label (a count, an unread dot). */
  readonly trailing?: ReactNode;
  readonly tone?: TabTone;
  readonly testId?: string;
}

/**
 * The tabs root. `fill` makes it a column that takes the remaining height of its parent; `lazy`
 * mounts a panel only while its tab is selected (panels that load or fetch on mount);
 * `manualActivation` selects a focused tab only on Enter/Space (tabs whose panel is costly).
 */
export function Tabs({
  value,
  onValueChange,
  fill = false,
  lazy = false,
  manualActivation = false,
  children,
}: {
  readonly value: string;
  readonly onValueChange: (value: string) => void;
  readonly fill?: boolean;
  readonly lazy?: boolean;
  readonly manualActivation?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <ArkTabs.Root
      className="tabs"
      data-fill={fill}
      value={value}
      onValueChange={(details) => onValueChange(details.value)}
      lazyMount={lazy}
      unmountOnExit={lazy}
      activationMode={manualActivation ? 'manual' : 'automatic'}
    >
      {children}
    </ArkTabs.Root>
  );
}

/** Scrolls a sideways-scrolling tab list, and only it, so its selected tab is fully visible. */
function useSelectedTabInView(isScrolling: boolean, value: string | null) {
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isScrolling) return;
    listRef.current
      ?.querySelector('[role="tab"][aria-selected="true"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest', container: 'nearest' });
  }, [isScrolling, value]);
  return listRef;
}

/**
 * How a tab list looks. `segmented`: a pill track whose selected tab is raised (page sections).
 * `underline`: tabs with a bar under the selected one (categories inside a card).
 * `seal`: player categories with a vermilion ring around the label and count.
 * `layout`: `fill` shares the row between the tabs; `scroll` keeps each tab at its own width
 * (long names end in an ellipsis) and scrolls the row sideways, fading the edge that has more tabs
 * beyond it (`INLINE_SCROLLER_CLASS`); `wrap` moves whole tabs to the next line.
 *
 * Only underline and seal lists scroll. The fade is a mask on the scrolling element, and the segmented
 * track (its border and fill) is drawn on that same element, so a scrolling segmented list would
 * fade its own track away at both edges; a segmented control is a few values that all fit. A
 * choice with more values than fit a phone row is a drop-down (`OptionSelect`, `LabeledSelect`:
 * a trigger opening a pick sheet of every value), not a sideways row (docs/DESIGN.md "Choosing
 * among values"): the scrolling layout is for panels the user moves between, not for picking.
 */
export type TabListLook =
  | { readonly variant: 'segmented'; readonly layout?: 'fill' }
  | { readonly variant: 'underline'; readonly layout?: 'fill' | 'scroll' }
  | { readonly variant: 'seal'; readonly layout: 'wrap' | 'scroll' };

/** What a tab list shows: its accessible name and its tabs. */
export interface TabListContent {
  readonly label: string;
  readonly items: readonly TabItem[];
  readonly testId?: string;
}

export type TabListProps = TabListLook &
  TabListContent & {
    /** Tabs that switch one section of a panel's content, in place (see `TabList`). */
    readonly scope?: 'section';
    /**
     * Every tab is unavailable: work that the selected tab's content belongs to is running — the
     * page's key group is `held` (keyPress.ts), or the page is in a running phase of its own (the
     * gacha page while a pack is being opened). Natively disabled, like the group's other keys.
     */
    readonly disabled?: boolean;
  };

/**
 * The tab triggers, in one of the looks of `TabListLook`. The selected tab of a sideways-scrolling
 * list is kept in view.
 *
 * In a PanelDialog body a tab list is either the panel's own tabs, drawn by `PanelDialogTabBar` in
 * the panel's fixed tab row, or `scope="section"`: tabs that switch one section of the content (a
 * card's categories, a titled section's views) and stay in place. Anything else fails fast.
 */
export function TabList({
  label,
  variant,
  layout = 'fill',
  scope,
  items,
  testId,
  disabled = false,
}: TabListProps) {
  const panelPage = use(PanelPageSlotsContext);
  if (panelPage !== null && scope !== 'section') {
    throw new Error(
      `[FAIL-FAST] TabList "${label}" is in a PanelDialog body: a panel's own tabs are PanelDialogTabBar; tabs of one section pass scope="section"`,
    );
  }
  const { value } = useTabsContext();
  const listRef = useSelectedTabInView(layout === 'scroll', value);
  return (
    <ArkTabs.List
      ref={listRef}
      className={layout === 'scroll' ? `tab-list ${INLINE_SCROLLER_CLASS}` : 'tab-list'}
      data-variant={variant}
      data-layout={layout}
      // The Indicator takes the selected tab's tone (Tabs.css).
      data-tone={items.find((item) => item.value === value)?.tone}
      aria-label={label}
      data-testid={testId}
    >
      {items.map((item) => (
        <ArkTabs.Trigger
          key={item.value}
          value={item.value}
          disabled={disabled}
          className="tab"
          data-press
          data-tone={item.tone}
          data-testid={item.testId}
        >
          {item.icon}
          <span className="tab-label">{item.label}</span>
          {item.trailing}
        </ArkTabs.Trigger>
      ))}
      {/* Under reduced motion it moves in --duration-instant: a zero-length transition fires no
          transitionend, so zag keeps will-change until the next switch — a layout property's
          will-change builds no layer, nothing visible (Tabs.css .tab-indicator). */}
      {variant !== 'seal' && <ArkTabs.Indicator className="tab-indicator" />}
    </ArkTabs.List>
  );
}

/** The content of one tab; `fill` makes it a column that takes the remaining height. */
export function TabPanel({
  value,
  fill = false,
  testId,
  children,
}: {
  readonly value: string;
  readonly fill?: boolean;
  readonly testId?: string;
  readonly children: ReactNode;
}) {
  const tabs = useTabsContext();
  return (
    <ArkTabs.Content
      className="tab-panel"
      data-fill={fill}
      value={value}
      hidden={tabs.value !== value}
      data-testid={testId}
    >
      {children}
    </ArkTabs.Content>
  );
}

export interface SegmentedOption<Value extends string> {
  readonly value: Value;
  readonly label: ReactNode;
  readonly testId?: string;
  /** The side this value names (a team): its label carries the side's colour, as on `Tabs`. */
  readonly tone?: TabTone;
}

/**
 * How a segmented choice is named: by its own `label`, or by visible text on the page
 * (`labelledBy`, the id of a settings row's title), never both.
 */
type SegmentedChoiceName =
  | { readonly label: string; readonly labelledBy?: never }
  | { readonly labelledBy: string; readonly label?: never };

/**
 * A single choice among a few values that are all visible (a time range, a frame rate): a radio
 * group in the segmented look, one Tab stop, arrows move and select. It holds no panel; use `Tabs`
 * when each value shows its own content and `SegmentedLinks` when each value is a page.
 *
 * `vertical` stacks the values (labels too long to share a narrow column). `surface="stage"` draws
 * it on a dark full-screen stage (the identity card): the stage root names its colours through the
 * same `--stage-key-*` properties as the shared `Button`'s `stage-secondary` key (Tabs.css).
 */
export function SegmentedChoice<Value extends string>({
  label,
  labelledBy,
  value,
  options,
  onValueChange,
  testId,
  describedBy,
  variant = 'segmented',
  orientation = 'horizontal',
  surface = 'page',
}: SegmentedChoiceName & {
  /** Id of the text that explains the choice (the settings row's hint), read with the group. */
  readonly describedBy?: string;
  readonly variant?: 'segmented' | 'seal';
  readonly value: Value;
  readonly options: readonly SegmentedOption<Value>[];
  readonly onValueChange: (value: Value) => void;
  readonly testId?: string;
  readonly orientation?: 'horizontal' | 'vertical';
  readonly surface?: 'page' | 'stage';
}) {
  return (
    <SegmentGroup.Root
      className="tab-list"
      data-variant={variant}
      data-layout="fill"
      data-surface={surface}
      orientation={orientation}
      aria-label={label}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      data-testid={testId}
      value={value}
      onValueChange={(details) => {
        const picked = options.find((option) => option.value === details.value);
        if (picked !== undefined) onValueChange(picked.value);
      }}
    >
      {options.map((option) => (
        <SegmentGroup.Item
          key={option.value}
          value={option.value}
          className="tab"
          data-press
          data-tone={option.tone}
          data-testid={option.testId}
        >
          <SegmentGroup.ItemText className="tab-label">{option.label}</SegmentGroup.ItemText>
          <SegmentGroup.ItemHiddenInput />
        </SegmentGroup.Item>
      ))}
      {/* The stage has its own choreography: its checked value paints its own face, no Indicator. */}
      {surface === 'page' && variant === 'segmented' && (
        <SegmentGroup.Indicator className="tab-indicator" />
      )}
    </SegmentGroup.Root>
  );
}

export interface SegmentedLink {
  readonly to: string;
  readonly label: ReactNode;
  readonly isCurrent: boolean;
}

/**
 * Page navigation in the segmented look: links, the current page marked with `aria-current`.
 * Navigation replaces the history entry (section switches, not new pages).
 */
export function SegmentedLinks({
  label,
  links,
}: {
  readonly label: string;
  readonly links: readonly SegmentedLink[];
}) {
  return (
    <nav className="tab-list" data-variant="segmented" data-layout="fill" aria-label={label}>
      {links.map((link) => (
        <Link
          key={link.to}
          to={link.to}
          replace
          className="tab"
          data-press
          aria-current={link.isCurrent ? 'page' : undefined}
        >
          <span className="tab-label">{link.label}</span>
        </Link>
      ))}
    </nav>
  );
}
