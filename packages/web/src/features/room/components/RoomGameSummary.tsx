/** One collapsible public configuration card for every game's room. */
import './RoomGameSummary.css';
import '@/components/PaperboardPanel.css';

import { type ReactNode, useId, useState } from 'react';

import { Pressable } from '@/components/Pressable';
import { TESTIDS } from '@/testids';
import IconBookOutline from '~icons/ion/book-outline';
import IconChevronDown from '~icons/ion/chevron-down';
import IconChevronUp from '~icons/ion/chevron-up';

/** Games supply public content and intents, never another header or configuration frame. */
export function RoomGameSummary({
  title,
  playerCount,
  settings = [],
  guide,
  collapsed = false,
  children,
  testId,
}: {
  /** Game name only; the shared card formats the player count. */
  readonly title: string;
  readonly playerCount: number;
  /** Public settings only; introductions belong in the guide. */
  readonly settings?: readonly { readonly label: string; readonly value: string }[];
  readonly guide: {
    readonly onPress: () => void;
    readonly label: string;
  } | null;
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
  const gameTitle = `${title}（${playerCount}人）`;
  return (
    <section className="room-game-summary paperboard-panel" data-testid={testId}>
      <div className="room-game-summary-row">
        <h2 className="room-game-summary-title" data-testid={TESTIDS.roomGameSummaryTitle}>
          {hasContent ? (
            <Pressable
              pressFeedback="face"
              fullWidth
              aria-expanded={!isCollapsed}
              aria-controls={contentId}
              onClick={toggle}
            >
              <span className="room-game-summary-toggle">{gameTitle}</span>
            </Pressable>
          ) : (
            gameTitle
          )}
        </h2>
        <div className="room-game-summary-actions">
          {guide !== null && (
            <RoomGameToolButton {...guide}>
              <IconBookOutline aria-hidden />
              玩法
            </RoomGameToolButton>
          )}
          {hasContent && (
            <Pressable
              pressFeedback="face"
              aria-label={isCollapsed ? '展开配置' : '收起配置'}
              aria-expanded={!isCollapsed}
              aria-controls={contentId}
              onClick={toggle}
            >
              <span className="room-game-summary-chevron">
                {isCollapsed ? <IconChevronDown aria-hidden /> : <IconChevronUp aria-hidden />}
              </span>
            </Pressable>
          )}
        </div>
      </div>
      <div id={contentId} hidden={isCollapsed}>
        {!isCollapsed && hasContent && (
          <div className="room-game-summary-content">
            {children}
            <RoomGameSettings settings={settings} />
          </div>
        )}
      </div>
    </section>
  );
}

/** Displays public settings in either the lobby summary or the configuration dialog. */
export function RoomGameSettings({
  settings,
}: {
  readonly settings: readonly { readonly label: string; readonly value: string }[];
}) {
  if (settings.length === 0) return null;
  return (
    <dl className="room-game-summary-settings">
      {settings.map(({ label, value }) => (
        <div className="room-game-summary-setting" key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function RoomGameToolButton({
  onPress,
  label,
  children,
}: {
  readonly onPress: () => void;
  /** Accessible name, e.g. 「查看阿瓦隆玩法」. */
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <Pressable pressFeedback="face" onClick={onPress} aria-label={label}>
      <span className="room-game-summary-tool">
        <span className="room-game-summary-tool-content">{children}</span>
      </span>
    </Pressable>
  );
}
