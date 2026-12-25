/**
 * TabList looks: underline and seal lists scroll sideways (a scrolling segmented track would fade
 * its own border and fill away with the edge fade), and that is a type error, not a runtime check.
 */
import { render, screen } from '@testing-library/react';

import { INLINE_SCROLLER_CLASS } from '../inlineScroller';
import { PanelDialog, PanelDialogTabBar } from '../PanelDialog';
import { SegmentedChoice, TabList, Tabs } from '../Tabs';

const ITEMS = [{ value: 'a', label: '甲' }] as const;

describe('TabList look', () => {
  it('rejects a scrolling segmented track', () => {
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

  it.each(['underline', 'seal'] as const)(
    'places a scrolling %s tab bar in the panel tab row',
    (variant) => {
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
            <PanelDialogTabBar label="分类" variant={variant} layout="scroll" items={ITEMS} />
          </Tabs>
        </PanelDialog>,
      );
      expect(screen.getByRole('tablist', { name: '分类' })).toHaveClass(INLINE_SCROLLER_CLASS);
    },
  );

  it('names a segmented tab by its team tone, from the closed tone set only', () => {
    render(
      <Tabs value="blue" onValueChange={vi.fn()}>
        <TabList
          label="队伍"
          variant="segmented"
          items={[
            { value: 'blue', label: '蓝队', tone: 'teamA' },
            { value: 'purple', label: '紫队', tone: 'teamB' },
          ]}
        />
      </Tabs>,
    );
    expect(screen.getByRole('tab', { name: '蓝队' })).toHaveAttribute('data-tone', 'teamA');
    expect(screen.getByRole('tab', { name: '紫队' })).toHaveAttribute('data-tone', 'teamB');
    const rawColour = (
      <TabList
        label="队伍"
        variant="segmented"
        // @ts-expect-error A tone is one of the named sides, never a raw colour.
        items={[{ value: 'x', label: '甲', tone: '#123456' }]}
      />
    );
    expect(rawColour).toBeDefined();
  });

  it('names a segmented choice by its team tone, the same closed set as the tabs', () => {
    render(
      <SegmentedChoice
        label="以往线索"
        value="blue"
        options={[
          { value: 'blue', label: '蓝队', tone: 'teamA' },
          { value: 'purple', label: '紫队', tone: 'teamB' },
        ]}
        onValueChange={vi.fn()}
      />,
    );
    expect(screen.getByRole('radio', { name: '蓝队' }).closest('.tab')).toHaveAttribute(
      'data-tone',
      'teamA',
    );
    expect(screen.getByRole('radio', { name: '紫队' }).closest('.tab')).toHaveAttribute(
      'data-tone',
      'teamB',
    );
  });
});
