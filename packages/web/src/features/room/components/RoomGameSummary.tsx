/** One collapsible public configuration card for every game's room. */
import './RoomGameSummary.css';

import { type ReactNode, useId, useLayoutEffect, useRef, useState } from 'react';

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
export function RoomGameSummary(props: RoomGameSummaryProps) {
  return <RoomSummaryPanel key={props.collapsed ? 'dealt' : 'lobby'} {...props} />;
}

function RoomSummaryPanel({
  title,
  lineup,
  playerCount,
  settings = [],
  collapsed = false,
  children,
  testId,
}: RoomGameSummaryProps) {
  const contentId = useId();
  const [isCollapsed, setUserCollapsed] = useState(collapsed);
  const roles = lineup?.sections.some((section) => section.items.length > 0) ? lineup : null;
  const hasContent = roles !== null || settings.length > 0 || children != null;
  const gameTitle = formatRoomGameTitle(title, playerCount);
  const label = roles ? '板子' : '配置';
  return (
    <div
      role="group"
      className="room-game-summary"
      data-testid={testId ?? TESTIDS.roomGameSummary}
      aria-label={gameTitle}
    >
      <PlacedHeading className="room-game-summary-title" data-testid={TESTIDS.roomGameSummaryTitle}>
        {hasContent ? (
          <Pressable
            data-testid={TESTIDS.roomGameSummaryToggle}
            pressFeedback="face"
            aria-label={`${isCollapsed ? '展开' : '收起'}${label}`}
            aria-expanded={!isCollapsed}
            aria-controls={contentId}
            onClick={() => setUserCollapsed(!isCollapsed)}
          >
            <span className="room-game-summary-chevron" aria-hidden>
              <span className="room-game-summary-label">
                {Array.from(label, (character) => (
                  <span key={character}>{character}</span>
                ))}
              </span>
              <InkIcon name={isCollapsed ? 'down' : 'up'} />
            </span>
          </Pressable>
        ) : (
          gameTitle
        )}
      </PlacedHeading>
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

interface RoomGameSummaryProps {
  /** Game name only; the shared card formats the player count. */
  readonly title: string;
  readonly lineup?: RoomLineup | null;
  readonly playerCount: number;
  /** Public settings only; introductions belong in the guide. */
  readonly settings?: readonly RoomGameSetting[];
  /** A manual choice lasts only until the next phase default. */
  readonly collapsed?: boolean;
  readonly children?: ReactNode;
  readonly testId?: string;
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

function useSettingsLayout(settings: readonly RoomGameSetting[]) {
  const ref = useRef<HTMLDListElement>(null);
  useLayoutEffect(() => {
    const sheet = ref.current;
    if (!sheet || settings.length < 2) return;
    const items = Array.from(sheet.querySelectorAll('dd'), (value) => {
      const item = value.parentElement;
      const term = value.previousElementSibling;
      if (!item || !(term instanceof HTMLElement)) throw new Error('Missing room setting term');
      return { item, term, value };
    });
    const reset = () => {
      for (const { item } of items) item.removeAttribute('data-stacked');
    };
    const fit = () => {
      // Let flex wrap whole terms and values at their original size, never the larger stacked icon.
      reset();
      const stackedRows = new Set<number>();
      const rows = items.map(({ item, term, value }) => {
        const top = item.offsetTop;
        if (value.offsetTop >= term.offsetTop + term.offsetHeight) stackedRows.add(top);
        return { item, top };
      });
      for (const { item, top } of rows) {
        if (stackedRows.has(top)) item.toggleAttribute('data-stacked', true);
      }
    };
    fit();
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    };
    const resize = new ResizeObserver(schedule);
    resize.observe(sheet);
    for (const { value } of items) resize.observe(value);
    document.fonts?.addEventListener('loadingdone', schedule);
    return () => {
      resize.disconnect();
      document.fonts?.removeEventListener('loadingdone', schedule);
      cancelAnimationFrame(frame);
      reset();
    };
  }, [settings]);
  return ref;
}

/** Displays public settings in either the lobby summary or the configuration dialog. */
export function RoomGameSettings({
  settings,
  flow,
}: {
  readonly settings: readonly RoomGameSetting[];
  readonly flow?: RuleFlow;
}) {
  const ref = useSettingsLayout(settings);
  if (settings.length === 0) return null;
  return (
    <>
      {flow && <GameFlowStrip flow={flow} />}
      <dl ref={ref} className="room-game-summary-settings">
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
