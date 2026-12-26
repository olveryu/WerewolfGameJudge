/** One collapsible public configuration card for every game's room. */
import './RoomGameSummary.css';

import { type ReactNode, useId, useState } from 'react';

import ballot from '@/assets/journal/ballot.webp';
import book from '@/assets/journal/book.webp';
import dice from '@/assets/journal/dice.svg';
import flag from '@/assets/journal/flag.svg';
import quill from '@/assets/journal/quill.webp';
import brush from '@/assets/journal/setting-brush.webp';
import cards from '@/assets/journal/setting-cards.webp';
import lamp from '@/assets/journal/setting-lamp.webp';
import moon from '@/assets/journal/setting-moon.webp';
import potion from '@/assets/journal/setting-potion.webp';
import sand from '@/assets/journal/setting-sand.webp';
import scroll from '@/assets/journal/setting-scroll.webp';
import star from '@/assets/journal/setting-star.webp';
import { GameFlowStrip, type RuleFlow } from '@/components/GameRules';
import { InkIcon } from '@/components/InkIcon';
import { InkWash } from '@/components/InkWash';
import { Pressable } from '@/components/Pressable';
import { PlacedHeading } from '@/components/SectionHeading';
import type { BoardInfoSection } from '@/features/room/model/BoardInfoSection';
import { formatRoomGameTitle, type RoomGameSetting } from '@/features/room/model/RoomGameSetting';
import { TESTIDS } from '@/testids';

import { BoardInfoContent } from './BoardInfoContent';

/** Only configured public roles select the lineup, never a game name or other summary content. */
export interface RoomLineup {
  readonly sections: readonly BoardInfoSection[];
  readonly onRolePress: (roleId: string) => void;
}

/** Games supply public content and intents, never another header or configuration frame. */
export function RoomGameSummary({
  title,
  lineup,
  playerCount,
  settings = [],
  collapsed = false,
  children,
  testId,
}: {
  /** Game name only; the shared card formats the player count. */
  readonly title: string;
  readonly lineup?: RoomLineup | null;
  readonly playerCount: number;
  /** Public settings only; introductions belong in the guide. */
  readonly settings?: readonly RoomGameSetting[];
  /** Phase default; a manual choice overrides it for the rest of the visit. */
  readonly collapsed?: boolean;
  readonly children?: ReactNode;
  readonly testId?: string;
}) {
  const contentId = useId();
  const [userCollapsed, setUserCollapsed] = useState<boolean | null>(null);
  const isCollapsed = userCollapsed ?? collapsed;
  const roles = lineup?.sections.some((section) => section.items.length > 0) ? lineup : null;
  const hasContent = roles !== null || settings.length > 0 || children != null;
  const toggle = () => setUserCollapsed(!isCollapsed);
  const gameTitle = formatRoomGameTitle(title, playerCount);
  const heading = roles ? '本局板子' : gameTitle;
  return (
    <div
      role={roles ? 'group' : undefined}
      className="room-game-summary"
      data-layout={roles ? 'lineup' : 'card'}
      data-testid={testId}
      aria-label={roles ? gameTitle : undefined}
    >
      <div className="room-game-summary-row ink-scene">
        <PlacedHeading
          className="room-game-summary-title"
          data-testid={TESTIDS.roomGameSummaryTitle}
        >
          {hasContent ? (
            <Pressable
              pressFeedback="face"
              fullWidth
              aria-expanded={!isCollapsed}
              aria-controls={contentId}
              onClick={toggle}
            >
              <span className="room-game-summary-toggle">{heading}</span>
            </Pressable>
          ) : (
            heading
          )}
        </PlacedHeading>
        {hasContent && (
          <Pressable
            pressFeedback="face"
            aria-label={isCollapsed ? '展开配置' : '收起配置'}
            aria-expanded={!isCollapsed}
            aria-controls={contentId}
            onClick={toggle}
          >
            <span className="room-game-summary-chevron" aria-hidden>
              {isCollapsed ? '展开' : '收起'}
              {isCollapsed ? <InkIcon name="down" /> : <InkIcon name="up" />}
            </span>
          </Pressable>
        )}
      </div>
      <div id={contentId} hidden={isCollapsed}>
        {!isCollapsed && hasContent && (
          <div className="room-game-summary-content">
            {roles && <BoardInfoContent {...roles} footer={null} />}
            {children}
            <RoomGameSettings settings={settings} />
          </div>
        )}
      </div>
    </div>
  );
}

const settingArt = {
  ballot,
  book,
  brush,
  cards,
  dice,
  flag,
  lamp,
  moon,
  potion,
  quill,
  sand,
  scroll,
  star,
};

/** Displays public settings in either the lobby summary or the configuration dialog. */
export function RoomGameSettings({
  settings,
  flow,
}: {
  readonly settings: readonly RoomGameSetting[];
  readonly flow?: RuleFlow;
}) {
  if (settings.length === 0) return null;
  return (
    <>
      {flow && <GameFlowStrip flow={flow} />}
      <dl className="room-game-summary-settings">
        {settings.map(({ label, value, icon, enabled, quantity }) => (
          <div className="room-game-summary-setting" key={label}>
            <dt>
              <InkWash src={settingArt[icon]} />
              {label}
            </dt>
            <dd data-enabled={enabled}>
              {quantity ? (
                <>
                  {quantity.prefix}
                  <strong>{quantity.amount}</strong> {quantity.unit}
                </>
              ) : (
                value
              )}
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}
