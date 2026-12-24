/**
 * Product announcement modal composed with game-owned announcement tabs. The changelog tab leads
 * the tab bar and is the default page — opening the modal (including the post-update What's New
 * flow) lands on the update log; game-owned tabs and feedback follow it.
 */
import './AnnouncementModal.css';

import { Suspense, useState } from 'react';

import { PanelDialog, PanelDialogTabBar } from '@/components/PanelDialog';
import { PlacedHeading } from '@/components/SectionHeading';
import { Spinner } from '@/components/Spinner';
import { TabPanel, Tabs } from '@/components/Tabs';
import { ANNOUNCEMENT_VERSIONS, ANNOUNCEMENTS } from '@/config/announcements';
import { useAuthContext } from '@/contexts/AuthContext';
import { FeedbackTab } from '@/features/feedback/components/FeedbackTab';
import { useUnreadFeedback } from '@/features/feedback/queries/useUnreadFeedback';
import type { ClientGameAnnouncementTab } from '@/games/catalog';
import { TESTIDS } from '@/testids';

const CHANGELOG_TAB = 'changelog';
const FEEDBACK_TAB = 'feedback';

interface AnnouncementModalProps {
  readonly open: boolean;
  /** After the exit has played (`useOverlayContent`). */
  readonly onExitComplete: () => void;
  readonly gameTabs: readonly ClientGameAnnouncementTab[];
  readonly onClose: () => void;
}

function ChangelogList() {
  return (
    <>
      {ANNOUNCEMENT_VERSIONS.map((version) => {
        const announcement = ANNOUNCEMENTS[version];
        if (announcement === undefined) {
          throw new Error(`[FAIL-FAST] Missing announcement content for ${version}`);
        }
        return (
          <section key={version} className="announcement-section">
            <PlacedHeading className="announcement-section-title ink-underline">
              {announcement.title}
            </PlacedHeading>
            <ul className="ink-ticks" role="list">
              {announcement.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}

/** "公告与反馈" modal: changelog, game-owned tabs, then feedback. */
export function AnnouncementModal({
  open,
  onExitComplete,
  gameTabs,
  onClose,
}: AnnouncementModalProps) {
  const { user } = useAuthContext();
  const { data: unreadFeedbackCount, setUnreadFeedbackCount } = useUnreadFeedback();
  const hasUnreadFeedback = unreadFeedbackCount !== undefined && unreadFeedbackCount > 0;
  const [activeTab, setActiveTab] = useState(CHANGELOG_TAB);

  return (
    <PanelDialog
      height="expandable"
      unsavedChanges={null}
      open={open}
      title="公告与反馈"
      onClose={onClose}
      onExitComplete={onExitComplete}
      closeLabel="关闭公告"
      closeTestId={TESTIDS.homeAnnouncementCloseButton}
      footer={null}
    >
      <Tabs value={activeTab} onValueChange={setActiveTab} lazy>
        <PanelDialogTabBar
          label="公告与反馈"
          variant="underline"
          layout="scroll"
          items={[
            {
              value: CHANGELOG_TAB,
              label: '更新日志',
              testId: TESTIDS.homeAnnouncementTab(CHANGELOG_TAB),
            },
            ...gameTabs.map((tab) => ({
              value: tab.key,
              label: tab.label,
              testId: TESTIDS.homeAnnouncementTab(tab.key),
            })),
            {
              value: FEEDBACK_TAB,
              label: '意见反馈',
              testId: TESTIDS.homeAnnouncementTab(FEEDBACK_TAB),
              trailing: hasUnreadFeedback ? (
                <span className="announcement-tab-dot" aria-label="有新回复" role="img" />
              ) : undefined,
            },
          ]}
        />

        <TabPanel value={CHANGELOG_TAB}>
          <ChangelogList />
        </TabPanel>
        {gameTabs.map((tab) => (
          <TabPanel key={tab.key} value={tab.key}>
            <Suspense fallback={<Spinner label={`加载${tab.label}`} />}>
              <tab.Content />
            </Suspense>
          </TabPanel>
        ))}
        <TabPanel value={FEEDBACK_TAB}>
          <FeedbackTab
            key={user?.id ?? 'signed-out'}
            userId={user?.id ?? null}
            onUnreadChange={setUnreadFeedbackCount}
          />
        </TabPanel>
      </Tabs>
    </PanelDialog>
  );
}
