/** One collapsible public configuration card for every game's room. */
import './RoomGameSummary.css';

import { type ReactNode, useId, useState } from 'react';

import { GameFlowStrip, type RuleFlow } from '@/components/GameRules';
import { InkIcon } from '@/components/InkIcon';
import { InkWash } from '@/components/InkWash';
import { Pressable } from '@/components/Pressable';
import { PlacedHeading } from '@/components/SectionHeading';
import { formatRoomGameTitle, type RoomGameSetting } from '@/features/room/model/RoomGameSetting';
import { TESTIDS } from '@/testids';

/** Games supply public content and intents, never another header or configuration frame. */
export function RoomGameSummary({
  title,
  layout = 'card',
  illustration,
  playerCount,
  settings = [],
  collapsed = false,
  children,
  testId,
}: {
  /** Game name only; the shared card formats the player count. */
  readonly title: string;
  readonly layout?: 'card' | 'lineup';
  readonly illustration?: ReactNode;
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
  const hasContent = settings.length > 0 || children != null;
  const toggle = () => setUserCollapsed(!isCollapsed);
  const gameTitle = formatRoomGameTitle(title, playerCount);
  const heading = layout === 'lineup' ? '本局板子' : gameTitle;
  return (
    <div
      role={layout === 'lineup' ? 'group' : undefined}
      className="room-game-summary"
      data-layout={layout}
      data-testid={testId}
      aria-label={layout === 'lineup' ? gameTitle : undefined}
    >
      <div className="room-game-summary-row ink-scene">
        {illustration}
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
            {children}
            <RoomGameSettings settings={settings} />
          </div>
        )}
      </div>
    </div>
  );
}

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
        {settings.map(({ label, value, illustration }) => (
          <div className="room-game-summary-setting" key={label}>
            <dt>
              {illustration && <InkWash src={illustration} />}
              {label}
            </dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
