/**
 * BoardCard — single board card: a fold (the shared Disclosure, header variant) whose head shows the
 * name, the player count, the faction stats and, folded, the key role chips. The cards of one list
 * share an exclusive group, so opening a card closes the one open before.
 */
import '@/games/werewolf/components/faction.css';
import './BoardCard.css';

import {
  getPlayerCount,
  type PresetBoard,
  type PresetName,
  type RoleId,
} from '@game-judge/game-engine/games/werewolf/public';

import { Button } from '@/components/Button';
import { Disclosure } from '@/components/Disclosure';
import { FactionRoleList, FactionStatBadges } from '@/games/werewolf/components/FactionRoleList';
import {
  FACTION_COLOR_MAP,
  getKeyRoles,
} from '@/games/werewolf/screens/ConfigScreen/configHelpers';
import { TESTIDS } from '@/testids';
import IconBookOutline from '~icons/ion/book-outline';

/** Card inner width lost to the screen and card side paddings (tokens.css screen-h 20, medium 16). */
const CARD_HORIZONTAL_INSET_PX = 20 * 2 + 16 * 2;
/** One three-character chip: small side padding 8, caption 12 per character, tight gap 4. */
const KEY_ROLE_CHIP_WIDTH_PX = 8 * 2 + 3 * 12 + 4;

/** Estimate how many key-role chips fit in a single row. */
export const estimateMaxChips = (viewportWidth: number): number =>
  Math.max(2, Math.floor((viewportWidth - CARD_HORIZONTAL_INSET_PX) / KEY_ROLE_CHIP_WIDTH_PX));

interface BoardCardProps {
  readonly template: PresetBoard;
  /** Exclusive group of the list's cards (unique on the page). */
  readonly group: string;
  /** Omitted in the guide, which only browses boards: no select button. */
  readonly onSelect?: (name: PresetName) => void;
  readonly onRolePress: (roleId: RoleId) => void;
  readonly onStrategyPress: (name: PresetName) => void;
  readonly maxChips: number;
}

/** Board card component. */
export function BoardCard({
  template,
  group,
  onSelect,
  onRolePress,
  onStrategyPress,
  maxChips,
}: BoardCardProps) {
  const keyRoles = getKeyRoles(template.roles, maxChips);
  const totalSpecial = template.roles.filter((r) => r !== 'wolf' && r !== 'villager').length;
  const remainingCount = Math.max(0, totalSpecial - keyRoles.length);

  return (
    <article className="board-card">
      <Disclosure
        variant="header"
        defaultOpen={false}
        name={group}
        testId={TESTIDS.boardCardHeader(template.name)}
        header={(isOpen) => (
          <span className="board-card-header">
            <span className="board-card-title-row">
              <span className="board-card-title">{template.name}</span>
              <span className="board-card-players">{getPlayerCount(template.roles)}人</span>
            </span>
            <FactionStatBadges roles={template.roles} />
            {!isOpen && keyRoles.length > 0 && (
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
