/**
 * EncyclopediaShell — shared segmented encyclopedia page: header with the active segment's
 * actions, the segment tabs, and the active segment's content. Segment contents and header
 * actions come from the game binding; the "roles" segment machinery (state hook, content,
 * header actions) is shared too and assembled by the binding.
 */
import './Encyclopedia.css';

import { type ReactNode, useState } from 'react';

import { PanelDialogTabBar, PanelHeaderActions } from '@/components/PanelDialog';
import { ScreenHeader } from '@/components/ScreenHeader';
import { TabList, TabPanel, Tabs } from '@/components/Tabs';
import { TESTIDS } from '@/testids';

export interface EncyclopediaSegment {
  readonly key: string;
  readonly label: string;
}

interface EncyclopediaShellProps {
  /** Header title (e.g. 「狼人杀玩法」). */
  readonly title: string;
  readonly testId?: string;
  /**
   * Where Back goes when the page was opened directly; `null`: the page is the content of a room's
   * `PanelDialog`, whose fixed tab row carries the segment tabs (`PanelDialogTabBar`).
   */
  readonly parentPath: string | null;
  /** Segments in order. */
  readonly segments: readonly EncyclopediaSegment[];
  readonly initialTab: string;
  /** Renders one segment's content by key. */
  readonly renderSegment: (segmentKey: string) => ReactNode;
  /** Header actions per segment key; a segment without an entry has none. */
  readonly segmentHeaderActions?: Readonly<Record<string, ReactNode>>;
}

/** Segmented encyclopedia page. */
export function EncyclopediaShell({
  title,
  testId,
  parentPath,
  segments,
  initialTab,
  renderSegment,
  segmentHeaderActions,
}: EncyclopediaShellProps) {
  const [activeTab, setActiveTab] = useState(initialTab);
  const segmentItems = segments.map((segment) => ({
    value: segment.key,
    label: segment.label,
    testId: TESTIDS.encyclopediaSegment(segment.key),
  }));

  const actions = segmentHeaderActions?.[activeTab];
  const categories = {
    label: title,
    variant: 'seal',
    layout: 'wrap',
    items: segmentItems,
  } as const;
  return (
    <div
      className={parentPath === null ? 'panel-page-content' : 'encyclopedia-page'}
      data-testid={testId}
    >
      {parentPath === null ? (
        <PanelHeaderActions>{actions}</PanelHeaderActions>
      ) : (
        <ScreenHeader title={title} parentPath={parentPath}>
          {actions}
        </ScreenHeader>
      )}
      <div className="encyclopedia-tabs">
        <Tabs value={activeTab} onValueChange={setActiveTab} fill>
          {parentPath === null ? (
            <PanelDialogTabBar {...categories} />
          ) : (
            <div className="encyclopedia-segments">
              <TabList {...categories} />
            </div>
          )}
          <TabPanel value={activeTab} fill>
            {renderSegment(activeTab)}
          </TabPanel>
        </Tabs>
      </div>
    </div>
  );
}
