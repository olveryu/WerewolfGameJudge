/**
 * TabList looks: only the underline look scrolls sideways (a scrolling segmented track would fade
 * its own border and fill away with the edge fade), and that is a type error, not a runtime check.
 */
import { render, screen } from '@testing-library/react';

import { INLINE_SCROLLER_CLASS } from '../inlineScroller';
import { PanelDialog, PanelDialogTabBar } from '../PanelDialog';
import { TabList, Tabs } from '../Tabs';

const ITEMS = [{ value: 'a', label: '甲' }] as const;
const SCROLL_ITEMS = [
  { value: 'a', label: '甲' },
  { value: 'b', label: '乙' },
] as const;

describe('TabList look', () => {
  it('scrolls only in the underline look', () => {
    const segmentedScroll = (
      // @ts-expect-error The segmented track is drawn on the scroller: the edge fade would erase it.
      <TabList label="分类" variant="segmented" layout="scroll" items={ITEMS} />
    );
    const panelSegmentedScroll = (
      // @ts-expect-error A panel's own tab bar takes the same looks as TabList.
      <PanelDialogTabBar label="分类" variant="segmented" layout="scroll" items={ITEMS} />
    );
    expect([segmentedScroll, panelSegmentedScroll]).toHaveLength(2);
  });

  it('draws a scrolling underline list as the shared inline scroller', () => {
    render(
      <Tabs value="a" onValueChange={vi.fn()}>
        <TabList label="分类" variant="underline" layout="scroll" items={ITEMS} />
      </Tabs>,
    );
    expect(screen.getByRole('tablist', { name: '分类' })).toHaveClass(INLINE_SCROLLER_CLASS);
  });

  it('scrolls the tab list itself to reveal the selected tab', () => {
    const view = render(
      <div data-testid="outer">
        <Tabs value="a" onValueChange={vi.fn()}>
          <TabList label="分类" variant="underline" layout="scroll" items={SCROLL_ITEMS} />
        </Tabs>
      </div>,
    );
    const outer = screen.getByTestId('outer');
    const list = screen.getByRole('tablist', { name: '分类' });
    const selected = screen.getByRole('tab', { name: '乙' });
    Object.defineProperty(outer, 'scrollTop', { configurable: true, value: 72, writable: true });
    Object.defineProperty(list, 'scrollLeft', { configurable: true, value: 0, writable: true });
    list.getBoundingClientRect = () => new DOMRect(10, 0, 100, 40);
    selected.getBoundingClientRect = () => new DOMRect(90, 0, 50, 40);

    view.rerender(
      <div data-testid="outer">
        <Tabs value="b" onValueChange={vi.fn()}>
          <TabList label="分类" variant="underline" layout="scroll" items={SCROLL_ITEMS} />
        </Tabs>
      </div>,
    );

    expect(list.scrollLeft).toBe(30);
    expect(outer.scrollTop).toBe(72);
  });

  it('places a scrolling underline tab bar in the panel tab row', () => {
    render(
      <PanelDialog
        open
        title="公告"
        height="fit"
        unsavedChanges={null}
        onClose={vi.fn()}
        footer={null}
      >
        <Tabs value="a" onValueChange={vi.fn()}>
          <PanelDialogTabBar label="分类" variant="underline" layout="scroll" items={ITEMS} />
        </Tabs>
      </PanelDialog>,
    );
    expect(screen.getByRole('tablist', { name: '分类' })).toHaveClass(INLINE_SCROLLER_CLASS);
  });
});
