/**
 * BoardCard — single board card: a fold (the shared Disclosure, header variant) whose head shows the
 * name, the player count, the faction stats and, folded, the key role chips. The list keeps which
 * card is open (one at a time), so the open card survives a category switch that unmounts it.
 */
import '@/games/werewolf/components/faction.css';
import './BoardCard.css';

import {
  getPlayerCount,
  type PresetBoard,
  type PresetName,
  type RoleId,
} from '@game-judge/game-engine/games/werewolf/public';
import { useRef } from 'react';

import { Button } from '@/components/Button';
import { Disclosure } from '@/components/Disclosure';
import { FactionRoleList, FactionStatBadges } from '@/games/werewolf/components/FactionRoleList';
import {
  FACTION_COLOR_MAP,
  getKeyRoles,
} from '@/games/werewolf/screens/ConfigScreen/configHelpers';
import { TESTIDS } from '@/testids';
import { useInlineSize } from '@/utils/useInlineSize';
import IconBookOutline from '~icons/ion/book-outline';

/**
 * One three-character key-role chip and the gap after it, as `.board-card-key-role` and
 * `.board-card-key-roles` in BoardCard.css draw it: small side padding 8, hairline border 1,
 * caption 12 per character; tight gap 4.
 */
const KEY_ROLE_CHIP_STEP_PX = 8 * 2 + 1 * 2 + 3 * 12 + 4;
/** The row gap the step above includes after each chip (tight 4). */
const KEY_ROLE_GAP_PX = 4;
/** The 「+N」 after the chips (`.board-card-key-role-more`: caption, at most two digits). */
const KEY_ROLE_MORE_PX = 20;
/** The fewest chips a folded card names, however narrow the row. */
const MIN_KEY_ROLE_CHIPS = 2;

/**
 * How many key-role chips the folded head names on its one row, given the row's measured width
 * (the head's own box, so the card and fold paddings around it never enter the count): every
 * distinct key role when they fit with the 「+N」 they still leave (a role held twice counts in
 * N), otherwise as many as leave room for the 「+N」 after them.
 */
export const fitKeyRoleChips = (
  rowWidth: number,
  keyRoleCount: number,
  specialCount: number,
): number => {
  const chipsWidth = keyRoleCount * KEY_ROLE_CHIP_STEP_PX - KEY_ROLE_GAP_PX;
  const moreWidth = specialCount > keyRoleCount ? KEY_ROLE_GAP_PX + KEY_ROLE_MORE_PX : 0;
  if (chipsWidth + moreWidth <= rowWidth) return keyRoleCount;
  return Math.max(
    MIN_KEY_ROLE_CHIPS,
    Math.floor((rowWidth - KEY_ROLE_MORE_PX) / KEY_ROLE_CHIP_STEP_PX),
  );
};

interface BoardCardProps {
  readonly template: PresetBoard;
  readonly isOpen: boolean;
  /** The reader opened or closed this card. */
  readonly onOpenChange: (name: PresetName, open: boolean) => void;
  /** Omitted in the guide, which only browses boards: no select button. */
  readonly onSelect?: (name: PresetName) => void;
  readonly onRolePress: (roleId: RoleId) => void;
  readonly onStrategyPress: (name: PresetName) => void;
}

/** Board card component. */
export function BoardCard({
  template,
  isOpen,
  onOpenChange,
  onSelect,
  onRolePress,
  onStrategyPress,
}: BoardCardProps) {
  const head = useRef<HTMLSpanElement>(null);
  const headWidth = useInlineSize(head);
  const allKeyRoles = getKeyRoles(template.roles, Number.POSITIVE_INFINITY);
  const totalSpecial = template.roles.filter((r) => r !== 'wolf' && r !== 'villager').length;
  const keyRoles = allKeyRoles.slice(
    0,
    fitKeyRoleChips(headWidth, allKeyRoles.length, totalSpecial),
  );
  const remainingCount = Math.max(0, totalSpecial - keyRoles.length);

  return (
    <article className="board-card" data-expanded={isOpen}>
      <Disclosure
        variant="header"
        open={isOpen}
        onOpenChange={(open) => onOpenChange(template.name, open)}
        name={null}
        testId={TESTIDS.boardCardHeader(template.name)}
        header={(headOpen) => (
          <span className="board-card-header" ref={head}>
            <span className="board-card-title-row">
              <span className="board-card-title">{template.name}</span>
              <span className="board-card-players">{getPlayerCount(template.roles)}人</span>
            </span>
            <FactionStatBadges roles={template.roles} />
            {!headOpen && keyRoles.length > 0 && (
              <span className="board-card-key-roles">
                {keyRoles.map((item) => (
                  <span
                    key={item.roleId}
                    className="board-card-key-role"
                    data-faction={FACTION_COLOR_MAP[item.faction]}
                  >
                    {item.displayName}
                  </span>
                ))}
                {remainingCount > 0 && (
                  <span className="board-card-key-role-more">+{remainingCount}</span>
                )}
              </span>
            )}
          </span>
        )}
      >
        <div className="board-card-expanded">
          <hr className="board-card-divider" />
          <FactionRoleList
            roles={template.roles}
            showStats={false}
            onRolePress={onRolePress}
            showChevrons
          />
          <div
            className="board-card-actions"
            data-layout={onSelect === undefined ? 'guide' : 'pair'}
          >
            <Button
              variant={onSelect === undefined ? 'primary' : 'secondary'}
              size="sm"
              data-testid={TESTIDS.boardCardStrategyButton(template.name)}
              onClick={() => onStrategyPress(template.name)}
            >
              <IconBookOutline aria-hidden />
              查看攻略
            </Button>
            {onSelect !== undefined && (
              <Button
                variant="primary"
                size="sm"
                data-testid={TESTIDS.boardCardSelectButton(template.name)}
                onClick={() => onSelect(template.name)}
              >
                以此为基础
              </Button>
            )}
          </div>
        </div>
      </Disclosure>
    </article>
  );
}
