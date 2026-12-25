/** Werewolf board release tab contributed to the product announcement modal. */
import './WerewolfBoardAnnouncementTab.css';

import {
  PRESET_TEMPLATES,
  type PresetTemplate,
  TEMPLATE_CATEGORY_LABELS,
} from '@game-judge/game-engine/games/werewolf/public';

import { Disclosure } from '@/components/Disclosure';
import { PlacedHeading } from '@/components/SectionHeading';

import {
  getWerewolfBoardsByVersion,
  WEREWOLF_BOARD_VERSIONS_DESC,
} from '../model/boardAnnouncements';

const COLLAPSE_THRESHOLD = 6;
const BOARDS_BY_VERSION = getWerewolfBoardsByVersion(PRESET_TEMPLATES);
const LATEST_VERSION = WEREWOLF_BOARD_VERSIONS_DESC[0];

function BoardChips({ boards }: { readonly boards: readonly PresetTemplate[] }) {
  return (
    <ul className="board-announcements-chips">
      {boards.map((board) => (
        <li key={board.name} className="board-announcements-chip-row">
          <span className="board-announcements-chip">{board.name}</span>
          <span className="board-announcements-category" data-category={board.category}>
            {TEMPLATE_CATEGORY_LABELS[board.category]}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Preset boards grouped by the release that added them, latest first. A release with many boards
 * folds them (the shared Disclosure, panel variant), closed until opened.
 */
export function WerewolfBoardAnnouncementTab() {
  return (
    <div className="board-announcements">
      {BOARDS_BY_VERSION.map(({ version, boards }) => {
        const isLatest = version === LATEST_VERSION;
        return (
          <section key={version} className="board-announcements-group" data-latest={isLatest}>
            <div className="board-announcements-header">
              <PlacedHeading className="board-announcements-title ink-underline">
                {version === 'v1.0.0' ? 'v1.0.0 首发' : `${version} 新增`}
              </PlacedHeading>
              {isLatest && <span className="board-announcements-new">NEW</span>}
            </div>
            {boards.length >= COLLAPSE_THRESHOLD ? (
              <Disclosure
                variant="panel"
                label={`${boards.length} 套板子`}
                defaultOpen={false}
                tail={null}
              >
                <BoardChips boards={boards} />
              </Disclosure>
            ) : (
              <BoardChips boards={boards} />
            )}
          </section>
        );
      })}
    </div>
  );
}
